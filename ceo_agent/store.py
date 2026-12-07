"""File-backed company state: profile, goals, decisions, metrics, memos, delegations.

Everything lives in plain files under one directory so a founder can read,
edit and commit it. JSON files hold lists; *.jsonl files are append-only logs.
"""

from __future__ import annotations

import json
import re
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

GOAL_STATUSES = ("on_track", "at_risk", "off_track", "done", "dropped")


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _slug(text: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return slug[:60] or "memo"


class CompanyStore:
    def __init__(self, root: str | Path):
        self.root = Path(root)
        self.memos_dir = self.root / "memos"

    # ---- setup -----------------------------------------------------------
    def ensure(self) -> None:
        self.root.mkdir(parents=True, exist_ok=True)
        self.memos_dir.mkdir(parents=True, exist_ok=True)

    # ---- helpers ---------------------------------------------------------
    def _read_json(self, name: str, default: Any) -> Any:
        path = self.root / name
        if not path.exists():
            return default
        return json.loads(path.read_text(encoding="utf-8"))

    def _write_json(self, name: str, data: Any) -> None:
        self.ensure()
        path = self.root / name
        tmp = path.with_suffix(path.suffix + ".tmp")
        tmp.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        tmp.replace(path)

    def _append_jsonl(self, name: str, record: dict) -> None:
        self.ensure()
        with (self.root / name).open("a", encoding="utf-8") as f:
            f.write(json.dumps(record, ensure_ascii=False) + "\n")

    def _read_jsonl(self, name: str) -> list[dict]:
        path = self.root / name
        if not path.exists():
            return []
        return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]

    # ---- profile ---------------------------------------------------------
    def profile(self) -> str:
        path = self.root / "profile.md"
        if not path.exists():
            return "(No company profile yet. Ask the founder to fill in company/profile.md.)"
        return path.read_text(encoding="utf-8")

    # ---- goals (OKRs) ----------------------------------------------------
    def goals(self) -> list[dict]:
        return self._read_json("goals.json", [])

    def add_goal(self, objective: str, key_results: list[str], owner: str, due: str) -> dict:
        goals = self.goals()
        goal_id = f"G{len(goals) + 1}"
        goal = {
            "id": goal_id,
            "objective": objective,
            "key_results": key_results,
            "owner": owner,
            "due": due,
            "status": "on_track",
            "history": [{"at": _now(), "status": "on_track", "note": "created"}],
        }
        goals.append(goal)
        self._write_json("goals.json", goals)
        return goal

    def update_goal(self, goal_id: str, status: str, note: str) -> dict:
        if status not in GOAL_STATUSES:
            raise ValueError(f"status must be one of {', '.join(GOAL_STATUSES)}")
        goals = self.goals()
        for goal in goals:
            if goal["id"] == goal_id:
                goal["status"] = status
                goal["history"].append({"at": _now(), "status": status, "note": note})
                self._write_json("goals.json", goals)
                return goal
        raise KeyError(f"no goal with id {goal_id!r}")

    # ---- decisions -------------------------------------------------------
    def log_decision(self, title: str, context: str, options: list[str], decision: str,
                     rationale: str, owner: str) -> dict:
        record = {
            "id": f"D{len(self.decisions()) + 1}",
            "at": _now(),
            "title": title,
            "context": context,
            "options": options,
            "decision": decision,
            "rationale": rationale,
            "owner": owner,
        }
        self._append_jsonl("decisions.jsonl", record)
        return record

    def decisions(self, limit: int | None = None) -> list[dict]:
        items = self._read_jsonl("decisions.jsonl")
        return items[-limit:] if limit else items

    # ---- metrics ---------------------------------------------------------
    def record_metric(self, name: str, value: float, unit: str, period: str) -> dict:
        record = {"at": _now(), "name": name, "value": value, "unit": unit, "period": period}
        self._append_jsonl("metrics.jsonl", record)
        return record

    def metrics(self) -> list[dict]:
        return self._read_jsonl("metrics.jsonl")

    # ---- delegations -----------------------------------------------------
    def log_delegation(self, department: str, task: str, report: str) -> dict:
        record = {"at": _now(), "department": department, "task": task, "report": report}
        self._append_jsonl("delegations.jsonl", record)
        return record

    # ---- memos -----------------------------------------------------------
    def save_memo(self, title: str, body: str) -> Path:
        self.ensure()
        base = f"{date.today().isoformat()}-{_slug(title)}"
        path = self.memos_dir / f"{base}.md"
        n = 2
        while path.exists():
            path = self.memos_dir / f"{base}-{n}.md"
            n += 1
        path.write_text(f"# {title}\n\n{body.strip()}\n", encoding="utf-8")
        return path

    def list_memos(self) -> list[str]:
        if not self.memos_dir.exists():
            return []
        return sorted(p.name for p in self.memos_dir.glob("*.md"))

    def read_memo(self, filename: str) -> str:
        # Only plain file names inside memos/ - no paths.
        if Path(filename).name != filename or not filename.endswith(".md"):
            raise ValueError("filename must be a memo file name such as 2026-12-07-weekly-brief.md")
        path = self.memos_dir / filename
        if not path.exists():
            raise FileNotFoundError(f"no memo named {filename!r}")
        return path.read_text(encoding="utf-8")
