import { costUsd, type Brain, type Usage } from "./brain";
import { hiringQueue, peopleOf, type Company, type Seat } from "./schema";
import type { ActivityEvent, CompanyState, EventKind, Task } from "./types";

/**
 * The company's work loop. Each call to step() moves exactly one piece of work forward,
 * so the building can animate every hand-over:
 *
 *   goal (new)  -> Vice CEO splits it into department tasks          (plan)
 *   task todo   -> department head picks a specialist                (assign)
 *   task doing  -> specialist does the work                          (work, hands back)
 *   task review -> head approves, or sends it back with notes        (review)
 *                  approved + external -> waits for the CEO          (approval)
 *   CEO approve / send back                                          (decide)
 */

const MAX_REVIEW_ROUNDS = 2;

export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const now = () => new Date().toISOString();

export function hiredSeats(c: Company, s: CompanyState): Set<string> {
  const ids = new Set(peopleOf(c).filter((p) => p.isCeo || p.id === c.viceCeoId).map((p) => p.id));
  hiringQueue(c).slice(0, s.hired).forEach((p) => ids.add(p.id));
  return ids;
}

export function seat(c: Company, id: string): Seat {
  const p = peopleOf(c).find((x) => x.id === id);
  if (!p) throw new Error(`Unknown person ${id}`);
  return p;
}

function log(s: CompanyState, kind: EventKind, from: string, text: string, extra: Partial<ActivityEvent> = {}) {
  s.events.push({ id: s.nextEventId++, at: now(), kind, from, text, ...extra });
}

function touch(t: Task) {
  t.updatedAt = now();
}

// ---------- hiring ----------

export function hireNext(c: Company, s: CompanyState): Seat | null {
  const q = hiringQueue(c);
  const p = q[s.hired];
  if (!p) return null;
  s.hired++;
  const vice = seat(c, c.viceCeoId);
  const withHead = p.seat === 0 ? "" : ` with ${p.dept.head.name}`;
  log(s, "hire", vice.id, `${vice.name}${withHead} hired ${p.name} as ${p.role}, ${p.dept.name}.`, { to: p.id });
  return p;
}

export function hireAll(c: Company, s: CompanyState): number {
  let n = 0;
  while (hireNext(c, s)) n++;
  return n;
}

// ---------- budgets ----------

function spentToday(s: CompanyState, id?: string): number {
  const d = today();
  const rows = id ? [s.spend[id]].filter(Boolean) : Object.values(s.spend);
  return rows.filter((r) => r!.day === d).reduce((a, r) => a + r!.usd, 0);
}

function overBudget(c: Company, s: CompanyState, id: string): string | null {
  if (spentToday(s, id) >= c.budgets.agentUsdPerDay) return `daily limit of $${c.budgets.agentUsdPerDay} reached`;
  if (spentToday(s) >= c.budgets.companyUsdPerDay) return `company daily limit of $${c.budgets.companyUsdPerDay} reached`;
  return null;
}

function charge(s: CompanyState, id: string, u: Usage) {
  const d = today();
  const row = s.spend[id]?.day === d ? s.spend[id] : { day: d, usd: 0, inputTokens: 0, outputTokens: 0 };
  row.usd += costUsd(u);
  row.inputTokens += u.inputTokens;
  row.outputTokens += u.outputTokens;
  s.spend[id] = row;
}

// ---------- goals ----------

export function addGoal(c: Company, s: CompanyState, text: string) {
  const goal = { id: `g${Date.now().toString(36)}${s.goals.length}`, text: text.trim(), status: "new" as const, createdAt: now() };
  s.goals.push(goal);
  log(s, "goal", peopleOf(c).find((p) => p.isCeo)!.id, `New goal: ${goal.text}`, { to: c.viceCeoId });
  return goal;
}

// ---------- the step ----------

export type StepResult = { did: string } | { idle: string };

export async function step(c: Company, s: CompanyState, brain: Brain): Promise<StepResult> {
  const hired = hiredSeats(c, s);
  const vice = seat(c, c.viceCeoId);

  // 1. Plan the oldest new goal.
  const goal = s.goals.find((g) => g.status === "new");
  if (goal) {
    const why = overBudget(c, s, vice.id);
    if (why) return paused(s, vice, why);
    const depts = c.departments
      .filter((d) => d.id !== "exec" && hired.has(d.id + "0"))
      .map((d) => ({ id: d.id, name: d.name, projects: d.projects }));
    if (!depts.length) return { idle: "No department heads are hired yet. Hire some first." };
    const { plan, usage } = await brain.plan(c, vice, goal.text, depts);
    charge(s, vice.id, usage);
    goal.status = "planned";
    for (const t of plan.tasks) {
      const head = t.deptId + "0";
      s.tasks.push({
        id: `t${s.nextEventId}${s.tasks.length}`,
        goalId: goal.id,
        title: t.title,
        brief: t.brief,
        deptId: t.deptId,
        owner: head,
        status: "todo",
        external: t.external,
        attempts: 0,
        notes: [],
        createdAt: now(),
        updatedAt: now(),
      });
      log(s, "plan", vice.id, `Gave "${t.title}" to ${seat(c, head).name}`, { to: head, taskId: s.tasks.at(-1)!.id });
    }
    return { did: `Planned "${goal.text}" into ${plan.tasks.length} tasks` };
  }

  // 2. Move the task that has waited longest.
  const open = s.tasks
    .filter((t) => t.status === "todo" || t.status === "doing" || t.status === "review" || t.status === "blocked")
    .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
  for (const t of open) {
    const r = await advance(c, s, t, hired, brain);
    if (r) return r;
  }
  return { idle: "Nothing to do. Every task is done or waiting for you." };
}

