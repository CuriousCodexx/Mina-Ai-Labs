"use client";
import { useState } from "react";
import type { Company } from "@/lib/schema";

export default function AddCompany({ live }: { live: boolean }) {
  const [desc, setDesc] = useState("");
  const [ceo, setCeo] = useState("");
  const [useClaude, setUseClaude] = useState(false);
  const [draft, setDraft] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function makeDraft() {
    setBusy(true); setMsg("");
    try {
      const r = await fetch("/api/companies/draft", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ description: desc, ceo, useClaude }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      setDraft(JSON.stringify(j.company as Company, null, 2));
      setMsg(j.live ? "Claude drafted this company. Check it, change anything, then save." : "This is a starter template. Edit the departments, people and processes, then save.");
    } catch (e) { setMsg((e as Error).message); }
    setBusy(false);
  }
  async function save() {
    setBusy(true); setMsg("");
    try {
      const company = JSON.parse(draft);
      const r = await fetch("/api/companies", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ company }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      location.href = `/c/${company.id}`;
    } catch (e) { setMsg((e as Error).message); setBusy(false); }
  }

  return (
    <div className="box" style={{ marginTop: 28 }}>
      <h2>Add a company</h2>
      <p className="small">Describe the business: what it sells, its projects and products, and how work gets done. You get a draft company file with departments, people and processes to check before saving.</p>
      <label className="small" htmlFor="desc">About the business</label>
      <textarea id="desc" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="For example: a small studio that publishes children's books and runs a YouTube channel..." />
      <div className="goal row" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <input aria-label="CEO name" placeholder="CEO name" value={ceo} onChange={(e) => setCeo(e.target.value)} style={{ flex: "0 1 220px" }} />
        <label className="small" style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <input type="checkbox" checked={useClaude} disabled={!live} onChange={(e) => setUseClaude(e.target.checked)} style={{ flex: "none", minHeight: 0 }} />
          {live ? "Draft with Claude (costs a few cents)" : "Draft with Claude (needs an API key on the server)"}
        </label>
        <button className="pri" disabled={busy} onClick={makeDraft}>{busy ? "Working..." : "Make a draft"}</button>
      </div>
      {draft && (
        <>
          <label className="small" htmlFor="draft">Company file (JSON)</label>
          <textarea id="draft" value={draft} onChange={(e) => setDraft(e.target.value)} style={{ minHeight: 320, fontFamily: "ui-monospace,monospace", fontSize: 13 }} />
          <button className="pri" disabled={busy} onClick={save}>Save company</button>
        </>
      )}
      {msg && <p className="small" role="status">{msg}</p>}
    </div>
  );
}
