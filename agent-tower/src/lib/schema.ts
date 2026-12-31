import { z } from "zod";

/** One person (agent seat) in a department. */
export const PersonSchema = z.object({
  name: z.string().min(1),
  role: z.string().min(1),
  expertise: z.string().min(1),
  /** The human CEO. Only the executive department head should set this. */
  isCeo: z.boolean().optional(),
  /** Tools this agent may use once tools are connected (e.g. "email-draft"). */
  tools: z.array(z.string()).optional(),
});

export const DepartmentSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9-]*$/, "lowercase letters, digits and dashes"),
  floor: z.number().int().min(1),
  name: z.string().min(1),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  head: PersonSchema,
  staff: z.array(PersonSchema).min(1).max(8),
  projects: z.array(z.string()).default([]),
  /** Sample tasks used for speech bubbles in simulation mode. */
  tasks: z.array(z.string()).default([]),
});

export const ProcessStepSchema = z.object({
  /** Person id: department id + seat number, head = 0 (e.g. "pub1"). */
  owner: z.string(),
  action: z.string(),
  handover: z.string(),
  approval: z.boolean().optional(),
});

export const ProcessSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  loop: z.string().optional(),
  steps: z.array(ProcessStepSchema).min(1),
});

export const CompanySchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    name: z.string().min(1),
    description: z.string().default(""),
    ceo: z.string().min(1),
    /** Person id of the Vice CEO who hires everyone. */
    viceCeoId: z.string().default("exec1"),
    budgets: z
      .object({
        agentUsdPerDay: z.number().positive().default(2),
        companyUsdPerDay: z.number().positive().default(20),
      })
      .default({ agentUsdPerDay: 2, companyUsdPerDay: 20 }),
    departments: z.array(DepartmentSchema).min(2),
    processes: z.array(ProcessSchema).default([]),
    rhythm: z.array(z.object({ when: z.string(), what: z.string() })).default([]),
  })
  .superRefine((c, ctx) => {
    const ids = new Set(c.departments.map((d) => d.id));
    if (ids.size !== c.departments.length) ctx.addIssue({ code: "custom", message: "department ids must be unique" });
    const floors = new Set(c.departments.map((d) => d.floor));
    if (floors.size !== c.departments.length) ctx.addIssue({ code: "custom", message: "each department needs its own floor" });
    const people = new Set(peopleOf(c as Company).map((p) => p.id));
    if (!people.has(c.viceCeoId)) ctx.addIssue({ code: "custom", message: `viceCeoId ${c.viceCeoId} is not a person` });
    c.processes.forEach((p) =>
      p.steps.forEach((s, i) => {
        if (!people.has(s.owner))
          ctx.addIssue({ code: "custom", message: `process ${p.id} step ${i + 1}: unknown owner ${s.owner}` });
      }),
    );
  });

export type Person = z.infer<typeof PersonSchema>;
export type Department = z.infer<typeof DepartmentSchema>;
export type Process = z.infer<typeof ProcessSchema>;
export type Company = z.infer<typeof CompanySchema>;

/** A seat with its id and department, flattened for lookups. */
export interface Seat extends Person {
  id: string;
  seat: number;
  dept: Department;
}

/** Every seat in floor order (top floor first), head first in each department. */
export function peopleOf(c: Company): Seat[] {
  return [...c.departments]
    .sort((a, b) => b.floor - a.floor)
    .flatMap((d) => [d.head, ...d.staff].map((p, seat) => ({ ...p, id: d.id + seat, seat, dept: d })));
}

/**
 * The order the Vice CEO hires in: every seat except the CEO and the Vice CEO,
 * department heads before their teams, top floor first.
 */
export function hiringQueue(c: Company): Seat[] {
  return peopleOf(c).filter((p) => !p.isCeo && p.id !== c.viceCeoId);
}

export function parseCompany(raw: unknown): Company {
  return CompanySchema.parse(raw);
}
