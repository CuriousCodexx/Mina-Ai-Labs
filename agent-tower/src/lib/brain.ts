import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { Company, Seat } from "./schema";

/**
 * The "brain" behind every agent decision. The engine only talks to this interface,
 * so tests and simulation mode use FakeBrain and live mode uses ClaudeBrain.
 */

export interface Usage {
  model: string;
  inputTokens: number;
  outputTokens: number;
}

export const PlanSchema = z.object({
  tasks: z
    .array(
      z.object({
        deptId: z.string().describe("id of the department that owns this task"),
        title: z.string().describe("short task title, under 80 characters"),
        brief: z.string().describe("what done looks like, 1 to 3 sentences"),
        external: z.boolean().describe("true if the result would be sent, posted, published, paid or signed outside the company"),
      }),
    )
    .min(1)
    .max(8),
});
export const AssignSchema = z.object({
  assigneeId: z.string().describe("person id of the specialist who should do this"),
  brief: z.string().describe("instructions for the specialist, 1 to 3 sentences"),
});
export const ReviewSchema = z.object({
  approved: z.boolean(),
  feedback: z.string().describe("one or two sentences: what is good, or exactly what to fix"),
});

export type Plan = z.infer<typeof PlanSchema>;
export type Assignment = z.infer<typeof AssignSchema>;
export type Review = z.infer<typeof ReviewSchema>;

export interface TaskContext {
  company: Company;
  agent: Seat;
  title: string;
  brief: string;
  notes: string[];
  output?: string;
}

export interface Brain {
  readonly live: boolean;
  plan(company: Company, viceCeo: Seat, goal: string, depts: { id: string; name: string; projects: string[] }[]): Promise<{ plan: Plan; usage: Usage }>;
  assign(ctx: TaskContext, team: Seat[]): Promise<{ assignment: Assignment; usage: Usage }>;
  work(ctx: TaskContext): Promise<{ output: string; usage: Usage }>;
  review(ctx: TaskContext): Promise<{ review: Review; usage: Usage }>;
}

/** USD per million tokens (input, output). Update when prices change. */
const PRICES: Record<string, [number, number]> = {
  "claude-opus-5-6": [4, 20],
  "claude-sonnet-5-6": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
};
export function costUsd(u: Usage): number {
  const [i, o] = PRICES[u.model] ?? [4, 20];
  return (u.inputTokens * i + u.outputTokens * o) / 1_000_000;
}

/** A person's standing instructions, built from company.json. */
export function systemPrompt(company: Company, a: Seat): string {
  const boss =
    a.id === company.viceCeoId
      ? `${company.ceo}, the CEO`
      : a.seat === 0
        ? "the Vice CEO"
        : `${a.dept.head.name}, ${a.dept.head.role}`;
  return [
    `You are ${a.name}, ${a.role} at ${company.name}. ${company.description}`,
    `Your expertise: ${a.expertise}.`,
    `Your department: ${a.dept.name}. Its projects: ${a.dept.projects.join("; ") || "none listed"}.`,
    `You report to ${boss}.`,
    `${company.ceo} is the human CEO. Nothing leaves the company (sending, posting, publishing, paying, signing) without the CEO's approval, so prepare such work as a ready-to-approve draft and never claim it was sent.`,
    `Do the work yourself in your reply. Be concrete and brief. If you need information you do not have, say exactly what is missing instead of inventing facts, numbers or quotes.`,
  ].join("\n");
}

function taskMessage(ctx: TaskContext, ask: string): string {
  const parts = [`Task: ${ctx.title}`, `Brief: ${ctx.brief}`];
  if (ctx.notes.length) parts.push(`Notes so far:\n${ctx.notes.map((n) => `- ${n}`).join("\n")}`);
  if (ctx.output) parts.push(`Current work:\n${ctx.output}`);
  parts.push(ask);
  return parts.join("\n\n");
}

export class ClaudeBrain implements Brain {
  readonly live = true;
  private client: Anthropic;
  constructor(
    private leaderModel = process.env.LEADER_MODEL || "claude-opus-5-6",
    private specialistModel = process.env.SPECIALIST_MODEL || "claude-sonnet-5-6",
    client?: Anthropic,
  ) {
    this.client = client ?? new Anthropic();
  }

  private modelFor(a: Seat) {
    return a.seat === 0 || a.dept.id === "exec" ? this.leaderModel : this.specialistModel;
  }

  private async structured<T extends z.ZodType>(model: string, system: string, user: string, schema: T, effort: "medium" | "high") {
    const res = await this.client.messages.parse({
      model,
      max_tokens: 16000,
      system,
      output_config: { effort, format: zodOutputFormat(schema) },
      messages: [{ role: "user", content: user }],
    });
    if (res.stop_reason !== "end_turn" || !res.parsed_output) {
      throw new Error(`No usable answer from ${model} (stop reason: ${res.stop_reason})`);
    }
    return { value: res.parsed_output as z.infer<T>, usage: { model, inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens } };
  }

