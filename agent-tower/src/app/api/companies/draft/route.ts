import { NextResponse } from "next/server";
import { draftCompany } from "@/lib/draft";
import { liveAvailable } from "@/lib/live";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const description = String(body?.description ?? "").trim();
  const ceo = String(body?.ceo ?? "").trim() || "Mesut";
  if (description.length < 20) return NextResponse.json({ error: "Describe the business in a few sentences first." }, { status: 400 });
  const live = Boolean(body?.useClaude) && liveAvailable();
  try {
    const company = await draftCompany(description.slice(0, 20000), ceo, live);
    return NextResponse.json({ company, live });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
