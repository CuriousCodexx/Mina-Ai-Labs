import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { FakeBrain, type Brain } from "@/lib/brain";
import { addGoal, decide, hireAll, hireNext, hiredSeats, step } from "@/lib/engine";
import { hiringQueue, parseCompany, peopleOf } from "@/lib/schema";
import { emptyState } from "@/lib/types";

const raw = JSON.parse(fs.readFileSync(path.join(process.cwd(), "companies/mina-ai-labs.json"), "utf8"));
const company = parseCompany(raw);

async function runUntilIdle(s = emptyState(company.id), brain: Brain = new FakeBrain(), max = 100) {
  for (let i = 0; i < max; i++) {
    const r = await step(company, s, brain);
    if ("idle" in r) return { s, r, steps: i };
  }
  throw new Error("did not settle");
}

describe("company.json", () => {
  it("loads Mina AI Labs with 9 floors and 59 seats (you plus 58 agents)", () => {
    expect(company.departments).toHaveLength(9);
    expect(peopleOf(company)).toHaveLength(59);
    expect(hiringQueue(company)).toHaveLength(57);
  });

  it("rejects a process step with an unknown owner", () => {
    const bad = structuredClone(raw);
    bad.processes[0].steps[0].owner = "nobody9";
    expect(() => parseCompany(bad)).toThrow(/unknown owner/);
  });
});

describe("hiring", () => {
  it("starts with only the CEO and Vice CEO, then hires heads before their teams", () => {
    const s = emptyState(company.id);
    expect([...hiredSeats(company, s)].sort()).toEqual(["exec0", "exec1"]);
    const first = hireNext(company, s)!;
    expect(first.id).toBe("exec2");
    const second = hireNext(company, s)!;
    expect(second.id).toBe("prod0");
    expect(s.events.at(-1)?.text).toMatch(/Aria hired Leo as CEO of AI Products/);
  });

  it("stops when every seat is filled", () => {
    const s = emptyState(company.id);
    expect(hireAll(company, s)).toBe(57);
    expect(hireNext(company, s)).toBeNull();
  });
});

describe("work loop", () => {
  it("refuses to plan when no department head is hired", async () => {
    const s = emptyState(company.id);
    addGoal(company, s, "Launch Resume.ai v2");
    const r = await step(company, s, new FakeBrain());
    expect(r).toEqual({ idle: expect.stringMatching(/No department heads/) });
  });

  it("takes a goal through plan, assign, work and review, and stops external work for the CEO", async () => {
    const s = emptyState(company.id);
    hireAll(company, s);
    addGoal(company, s, "Launch Resume.ai v2");
    await runUntilIdle(s);
    expect(s.tasks.length).toBe(3);
    const external = s.tasks.filter((t) => t.external);
    expect(external.length).toBe(1);
    expect(external[0].status).toBe("waiting_ceo");
    expect(s.tasks.filter((t) => !t.external).every((t) => t.status === "done")).toBe(true);
    const kinds = new Set(s.events.map((e) => e.kind));
    for (const k of ["goal", "plan", "assign", "work", "handoff", "review", "approval"]) expect(kinds.has(k as never)).toBe(true);

    decide(company, s, external[0].id, true);
    expect(external[0].status).toBe("done");
    expect(() => decide(company, s, external[0].id, true)).toThrow(/not waiting/);
  });

  it("sends work back when the head rejects it, then finishes", async () => {
    const s = emptyState(company.id);
    hireAll(company, s);
    addGoal(company, s, "Publish B4 Dr. Failure");
    await runUntilIdle(s, new FakeBrain({ rejectFirstReview: true }));
    expect(s.events.some((e) => e.kind === "review" && /Sent .* back/.test(e.text))).toBe(true);
    expect(s.tasks.every((t) => t.attempts === 2)).toBe(true);
  });

  it("lets a head do the work when no specialist is hired", async () => {
    const s = emptyState(company.id);
    // Hire up to and including the AI Products head only.
    while (!hiredSeats(company, s).has("prod0")) hireNext(company, s);
    addGoal(company, s, "Fix sign-in");
    await runUntilIdle(s);
    expect(s.tasks.every((t) => t.deptId === "prod")).toBe(true);
    expect(s.tasks.every((t) => t.owner === "prod0")).toBe(true);
  });

  it("CEO send-back returns the task to its owner", async () => {
    const s = emptyState(company.id);
    hireAll(company, s);
    addGoal(company, s, "Newsletter");
    await runUntilIdle(s);
    const t = s.tasks.find((x) => x.status === "waiting_ceo")!;
    decide(company, s, t.id, false, "Shorter subject line");
    expect(t.status).toBe("doing");
    expect(t.notes.at(-1)?.text).toMatch(/Shorter subject line/);
  });
});

describe("budgets", () => {
  it("pauses an agent that hits the daily limit instead of calling the model", async () => {
    let calls = 0;
    const pricey: Brain = new (class extends FakeBrain {
      override async plan(...a: Parameters<FakeBrain["plan"]>) {
        calls++;
        const r = await super.plan(...a);
        return { ...r, usage: { model: "claude-opus-5-6", inputTokens: 0, outputTokens: 200_000 } }; // $4
      }
    })();
    const s = emptyState(company.id);
    hireAll(company, s);
    addGoal(company, s, "Goal one");
    addGoal(company, s, "Goal two");
    await step(company, s, pricey);
    const r = await step(company, s, pricey);
    expect(calls).toBe(1);
    expect(r).toEqual({ idle: expect.stringMatching(/paused: daily limit/) });
    expect(s.events.at(-1)?.kind).toBe("budget");
  });
});