  async plan(company: Company, vice: Seat, goal: string, depts: { id: string; name: string; projects: string[] }[]) {
    const list = depts.map((d) => `- ${d.id}: ${d.name} (projects: ${d.projects.join("; ") || "none"})`).join("\n");
    const user = `${company.ceo} set this goal:\n"${goal}"\n\nSplit it into 1 to 8 tasks, each owned by one of these departments (use the id):\n${list}\n\nOnly use departments that have staff. Mark a task external if its result would leave the company.`;
    const r = await this.structured(this.leaderModel, systemPrompt(company, vice), user, PlanSchema, "high");
    const known = new Set(depts.map((d) => d.id));
    return { plan: { tasks: r.value.tasks.filter((t) => known.has(t.deptId)) }, usage: r.usage };
  }

  async assign(ctx: TaskContext, team: Seat[]) {
    const list = team.map((p) => `- ${p.id}: ${p.name}, ${p.role} (${p.expertise})`).join("\n");
    const r = await this.structured(
      this.modelFor(ctx.agent),
      systemPrompt(ctx.company, ctx.agent),
      taskMessage(ctx, `Pick the best person on your team for this task and brief them.\nTeam:\n${list}`),
      AssignSchema,
      "medium",
    );
    const ok = team.some((p) => p.id === r.value.assigneeId);
    return { assignment: ok ? r.value : { ...r.value, assigneeId: team[0].id }, usage: r.usage };
  }

  async work(ctx: TaskContext) {
    const model = this.modelFor(ctx.agent);
    const res = await this.client.beta.messages.create({
      model,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: systemPrompt(ctx.company, ctx.agent),
      output_config: { effort: "medium" },
      messages: [
        {
          role: "user",
          content: taskMessage(ctx, ctx.output ? "Revise your work using the notes above. Reply with the full revised result." : "Do this task now. Reply with the finished result."),
        },
      ],
    });
    if (res.stop_reason === "refusal") throw new Error(`${ctx.agent.name} could not do this task (declined).`);
    const output = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim();
    if (!output) throw new Error(`${ctx.agent.name} returned no text (stop reason: ${res.stop_reason})`);
    return { output, usage: { model: res.model || model, inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens } };
  }

  async review(ctx: TaskContext) {
    const r = await this.structured(
      this.modelFor(ctx.agent),
      systemPrompt(ctx.company, ctx.agent),
      taskMessage(ctx, "Review this work against the brief. Approve it only if it is ready to hand on."),
      ReviewSchema,
      "medium",
    );
    return { review: r.value, usage: r.usage };
  }
}

/** Deterministic stand-in: costs nothing, used for simulation mode and tests. */
export class FakeBrain implements Brain {
  readonly live = false;
  /** Reject the first review of every task, to exercise the send-back loop. */
  constructor(private opts: { rejectFirstReview?: boolean } = {}) {}
  private u(): Usage {
    return { model: "simulation", inputTokens: 0, outputTokens: 0 };
  }
  async plan(_c: Company, _v: Seat, goal: string, depts: { id: string; name: string; projects: string[] }[]) {
    const pick = depts.slice(0, 3);
    return {
      plan: {
        tasks: pick.map((d, i) => ({
          deptId: d.id,
          title: `${["Plan the work", "Build the first version", "Draft the announcement"][i]} (${d.name})`,
          brief: `Deliver the ${d.name} part of the goal${d.projects[0] ? `, starting with ${d.projects[0]}` : ""}.`,
          external: i === 2,
        })),
      },
      usage: this.u(),
    };
  }
  async assign(ctx: TaskContext, team: Seat[]) {
    const p = team[ctx.title.length % team.length];
    return { assignment: { assigneeId: p.id, brief: `${p.name}, please take this: ${ctx.brief}` }, usage: this.u() };
  }
  async work(ctx: TaskContext) {
    const rev = ctx.output ? " (revised)" : "";
    return { output: `Draft${rev} by ${ctx.agent.name} for "${ctx.title}": outline, three key points and next steps. (Simulated work.)`, usage: this.u() };
  }
  async review(ctx: TaskContext) {
    const first = !ctx.notes.some((n) => n.startsWith("Review:"));
    const approved = !(this.opts.rejectFirstReview && first);
    return { review: { approved, feedback: approved ? "Looks good, ready to hand on." : "Add a clear next step and an owner." }, usage: this.u() };
  }
}

export function makeBrain(mode: "simulation" | "live"): Brain {
  return mode === "live" ? new ClaudeBrain() : new FakeBrain();
}
