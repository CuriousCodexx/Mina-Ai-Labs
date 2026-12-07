import pytest

from ceo_agent.store import CompanyStore


@pytest.fixture
def store(tmp_path):
    return CompanyStore(tmp_path / "company")


def test_goals_roundtrip_and_status_history(store):
    g = store.add_goal("Ship v1", ["10 pilots"], "CTO", "Q1 2027")
    assert g["id"] == "G1"
    store.update_goal("G1", "at_risk", "infra delay")
    goal = store.goals()[0]
    assert goal["status"] == "at_risk"
    assert [h["status"] for h in goal["history"]] == ["on_track", "at_risk"]


def test_update_goal_rejects_bad_status_and_unknown_id(store):
    store.add_goal("x", [], "me", "soon")
    with pytest.raises(ValueError):
        store.update_goal("G1", "great", "")
    with pytest.raises(KeyError):
        store.update_goal("G7", "done", "")


def test_decisions_are_numbered_and_limited(store):
    for i in range(3):
        store.log_decision(f"d{i}", "", [], "yes", "because", "CEO")
    assert [d["id"] for d in store.decisions()] == ["D1", "D2", "D3"]
    assert [d["title"] for d in store.decisions(2)] == ["d1", "d2"]


def test_memos_save_list_read(store):
    first = store.save_memo("Weekly CEO brief", "All good.")
    second = store.save_memo("Weekly CEO brief", "Again.")
    assert first != second
    assert store.list_memos() == sorted([first.name, second.name])
    assert "All good." in store.read_memo(first.name)


@pytest.mark.parametrize("name", ["../profile.md", "/etc/passwd", "memos/x.md", "notes.txt"])
def test_read_memo_refuses_paths(store, name):
    store.ensure()
    with pytest.raises(ValueError):
        store.read_memo(name)


def test_missing_profile_has_placeholder(store):
    assert "No company profile" in store.profile()
