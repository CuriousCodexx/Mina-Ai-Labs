# Agent Tower

Run a company of AI agents as a building: one floor per department, a Vice CEO who hires every head and specialist one by one, and a CEO (you) who approves anything that would leave the company.

Every company is one file in `companies/`. Mina AI Labs ships as the first one. Add more from the home page.

## What works today

- **Company list and "Add a company".** Describe a business and get a draft company file (departments, people, expertise, processes, rhythm) to check and save. Drafting with Claude is optional; without it you get a starter template.
- **Building.** A top-down office per floor. Avatars walk to meetings, the lounge and each other. New hires walk in from the elevator. Click anyone to see their role, expertise and what they are doing.
- **Org tree** and **Work tree** (how each process moves through the company, with the CEO approval points marked). "Play this process" walks through the steps.
- **Hiring desk.** Hire next, auto-hire, hire all, start over. Hiring is saved on the server.
- **Tasks.** Give a goal. The Vice CEO splits it into department tasks, heads assign them, specialists do the work, heads review it (at most two rounds), and anything marked as leaving the company waits in **Waiting for your approval** with Approve and Send back.
- **Agents working** runs the company one step at a time. Every step is logged to Live activity and drives the avatars on the floor you are looking at.
- **Budgets.** Each agent and each company has a daily dollar limit (in the company file). An agent over its limit pauses.

## Simulation and live mode

The app starts in **simulation mode**: agents follow the real process with practice work and cost nothing.

**Live mode** makes each agent call Claude (leaders on `claude-opus-5-6`, specialists on `claude-sonnet-5-6`, both changeable with `LEADER_MODEL` and `SPECIALIST_MODEL`). It only becomes available when the server has Claude credentials, and you switch it on with the Simulation/Live button (it asks twice). Every step then costs money, up to the budgets in the company file.

Claude Opus 5.6 needs your Claude Console organization to use 30-day data retention. If your organization uses zero data retention, set `LEADER_MODEL=claude-opus-5-5`.

Live agents only write. They don't send email, post, publish or pay; connecting real tools is the next phase, and each will go through the approval inbox.

## Run it on your computer

Needs Node.js 20 or newer.

```bash
cd agent-tower
npm install
npm run dev          # http://localhost:3000
```

For live mode, give the server Claude credentials before starting it:

```bash
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

If you use `ant auth login`, also set `AGENT_TOWER_ALLOW_LIVE=1` so the app knows credentials are there. Copy `.env.example` to `.env.local` for the other settings.

## Where data is kept

- Without settings, state is saved in `./data/` as one JSON file per company. Good for your own computer.
- With `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` set, state is saved in Supabase. Run `supabase/migration.sql` in the Supabase SQL editor first. (This path is written but has not been run against a real Supabase project yet.)
- Company files live in `companies/`. On a host with a read-only disk (like Vercel), add companies by committing their JSON files.

## Deploy on Vercel

1. Import the repo in Vercel and set the root directory to `agent-tower`.
2. Add `APP_PASSWORD`, `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Add `ANTHROPIC_API_KEY` only when you want live mode.
3. Deploy. "Agents working" makes one short request per step, so it fits within normal function time limits.

## Company file

`companies/<id>.json`, checked on load:

- `id`, `name`, `description`, `ceo`, `viceCeoId` (the Vice CEO's seat, such as `exec1`)
- `budgets`: `agentUsdPerDay`, `companyUsdPerDay`
- `departments`: `id`, `floor`, `name`, `color`, `head` and `staff` (each `name`, `role`, `expertise`; the CEO's seat has `isCeo: true`), `projects`, `tasks` (ideas for simulated chatter)
- `processes`: steps with `owner` (a seat id: department id plus seat number, head is 0), `action`, `handover`, and `approval: true` where the CEO must approve
- `rhythm`: `when` and `what`

## Tests

```bash
npm test         # engine tests with a fake Claude: hiring order, goal to approval, send-backs, budgets
npm run typecheck
```

## Not built yet

- Connections to real tools (email, social, stores, payments), each gated by the approval inbox
- Scheduled daily brief, Friday report and monthly close
- An audit log page (every step is already recorded in the activity log)
