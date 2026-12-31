"use client";
import { useEffect, useRef } from "react";
import type { Company } from "@/lib/schema";
import type { CompanyState } from "@/lib/types";
import { mountTower } from "./tower";

type State = CompanyState & { liveAvailable: boolean };

export default function TowerView({ company, state }: { company: Company; state: State }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const api = async (action: string, body?: unknown) => {
      const r = await fetch(`/api/c/${company.id}/${action}`, body === undefined && action === "state"
        ? { cache: "no-store" }
        : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? `Request failed (${r.status})`);
      return j;
    };
    return mountTower(ref.current!, company, state, api);
    // Mount once; the tower keeps itself in sync with the server.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <div ref={ref} />;
}
