"""Tool definitions the CEO can call, and the code that runs them."""

from __future__ import annotations

import json
from typing import Any, Callable

from .prompts import DEPARTMENTS
from .store import GOAL_STATUSES, CompanyStore


def _tool(name: str, description: str, properties: dict, required: list[str] | None = None) -> dict:
    return {
        "name": name,
        "description": description,
        "strict": True,
        "input_schema": {
            "type": "object",
            "properties": properties,
            "required": list(properties) if required is None else required,
            "additionalProperties": False,
        },
    }


STR = {"type": "string"}
STR_LIST = {"type": "array", "items": {"type": "string"}}

TOOLS: list[dict] = [
    _tool("list_goals", "List the company's goals (OKRs) with their status and history.", {}),
    _tool(
        "set_goal",
        "Create a new company goal (objective plus measurable key results).",
        {
            "objective": {**STR, "description": "What we want to achieve, in one sentence."},
            "key_results": {**STR_LIST, "description": "Measurable results that show the objective is met."},
            "owner": {**STR, "description": "Who owns it, e.g. 'CTO' or 'Founder'."},
            "due": {**STR, "description": "Due date or quarter, e.g. '2027-03-31' or 'Q1 2027'."},
        },
    ),
    _tool(
        "update_goal",
        "Change a goal's status and record why.",
        {
            "goal_id": {**STR, "description": "Goal id such as 'G1'."},
            "status": {"type": "string", "enum": list(GOAL_STATUSES)},
            "note": {**STR, "description": "Why the status changed."},
        },
    ),
    _tool(
        "log_decision",
        "Record a decision in the company decision log, with the options considered and the rationale.",
        {
            "title": STR,
            "context": {**STR, "description": "The situation that required a decision."},
            "options": {**STR_LIST, "description": "The options that were considered."},
            "decision": {**STR, "description": "What was decided."},
            "rationale": {**STR, "description": "Why this option was chosen."},
            "owner": {**STR, "description": "Who carries it out."},
        },
    ),
    _tool(
        "list_decisions",
        "List recent decisions from the decision log, newest last.",
        {"limit": {"type": "integer", "description": "How many recent decisions to return (0 for all)."}},
    ),
    _tool(
        "delegate_to_department",
        "Ask a department lead for analysis or a plan. Returns their written report. "
        "Call several in one turn when the tasks are independent.",
        {
            "department": {"type": "string", "enum": list(DEPARTMENTS)},
            "task": {**STR, "description": "The specific question or task for this lead."},
            "context": {**STR, "description": "Facts, numbers and constraints the lead needs. They can't see your conversation."},
        },
    ),
    _tool(
        "record_metric",
        "Record a business metric value the founder has provided.",
        {
            "name": {**STR, "description": "Metric name, e.g. 'MRR', 'cash', 'active_users'."},
            "value": {"type": "number"},
            "unit": {**STR, "description": "e.g. 'USD', 'users', '%'."},
            "period": {**STR, "description": "Period it applies to, e.g. '2026-11' or 'week 49'."},
        },
    ),
    _tool("get_metrics", "Return every recorded metric value, oldest first.", {}),
    _tool(
        "save_memo",
        "Save a memo (brief, plan or strategy document) to the company memos folder.",
        {"title": STR, "body": {**STR, "description": "Markdown body of the memo."}},
    ),
    _tool("list_memos", "List saved memo file names, oldest first.", {}),
    _tool(
        "read_memo",
        "Read a saved memo by its file name.",
        {"filename": {**STR, "description": "File name from list_memos."}},
    ),
]


class ToolExecutor:
    """Runs CEO tool calls against the company store.

    `consult` is the function that asks a department lead: (department, task, context) -> report.
    """

    def __init__(self, store: CompanyStore, consult: Callable[[str, str, str], str]):
        self.store = store
        self.consult = consult

    def run(self, name: str, args: dict[str, Any]) -> str:
        handler = getattr(self, f"_{name}", None)
        if handler is None:
            raise ValueError(f"unknown tool {name!r}")
        result = handler(**args)
        return result if isinstance(result, str) else json.dumps(result, ensure_ascii=False, indent=2)

    def _list_goals(self):
        return self.store.goals() or "No goals set yet."

    def _set_goal(self, objective, key_results, owner, due):
        return self.store.add_goal(objective, key_results, owner, due)

    def _update_goal(self, goal_id, status, note):
        return self.store.update_goal(goal_id, status, note)

    def _log_decision(self, title, context, options, decision, rationale, owner):
        return self.store.log_decision(title, context, options, decision, rationale, owner)

    def _list_decisions(self, limit):
        return self.store.decisions(limit or None) or "No decisions logged yet."

    def _delegate_to_department(self, department, task, context):
        if department not in DEPARTMENTS:
            raise ValueError(f"department must be one of {', '.join(DEPARTMENTS)}")
        report = self.consult(department, task, context)
        self.store.log_delegation(department, task, report)
        return f"Report from {DEPARTMENTS[department][0]}:\n\n{report}"

    def _record_metric(self, name, value, unit, period):
        return self.store.record_metric(name, value, unit, period)

    def _get_metrics(self):
        return self.store.metrics() or "No metrics recorded yet."

    def _save_memo(self, title, body):
        path = self.store.save_memo(title, body)
        return f"Saved memo {path.name}"

    def _list_memos(self):
        return self.store.list_memos() or "No memos yet."

    def _read_memo(self, filename):
        return self.store.read_memo(filename)
