"""Tests for the CEO agent loop, using a scripted fake client (no API calls)."""

from types import SimpleNamespace as NS

import pytest

from ceo_agent.agent import FALLBACK_BETA, MODEL, CEOAgent, echo_content
from ceo_agent.store import CompanyStore
from ceo_agent.tools import TOOLS


def text(t):
    return NS(type="text", text=t)


def tool_use(id_, name, input_):
    return NS(type="tool_use", id=id_, name=name, input=input_)


def resp(stop_reason, *content):
    return NS(stop_reason=stop_reason, content=list(content))


class FakeClient:
    """Returns scripted responses; department calls (no tools) get their own queue."""

    def __init__(self, ceo_responses, dept_responses=()):
        self.ceo = list(ceo_responses)
        self.dept = list(dept_responses)
        self.calls = []
        self.beta = NS(messages=NS(create=self._create))

    def _create(self, **params):
        # Copy messages: the agent keeps appending to the same list.
        self.calls.append({**params, "messages": list(params["messages"])})
        queue = self.ceo if "tools" in params else self.dept
        return queue.pop(0)


@pytest.fixture
def store(tmp_path):
    s = CompanyStore(tmp_path / "company")
    s.ensure()
    return s


def test_tool_loop_sets_goal_and_answers(store):
    client = FakeClient([
        resp("tool_use", text("Setting it."), tool_use("t1", "set_goal", {
            "objective": "Ship v1", "key_results": ["10 pilots"], "owner": "CTO", "due": "Q1 2027"})),
        resp("end_turn", text("Goal G1 is set.")),
    ])
    agent = CEOAgent(store, client=client)

    assert agent.ask("Set a goal to ship v1") == "Goal G1 is set."
    assert store.goals()[0]["objective"] == "Ship v1"

    first = client.calls[0]
    assert first["model"] == MODEL
    assert first["thinking"] == {"type": "adaptive"}
    assert first["betas"] == [FALLBACK_BETA] and first["fallbacks"] == "default"
    assert "<company_profile>" in first["system"]
    # Second request carries the tool result for t1.
    tool_result = client.calls[1]["messages"][-1]["content"][0]
    assert tool_result["tool_use_id"] == "t1" and "is_error" not in tool_result


def test_parallel_delegation_returns_all_results_in_one_message(store):
    client = FakeClient(
        [
            resp("tool_use",
                 tool_use("a", "delegate_to_department", {"department": "cfo", "task": "runway?", "context": ""}),
                 tool_use("b", "delegate_to_department", {"department": "cto", "task": "risks?", "context": ""})),
            resp("end_turn", text("Summary.")),
        ],
        dept_responses=[resp("end_turn", text("report one")), resp("end_turn", text("report two"))],
    )
    agent = CEOAgent(store, client=client)
    assert agent.ask("How are we doing?") == "Summary."

    results = client.calls[-1]["messages"][-1]["content"]
    assert [r["tool_use_id"] for r in results] == ["a", "b"]
    reports = " ".join(r["content"] for r in results)
    assert "report one" in reports and "report two" in reports
    assert len(store._read_jsonl("delegations.jsonl")) == 2


def test_tool_error_is_reported_not_raised(store):
    client = FakeClient([
        resp("tool_use", tool_use("t1", "update_goal", {"goal_id": "G9", "status": "done", "note": "x"})),
        resp("end_turn", text("That goal doesn't exist.")),
    ])
    agent = CEOAgent(store, client=client)
    agent.ask("Mark G9 done")
    result = client.calls[1]["messages"][-1]["content"][0]
    assert result["is_error"] is True and "G9" in result["content"]


def test_refusal_returns_message_and_keeps_history_valid(store):
    client = FakeClient([resp("refusal"), resp("end_turn", text("Hello."))])
    agent = CEOAgent(store, client=client)
    assert "declined" in agent.ask("something")
    assert agent.ask("hi") == "Hello."
    roles = [m["role"] for m in client.calls[1]["messages"]]
    assert roles == ["user", "assistant", "user"]


def test_echo_content_drops_pre_fallback_thinking_and_tool_use():
    content = [
        NS(type="thinking", thinking=""),
        NS(type="tool_use", id="x"),
        text("partial"),
        NS(type="fallback"),
        NS(type="thinking", thinking=""),
        text("final"),
    ]
    kept = [b.type for b in echo_content(content)]
    assert kept == ["text", "fallback", "thinking", "text"]


def test_tool_schemas_are_strict():
    for tool in TOOLS:
        schema = tool["input_schema"]
        assert tool["strict"] is True
        assert schema["additionalProperties"] is False
        assert set(schema["required"]) == set(schema["properties"])