function paused(s: CompanyState, who: Seat, why: string): StepResult {
  const last = s.events.at(-1);
  if (!(last?.kind === "budget" && last.from === who.id)) log(s, "budget", who.id, `${who.name} paused: ${why}.`);
  return { idle: `${who.name} is paused: ${why}.` };
}

async function advance(c: Company, s: CompanyState, t: Task, hired: Set<string>, brain: Brain): Promise<StepResult | null> {
  const head = seat(c, t.deptId + "0");
  const ctx = (agent: Seat) => ({ company: c, agent, title: t.title, brief: t.brief, notes: t.notes.map((n) => n.text), output: t.output });

  if (t.status === "blocked" || t.status === "todo") {
    if (!hired.has(head.id)) {
      if (t.status !== "blocked") {
        t.status = "blocked";
        touch(t);
        log(s, "info", c.viceCeoId, `"${t.title}" waits: ${head.dept.name} has no head yet.`, { taskId: t.id });
      }
      return null;
    }
    const team = head.dept.staff.map((_, i) => seat(c, head.dept.id + (i + 1))).filter((p) => hired.has(p.id));
    const why = overBudget(c, s, head.id);
    if (why) return paused(s, head, why);
    if (!team.length) {
      // No specialists yet: the head does it.
      t.owner = head.id;
      t.status = "doing";
      t.notes.push({ at: now(), by: head.id, text: `${head.name} is doing this personally; no specialist is hired yet.` });
      touch(t);
      log(s, "assign", head.id, `Took "${t.title}" personally`, { taskId: t.id });
      return { did: `${head.name} took "${t.title}"` };
    }
    const { assignment, usage } = await brain.assign(ctx(head), team);
    charge(s, head.id, usage);
    t.owner = assignment.assigneeId;
    t.status = "doing";
    t.notes.push({ at: now(), by: head.id, text: `Brief: ${assignment.brief}` });
    touch(t);
    const who = seat(c, t.owner);
    log(s, "assign", head.id, `Asked ${who.name} to do "${t.title}"`, { to: who.id, taskId: t.id });
    return { did: `${head.name} assigned "${t.title}" to ${who.name}` };
  }

  if (t.status === "doing") {
    const worker = seat(c, t.owner);
    const why = overBudget(c, s, worker.id);
    if (why) return paused(s, worker, why);
    log(s, "work", worker.id, `Working on "${t.title}"`, { taskId: t.id });
    const { output, usage } = await brain.work(ctx(worker));
    charge(s, worker.id, usage);
    t.output = output;
    t.attempts++;
    t.status = "review";
    touch(t);
    if (worker.id !== head.id) log(s, "handoff", worker.id, `Handed "${t.title}" to ${head.name} for review`, { to: head.id, taskId: t.id });
    return { did: `${worker.name} finished a draft of "${t.title}"` };
  }

  if (t.status === "review") {
    const why = overBudget(c, s, head.id);
    if (why) return paused(s, head, why);
    const { review, usage } = await brain.review(ctx(head));
    charge(s, head.id, usage);
    t.notes.push({ at: now(), by: head.id, text: `Review: ${review.feedback}` });
    if (!review.approved && t.attempts < MAX_REVIEW_ROUNDS) {
      t.status = "doing";
      touch(t);
      log(s, "review", head.id, `Sent "${t.title}" back: ${review.feedback}`, { to: t.owner, taskId: t.id });
      return { did: `${head.name} sent "${t.title}" back` };
    }
    if (t.external) {
      t.status = "waiting_ceo";
      touch(t);
      const ceo = peopleOf(c).find((p) => p.isCeo)!;
      log(s, "approval", head.id, `"${t.title}" needs ${c.ceo}'s approval before it goes out`, { to: ceo.id, taskId: t.id });
      return { did: `"${t.title}" is waiting for your approval` };
    }
    t.status = "done";
    touch(t);
    const note = review.approved ? "Approved" : "Accepted after the last review round";
    log(s, "review", head.id, `${note}: "${t.title}"`, { taskId: t.id });
    return { did: `${head.name} approved "${t.title}"` };
  }
  return null;
}

/** The CEO's decision on a task that waits for approval. Nothing external happens without "approve". */
export function decide(c: Company, s: CompanyState, taskId: string, approve: boolean, note = "") {
  const t = s.tasks.find((x) => x.id === taskId);
  if (!t) throw new Error("Task not found");
  if (t.status !== "waiting_ceo") throw new Error("This task is not waiting for your approval");
  const ceo = peopleOf(c).find((p) => p.isCeo)!;
  if (approve) {
    t.status = "done";
    t.notes.push({ at: now(), by: "ceo", text: `Approved by ${c.ceo}${note ? `: ${note}` : ""}` });
    log(s, "decision", ceo.id, `${c.ceo} approved "${t.title}"`, { to: t.owner, taskId: t.id });
  } else {
    t.status = "doing";
    t.notes.push({ at: now(), by: "ceo", text: `${c.ceo} sent it back: ${note || "needs changes"}` });
    log(s, "decision", ceo.id, `${c.ceo} sent "${t.title}" back`, { to: t.owner, taskId: t.id });
  }
  touch(t);
}
