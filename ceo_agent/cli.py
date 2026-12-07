"""Command line for the Mina AI Labs CEO agent.

    python -m ceo_agent chat            talk to the CEO
    python -m ceo_agent ask "question"  one question, one answer
    python -m ceo_agent brief           write and save this week's CEO brief
    python -m ceo_agent status          show goals, recent decisions and memos (no API call)
"""

from __future__ import annotations

import argparse
import os
import sys

import anthropic

from .agent import CEOAgent
from .store import CompanyStore

DEFAULT_DIR = os.environ.get("MINA_COMPANY_DIR", "company")


def _progress(msg: str) -> None:
    print(f"  {msg}", file=sys.stderr, flush=True)


def _status(store: CompanyStore) -> None:
    goals = store.goals()
    print("Goals:")
    for g in goals:
        print(f"  {g['id']} [{g['status']}] {g['objective']} (owner: {g['owner']}, due: {g['due']})")
    if not goals:
        print("  none yet")
    print("\nRecent decisions:")
    for d in store.decisions(5):
        print(f"  {d['id']} {d['at'][:10]} {d['title']}: {d['decision']}")
    if not store.decisions():
        print("  none yet")
    print("\nMemos:")
    for name in store.list_memos()[-5:]:
        print(f"  {name}")
    if not store.list_memos():
        print("  none yet")


def _chat(agent: CEOAgent) -> None:
    print("Mina AI Labs CEO agent. Type 'brief' for the weekly brief, 'exit' to quit.\n")
    while True:
        try:
            line = input("you> ").strip()
        except (EOFError, KeyboardInterrupt):
            print()
            return
        if not line:
            continue
        if line.lower() in {"exit", "quit"}:
            return
        answer = agent.weekly_brief() if line.lower() == "brief" else agent.ask(line)
        print(f"\nceo> {answer}\n")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="mina-ceo", description="CEO agent for Mina AI Labs")
    parser.add_argument("--company-dir", default=DEFAULT_DIR,
                        help="folder holding the company record (default: ./company or $MINA_COMPANY_DIR)")
    # Also accept --company-dir after the subcommand.
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument("--company-dir", default=argparse.SUPPRESS, help=argparse.SUPPRESS)
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("chat", parents=[common], help="interactive conversation with the CEO")
    ask = sub.add_parser("ask", parents=[common], help="ask one question")
    ask.add_argument("question", nargs="+")
    sub.add_parser("brief", parents=[common], help="write and save this week's CEO brief")
    sub.add_parser("status", parents=[common], help="show goals, decisions and memos without calling the API")
    args = parser.parse_args(argv)

    store = CompanyStore(args.company_dir)
    store.ensure()

    if args.command == "status":
        _status(store)
        return 0

    agent = CEOAgent(store, on_event=_progress)
    try:
        if args.command == "chat":
            _chat(agent)
        elif args.command == "ask":
            print(agent.ask(" ".join(args.question)))
        elif args.command == "brief":
            print(agent.weekly_brief())
    except anthropic.AuthenticationError:
        print("No valid Claude API credentials. Run `ant auth login` or set ANTHROPIC_API_KEY.",
              file=sys.stderr)
        return 1
    except anthropic.RateLimitError:
        print("Rate limited by the Claude API. Wait a moment and try again.", file=sys.stderr)
        return 1
    except anthropic.APIStatusError as exc:
        print(f"Claude API error {exc.status_code}: {exc.message}", file=sys.stderr)
        return 1
    except anthropic.APIConnectionError:
        print("Could not reach the Claude API. Check your network connection.", file=sys.stderr)
        return 1
    return 0
