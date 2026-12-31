import fs from "node:fs/promises";
import path from "node:path";
import { parseCompany, type Company } from "./schema";

/** Folder holding one company.json per company. */
export const COMPANIES_DIR = path.join(process.cwd(), "companies");

export async function listCompanies(dir = COMPANIES_DIR): Promise<Company[]> {
  const files = (await fs.readdir(dir)).filter((f) => f.endsWith(".json")).sort();
  const out: Company[] = [];
  for (const f of files) {
    const raw = JSON.parse(await fs.readFile(path.join(dir, f), "utf8"));
    out.push(parseCompany(raw));
  }
  return out;
}

export async function getCompany(id: string, dir = COMPANIES_DIR): Promise<Company | null> {
  if (!/^[a-z0-9-]+$/.test(id)) return null;
  try {
    const raw = JSON.parse(await fs.readFile(path.join(dir, `${id}.json`), "utf8"));
    return parseCompany(raw);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}

/** Saves a company file. Works where the disk is writable (local runs), not on Vercel. */
export async function saveCompany(c: Company, dir = COMPANIES_DIR): Promise<void> {
  await fs.writeFile(path.join(dir, `${c.id}.json`), JSON.stringify(c, null, 2) + "\n");
}
