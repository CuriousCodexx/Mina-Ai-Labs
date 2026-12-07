# Mina-Ai-Labs
Works at Mina Ai Labs

## CEO agent

An AI CEO for Mina AI Labs, built on Claude (`claude-opus-5-5`). It works with the founder, who keeps final authority. It can:

- **Set strategy and make decisions.** It sets and tracks goals (OKRs) and logs each decision with the options considered and the rationale.
- **Lead the department agents.** It hands tasks to a CTO, CFO, CMO, Head of Sales and COO. Each is its own Claude call. Independent tasks run in parallel, and the CEO weighs the reports it gets back.
- **Write a weekly brief.** It reads the company record, gathers department status, then writes and saves a brief.
- **Advise in chat.** You talk the business through with it interactively.

All company state lives in plain files under `company/`, so you can read, edit and commit it:

| File | What it holds |
|---|---|
| `company/profile.md` | Mission, product, team, market, money. **Fill this in first.** Every request reads it. |
| `goals.json` | Goals with status history |
| `decisions.jsonl` | Decision log |
| `metrics.jsonl` | Metric values you give the agent (it never invents numbers) |
| `delegations.jsonl` | Every task given to a department lead, with the report it returned |
| `memos/` | Briefs and plans the CEO saved |

### Setup

```bash
pip install -e .
```

```bash
ant auth login   # or set ANTHROPIC_API_KEY
```

### Use

```bash
python -m ceo_agent chat
```

```bash
python -m ceo_agent ask "We have 9 months of runway. Should we hire a second engineer or a salesperson first?"
```

```bash
python -m ceo_agent brief
```

```bash
python -m ceo_agent status
```

`status` makes no API call. To keep the record somewhere else, use `--company-dir PATH` or set `MINA_COMPANY_DIR`.

In chat, you can say things like "record MRR 4200 USD for 2026-11", "set a goal to sign 5 pilot customers by end of Q1", or "ask the CFO and CTO what launching in Europe would take".

### How it works

- `ceo_agent/agent.py` runs the tool-use loop on the Messages API. Thinking is adaptive, effort is `high` for the CEO and `medium` for department leads, and prompt caching is on. It also opts into server-side refusal fallback (`fallbacks: "default"`): if a safety check declines a request, the API re-runs it on Anthropic's recommended fallback model.
- `ceo_agent/tools.py` holds the 11 strict-schema tools: goals, decisions, delegation, metrics and memos.
- `ceo_agent/prompts.py` holds the CEO and department prompts. Edit these to change the agent's style or the department roster.
- `ceo_agent/store.py` reads and writes the `company/` files.

Run the tests (they use a fake client and make no API calls):

```bash
pip install -e ".[dev]" && pytest
```
