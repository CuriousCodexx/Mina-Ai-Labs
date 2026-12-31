import { NextResponse } from "next/server";
import { getCompany, listCompanies, saveCompany } from "@/lib/companies";
import { CompanySchema } from "@/lib/schema";

export const dynamic = "force-dynamic";

export async function GET() {
  const cs = await listCompanies();
  return NextResponse.json(cs.map((c) => ({ id: c.id, name: c.name, description: c.description })));
}

/** Saves a reviewed company.json. Only works where the disk is writable (local runs). */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const parsed = CompanySchema.safeParse(body?.company);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }, { status: 400 });
  if (!body?.overwrite && (await getCompany(parsed.data.id))) return NextResponse.json({ error: [`A company with id ${parsed.data.id} already exists`] }, { status: 409 });
  try {
    await saveCompany(parsed.data);
  } catch (e) {
    return NextResponse.json({ error: [`Could not save: ${(e as Error).message}. On Vercel, commit the file to companies/ instead.`] }, { status: 500 });
  }
  return NextResponse.json({ ok: true, id: parsed.data.id });
}
