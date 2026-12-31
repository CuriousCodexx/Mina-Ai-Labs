import { NextResponse } from "next/server";
import { makeBrain } from "@/lib/brain";
import { getCompany } from "@/lib/companies";
import { addGoal, decide, hireAll, hireNext, step } from "@/lib/engine";
import { liveAvailable } from "@/lib/live";
import { getStore, withState } from "@/lib/store";
import { emptyState, type CompanyState } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string; action: string }> };

const view = (s: CompanyState) => ({ ...s, liveAvailable: liveAvailable() });

export async function GET(_req: Request, { params }: Ctx) {
  const { id, action } = await params;
  const company = await getCompany(id);
  if (!company) return NextResponse.json({ error: "Unknown company" }, { status: 404 });
  if (action !== "state") return NextResponse.json({ error: "Unknown action" }, { status: 404 });
  const s = await getStore().load(id);
  return NextResponse.json({ company, state: view(s) });
}

export async function POST(req: Request, { params }: Ctx) {
  const { id, action } = await params;
  const company = await getCompany(id);
  if (!company) return NextResponse.json({ error: "Unknown company" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const store = getStore();
  try {
    const result = await withState(store, id, async (s) => {
      switch (action) {
        case "hire": {
          if (body.what === "all") hireAll(company, s);
          else if (body.what === "reset") Object.assign(s, emptyState(id), { mode: s.mode });
          else hireNext(company, s);
          return { ok: true };
        }
        case "goal": {
          const text = String(body.text ?? "").trim();
          if (!text) throw new UserError("Write a goal first.");
          addGoal(company, s, text.slice(0, 2000));
          return { ok: true };
        }
        case "step": {
          const brain = makeBrain(s.mode === "live" && liveAvailable() ? "live" : "simulation");
          try {
            return await step(company, s, brain);
          } catch (e) {
            const msg = (e as Error).message;
            s.events.push({ id: s.nextEventId++, at: new Date().toISOString(), kind: "info", from: company.viceCeoId, text: `Problem: ${msg}` });
            // Push the stuck task to the back of the line so one failure doesn't block the rest.
            const stuck = s.tasks.filter((t) => ["todo", "doing", "review"].includes(t.status)).sort((a, b) => a.updatedAt.localeCompare(b.updatedAt))[0];
            if (stuck) stuck.updatedAt = new Date().toISOString();
            return { idle: `Problem: ${msg}` };
          }
        }
        case "decide": {
          decide(company, s, String(body.taskId), Boolean(body.approve), String(body.note ?? "").slice(0, 1000));
          return { ok: true };
        }
        case "mode": {
          if (body.mode === "live" && !liveAvailable()) throw new UserError("Add ANTHROPIC_API_KEY to the server first (see README).");
          s.mode = body.mode === "live" ? "live" : "simulation";
          return { ok: true };
        }
        default:
          throw new UserError("Unknown action");
      }
    });
    const s = await store.load(id);
    return NextResponse.json({ result, state: view(s) });
  } catch (e) {
    const status = e instanceof UserError ? 400 : 500;
    return NextResponse.json({ error: (e as Error).message }, { status });
  }
}

class UserError extends Error {}
