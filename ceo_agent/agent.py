"""The CEO agent: a tool-use loop on the Claude Messages API."""

from __future__ import annotations

import json
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Callable

import anthropic

from .prompts import CEO_INSTRUCTIONS, DEPARTMENT_TEMPLATE, DEPARTMENTS, WEEKLY_BRIEF_REQUEST
from .store import CompanyStore
from .tools import TOOLS, ToolExecutor

MODEL = "claude-opus-5-5"
CEO_EFFORT = "high"          # strategy work: think it through
DEPARTMENT_EFFORT = "medium"  # focused single-question reports
MAX_TOKENS = 16000
MAX_STEPS = 40                # safety stop for one turn's tool loop

# Server-side fallback: if a safety classifier declines a request, the API
# re-runs it on Anthropic's recommended fallback model in the same call.
FALLBACK_BETA = "server-side-fallback-2026-07-01"


def _block_type(block: Any) -> str:
    return block["type"] if isinstance(block, dict) else block.type


def echo_content(content: list) -> list:
    """Assistant content to append to history.

    Passed back unchanged, except after a mid-output fallback: thinking and
    tool_use blocks before the last `fallback` block must not be echoed (the
    `fallback` block itself stays in place).
    """
    last_fallback = max((i for i, b in enumerate(content) if _block_type(b) == "fallback"), default=-1)
    if last_fallback < 0:
        return list(content)
    drop = {"thinking", "redacted_thinking", "tool_use"}
    return [b for i, b in enumerate(content) if i >= last_fallback or _block_type(b) not in drop]


def _text_of(content: list) -> str:
    return "\n".join(b.text for b in content if _block_type(b) == "text").strip()


class CEOAgent:
    def __init__(self, store: CompanyStore, client: anthropic.Anthropic | None = None,
                 on_event: Callable[[str], None] | None = None):
        self.store = store
        self.client = client or anthropic.Anthropic()
        self.on_event = on_event or (lambda _msg: None)
        self.tools = ToolExecutor(store, self.consult_department)
        self.messages: list[dict] = []

    # ---- requests ----------------------------------------------------------
    def _create(self, *, system: str, messages: list, effort: str, tools: list | None = None):
        params: dict[str, Any] = dict(
            model=MODEL,
            max_tokens=MAX_TOKENS,
            system=system,
            messages=messages,
            thinking={"type": "adaptive"},
            output_config={"effort": effort},
            cache_control={"type": "ephemeral"},
            betas=[FALLBACK_BETA],
            fallbacks="default",
        )
        if tools:
            params["tools"] = tools
        return self.client.beta.messages.create(**params)

    def _ceo_system(self) -> str:
        # Stable instructions first, then the profile (changes only when edited),
        # so the cached prefix survives across turns.
        return f"{CEO_INSTRUCTIONS}\n<company_profile>\n{self.store.profile()}\n</company_profile>"

    # ---- department leads ----------------------------------------------------
    def consult_department(self, department: str, task: str, context: str) -> str:
        title, scope = DEPARTMENTS[department]
        self.on_event(f"→ asking {title}: {task[:80]}")
        system = DEPARTMENT_TEMPLATE.format(title=title, scope=scope, profile=self.store.profile())
        prompt = f"Task from the CEO:\n{task}\n\nContext:\n{context or '(none given)'}"
        response = self._create(system=system, messages=[{"role": "user", "content": prompt}],
                                effort=DEPARTMENT_EFFORT)
        if response.stop_reason == "refusal":
            return f"({title} could not answer: the request was declined by a safety check.)"
        text = _text_of(response.content)
        if response.stop_reason == "max_tokens":
            text += "\n\n(Report was cut off at the length limit.)"
        return text or f"({title} returned no text.)"

    # ---- the CEO loop ----------------------------------------------------------
    def _run_tool(self, block) -> dict:
        name, args = block.name, block.input
        if not isinstance(args, dict):
            args = json.loads(args)
        if name != "delegate_to_department":
            self.on_event(f"· {name}")
        try:
            content, is_error = self.tools.run(name, args), False
        except Exception as exc:  # report tool failures to the model instead of crashing
            content, is_error = f"Error: {exc}", True
        result = {"type": "tool_result", "tool_use_id": block.id, "content": content}
        if is_error:
            result["is_error"] = True
        return result

    def ask(self, user_message: str) -> str:
        """Send one message to the CEO and run the tool loop until it answers."""
        last = self.messages[-1] if self.messages else None
        if last and last["role"] == "user" and isinstance(last["content"], list):
            # Previous turn ended on tool results (length limit): add to that user turn.
            last["content"].append({"type": "text", "text": user_message})
        else:
            self.messages.append({"role": "user", "content": user_message})
        for _ in range(MAX_STEPS):
            response = self._create(system=self._ceo_system(), messages=self.messages,
                                    effort=CEO_EFFORT, tools=TOOLS)
            content = echo_content(response.content)

            if response.stop_reason == "refusal":
                # Record the turn so the next user message still alternates roles.
                self.messages.append({"role": "assistant", "content": content or
                                      [{"type": "text", "text": "(declined)"}]})
                return "The CEO agent declined this request (safety check). Try rephrasing it."

            self.messages.append({"role": "assistant", "content": content})

            if response.stop_reason == "pause_turn":
                continue

            tool_calls = [b for b in response.content if _block_type(b) == "tool_use"]
            if response.stop_reason == "tool_use" and tool_calls:
                # Independent calls (e.g. several department leads) run in parallel;
                # all results go back in one user message.
                with ThreadPoolExecutor(max_workers=len(tool_calls)) as pool:
                    results = list(pool.map(self._run_tool, tool_calls))
                self.messages.append({"role": "user", "content": results})
                continue

            text = _text_of(response.content)
            if response.stop_reason == "max_tokens":
                if tool_calls:
                    # A cut-off tool call can't run; close it out so history stays valid.
                    self.messages.append({"role": "user", "content": [
                        {"type": "tool_result", "tool_use_id": b.id, "is_error": True,
                         "content": "Not run: the response hit the length limit."}
                        for b in tool_calls]})
                text += "\n\n(The answer hit the length limit and was cut off.)"
            return text or "(No answer.)"

        return "Stopped: the CEO agent used too many steps on this request."

    def weekly_brief(self) -> str:
        return self.ask(WEEKLY_BRIEF_REQUEST)
