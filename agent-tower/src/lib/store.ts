import fs from "node:fs/promises";
import path from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { emptyState, type CompanyState } from "./types";

/** Where company state lives. Swap implementations without touching the engine. */
export interface Store {
  load(companyId: string): Promise<CompanyState>;
  save(state: CompanyState): Promise<void>;
}

const MAX_EVENTS = 500;
const trim = (s: CompanyState): CompanyState => ({ ...s, events: s.events.slice(-MAX_EVENTS) });

/** Default: one JSON file per company in ./data. Good for running on your own computer. */
export class FileStore implements Store {
  constructor(private dir = path.join(process.cwd(), "data")) {}
  private file(id: string) {
    return path.join(this.dir, `${id}.state.json`);
  }
  async load(id: string): Promise<CompanyState> {
    try {
      return JSON.parse(await fs.readFile(this.file(id), "utf8")) as CompanyState;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return emptyState(id);
      throw e;
    }
  }
  async save(s: CompanyState): Promise<void> {
    await fs.mkdir(this.dir, { recursive: true });
    const tmp = this.file(s.companyId) + ".tmp";
    await fs.writeFile(tmp, JSON.stringify(trim(s)));
    await fs.rename(tmp, this.file(s.companyId));
  }
}

/** For tests. */
export class MemoryStore implements Store {
  private m = new Map<string, string>();
  async load(id: string) {
    const v = this.m.get(id);
    return v ? (JSON.parse(v) as CompanyState) : emptyState(id);
  }
  async save(s: CompanyState) {
    this.m.set(s.companyId, JSON.stringify(trim(s)));
  }
}

/**
 * Supabase: one row per company in table company_state (see supabase/migration.sql).
 * Use this when deploying to Vercel, where the disk is not kept.
 */
export class SupabaseStore implements Store {
  private db: SupabaseClient;
  constructor(url: string, serviceKey: string) {
    this.db = createClient(url, serviceKey, { auth: { persistSession: false } });
  }
  async load(id: string): Promise<CompanyState> {
    const { data, error } = await this.db.from("company_state").select("state").eq("company_id", id).maybeSingle();
    if (error) throw new Error(`Supabase load failed: ${error.message}`);
    return (data?.state as CompanyState | undefined) ?? emptyState(id);
  }
  async save(s: CompanyState): Promise<void> {
    const { error } = await this.db
      .from("company_state")
      .upsert({ company_id: s.companyId, state: trim(s), updated_at: new Date().toISOString() });
    if (error) throw new Error(`Supabase save failed: ${error.message}`);
  }
}

let cached: Store | null = null;
export function getStore(): Store {
  if (cached) return cached;
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
  cached = SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY ? new SupabaseStore(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY) : new FileStore();
  return cached;
}

/** Runs one change at a time per company so two requests can't overwrite each other in this process. */
const locks = new Map<string, Promise<unknown>>();
export async function withState<T>(store: Store, id: string, fn: (s: CompanyState) => Promise<T> | T): Promise<T> {
  const prev = locks.get(id) ?? Promise.resolve();
  const run = prev.then(async () => {
    const s = await store.load(id);
    const out = await fn(s);
    await store.save(s);
    return out;
  });
  locks.set(id, run.catch(() => undefined));
  return run;
}
