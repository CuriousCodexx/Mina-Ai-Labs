/* The tower view: building, org tree, work tree and tasks for one company.
 * Plain DOM + SVG for speed (dozens of animated avatars); React only mounts it.
 * Everything shown comes from company.json and the server state. */
import type { Company, Department, Seat } from "@/lib/schema";
import type { ActivityEvent, CompanyState, Task } from "@/lib/types";

type State = CompanyState & { liveAvailable: boolean };
type Api = (action: string, body?: unknown) => Promise<{ state: State; result?: { did?: string; idle?: string } }>;

const NS = "http://www.w3.org/2000/svg";
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
const rnd = <T,>(a: T[]) => a[(Math.random() * a.length) | 0];
const tm = (iso?: string) => (iso ? new Date(iso) : new Date()).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/* ---------- people ---------- */
const SK = ["#f5d0b5", "#e8b48f", "#c98e62", "#a86b45", "#7a4a2c", "#5a3520"];
const HS = ["short", "long", "bun", "curly", "pony", "buzz"];
const HC = ["#2b1d14", "#1b1b1b", "#5a2e16", "#c98a3e", "#e9cf8a", "#140c08", "#8a6a4a"];
interface Look { s: string; h: string; hc: string; sh: string; g: boolean }
interface P extends Seat { look: Look; room?: string; home?: number[]; out?: number[][]; visit?: Spot | null }
interface Spot { room: string; pt: number[]; in: number[][]; label?: string; vip?: boolean; busy?: number; ref?: Spot }

function hair(L: Look, back: boolean) {
  const c = L.hc;
  if (back) {
    if (L.h === "long") return `<rect x="-12" y="-33" width="24" height="27" rx="11" fill="${c}"/>`;
    if (L.h === "pony") return `<ellipse cx="11" cy="-18" rx="4" ry="8" fill="${c}"/>`;
    if (L.h === "bun") return `<circle cx="0" cy="-35" r="5.5" fill="${c}"/>`;
    return "";
  }
  if (L.h === "curly") return [[-8, -28], [-3, -32], [3, -32], [8, -28], [10, -23], [-10, -23]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4.6" fill="${c}"/>`).join("");
  if (L.h === "buzz") return `<path d="M-10 -23a10 10 0 0 1 20 0q-10-3-20 0z" fill="${c}" opacity=".75"/>`;
  return `<path d="M-10.6 -21a10.6 10.6 0 0 1 21.2 0q-4-6-10.6-5.5q-6.6-.5-10.6 5.5z" fill="${c}"/>`;
}
function avatar(L: Look) {
  return `<ellipse cx="0" cy="15" rx="12" ry="3.5" fill="#000" opacity=".22"/>
 <rect x="-8" y="3" width="6" height="11" rx="2.5" fill="#2d3142"/><rect x="2" y="3" width="6" height="11" rx="2.5" fill="#2d3142"/>
 ${hair(L, true)}<rect x="-11" y="-13" width="22" height="19" rx="8" fill="${L.sh}"/><path d="M-4 -13l4 5 4-5z" fill="#fff" opacity=".85"/>
 <circle cx="0" cy="-22" r="10" fill="${L.s}"/>${hair(L, false)}
 <circle cx="-3.6" cy="-21" r="1.4" fill="#1d1d1d"/><circle cx="3.6" cy="-21" r="1.4" fill="#1d1d1d"/>
 <path d="M-3 -17q3 2.4 6 0" stroke="#7a3b2e" stroke-width="1.2" fill="none" stroke-linecap="round"/>
 ${L.g ? '<g stroke="#222" stroke-width=".9" fill="none"><circle cx="-3.6" cy="-21" r="3"/><circle cx="3.6" cy="-21" r="3"/><path d="M-.6 -21h1.2"/></g>' : ""}`;
}
const avSvg = (L: Look, size: number) => `<svg width="${size}" height="${size}" viewBox="-20 -42 40 60" aria-hidden="true">${avatar(L)}</svg>`;

const LAYOUT = `
<header>
  <div>
    <p class="crumb"><a href="/">All companies</a></p>
    <h1 data-r="title"></h1>
    <p data-r="intro"></p>
  </div>
  <div class="stats">
    <div><b data-r="sHired">0</b><span>agents hired</span></div>
    <div><b data-r="sOpen">0</b><span>open seats</span></div>
    <div><b data-r="sDepts">0</b><span>departments</span></div>
    <div><b data-r="sWait">0</b><span>waiting for you</span></div>
  </div>
</header>
<div class="bar">
  <button data-v="b" aria-pressed="true">Building</button>
  <button data-v="t" aria-pressed="false">Org tree</button>
  <button data-v="w" aria-pressed="false">Work tree</button>
  <button data-v="k" aria-pressed="false">Tasks <span data-r="waitBadge" class="badge" hidden></span></button>
  <span class="sp"></span>
  <span class="mode" data-r="mode"></span>
  <button data-r="work" aria-pressed="false">Agents working</button>
  <button data-r="pause">Pause</button>
</div>
<div data-view="b">
<main>
  <nav class="lift" data-r="lift" aria-label="Floors"></nav>
  <div class="stage"><svg data-r="office" viewBox="0 0 1200 760" role="img"></svg></div>
  <div class="panel">
    <div class="box" data-r="prof" aria-live="polite"></div>
    <div class="box">
      <h2 data-r="hireTitle">Hiring desk</h2>
      <div class="prog"><i data-r="pBar"></i></div>
      <p class="small" data-r="nextHire"></p>
      <div class="row">
        <button class="pri" data-r="bNext">Hire next</button>
        <button data-r="bAuto" aria-pressed="false">Auto-hire</button>
        <button data-r="bAll">Hire all</button>
        <button data-r="bReset">Start over</button>
      </div>
    </div>
    <div class="box"><h2>Live activity</h2><ul class="feed" data-r="feed"></ul></div>
  </div>
</main>
<section>
  <h2 data-r="rTitle"></h2>
  <p data-r="rSub"></p>
  <div class="chips" data-r="rProj"></div>
  <div data-r="roster"></div>
</section>
</div>
<section data-view="t" hidden>
  <h2>Org tree</h2>
  <p>You at the top, the Vice CEO under you, then each department head and their specialists. Dimmed boxes are seats not filled yet.</p>
  <div class="tw" data-r="treeBox"></div>
</section>
<section data-view="w" hidden>
  <h2>Work tree</h2>
  <p>How work moves through the company, step by step. Pink tags mark the points where nothing goes out until you approve it. Click a face to see that person on their floor.</p>
  <div class="pick" data-r="fPick"></div>
  <div data-r="fBody"></div>
  <h2 style="margin-top:36px">Company rhythm</h2>
  <div class="rhythm" data-r="rhythm"></div>
</section>
<section data-view="k" hidden>
  <h2>Tasks</h2>
  <p>Give the company a goal. The Vice CEO splits it into department tasks, heads assign them, specialists do the work and heads review it. Anything that would leave the company stops here for your approval.</p>
  <form class="goal" data-r="goalForm">
    <label for="goalText">New goal</label>
    <div class="row"><input id="goalText" data-r="goalText" placeholder="For example: launch Resume.ai v2 in January" autocomplete="off"><button class="pri" type="submit">Give to the Vice CEO</button></div>
  </form>
  <p class="small" data-r="stepMsg"></p>
  <h3>Waiting for your approval</h3>
  <div data-r="approvals"></div>
  <h3>All tasks</h3>
  <div data-r="tasks"></div>
  <h3>Spend today</h3>
  <div data-r="spend"></div>
</section>
<footer data-r="foot"></footer>`;

export function mountTower(root: HTMLElement, company: Company, initial: State, api: Api) {
  root.innerHTML = LAYOUT;
  const $ = (r: string) => root.querySelector(`[data-r="${r}"]`) as HTMLElement;
  let S = initial;

  /* people with looks and ids */
  const depts = [...company.departments].sort((a, b) => b.floor - a.floor);
  const P: P[] = [];
  depts.forEach((d) =>
    [d.head, ...d.staff].forEach((p, seat) => {
      const k = P.length;
      P.push({ ...p, id: d.id + seat, seat, dept: d, look: { s: SK[(k * 7) % 6], h: HS[(k * 5 + seat) % 6], hc: HC[(k * 3) % 7], sh: d.color, g: k % 4 === 1 } });
    }),
  );
  const byId = Object.fromEntries(P.map((p) => [p.id, p]));
  const vice = byId[company.viceCeoId];
  const ceo = P.find((p) => p.isCeo)!;
  const pre = new Set([ceo.id, vice.id]);
  const Q = P.filter((p) => !pre.has(p.id));
  const isH = (p: P) => pre.has(p.id) || Q.indexOf(p) < S.hired;

  const KEY = `agent-tower:${company.id}`;
  let ui = { floor: depts[0].id, sel: vice.id, view: "b", auto: false, work: false, flow: company.processes[0]?.id ?? "" };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "null");
    if (saved) ui = { ...ui, ...saved, auto: false, work: false };
  } catch { /* private mode */ }
  if (!depts.some((d) => d.id === ui.floor)) ui.floor = depts[0].id;
  if (!byId[ui.sel]) ui.sel = vice.id;
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(ui)); } catch { /* ignore */ } };

  $("title").textContent = `${company.name} tower`;
  $("intro").textContent = `${depts.length} floors, one department on each. ${vice.name}, your Vice CEO, hires every department head and specialist one by one. Pick a floor and click anyone to meet them.`;
  $("sDepts").textContent = String(depts.filter((d) => d.id !== ceo.dept.id).length);
  $("hireTitle").textContent = `${vice.name}'s hiring desk`;

  /* ---------- floor plan ---------- */
  const svg = $("office") as unknown as SVGSVGElement;
  const CY = 290;
  let rooms: Record<string, any> = {};
  let A: any[] = [];
  let spots: Spot[] = [];
  let gAgents: SVGGElement;
  let headA: any = null;
  const mix = (c: string, p: number) => `color-mix(in srgb,${c} ${p}%,var(--floor))`;
  const plant = (x: number, y: number) => `<rect x="${x - 7}" y="${y}" width="14" height="12" rx="3" fill="#a0522d"/><circle cx="${x}" cy="${y - 6}" r="9" fill="#3f8f4f"/><circle cx="${x - 6}" cy="${y - 1}" r="6" fill="#4aa35c"/><circle cx="${x + 6}" cy="${y - 2}" r="6" fill="#367d44"/>`;
  const inner = (r: string) => (rooms[r].top ? [rooms[r].cx, 218] : [rooms[r].cx, 365]);
  const door = (r: string) => (r === "corr" ? [] : [inner(r), [rooms[r].cx, CY]]);

  function makeAgent(p: P, start?: number[][]) {
    const a: any = { id: p.id, p };
    const g = document.createElementNS(NS, "g");
    g.setAttribute("class", "agent");
    g.setAttribute("tabindex", "0");
    g.setAttribute("role", "button");
    g.setAttribute("aria-label", `${p.name}, ${p.role}`);
    g.innerHTML = `<circle class="ring" cx="0" cy="-6" r="24" fill="none" stroke="#ff5c8a" stroke-width="3" opacity="0"/><g class="body">${avatar(p.look)}</g>
 <g class="tg"><rect x="-30" y="-50" width="60" height="13" rx="6.5" fill="${p.dept.color}"/><text class="nm" x="0" y="-40.5" text-anchor="middle">${esc(p.name)}</text></g>
 <g class="bubble" opacity="0"><rect y="-72" height="18" rx="9" fill="#fff" stroke="#1d2330" stroke-opacity=".2"/><path d="M-4 -54.5l4 5 4-5z" fill="#fff"/><text class="bub" x="0" y="-59.5" text-anchor="middle"></text></g>`;
    g.addEventListener("click", () => select(p.id));
    g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(p.id); } });
    gAgents.appendChild(g);
    Object.assign(a, { el: g, body: g.querySelector(".body"), bub: g.querySelector(".bubble"), tagEl: g.querySelector(".tg"), say: 0, face: 1, room: p.room, home: p.home, out: p.out, visit: p.visit });
    if (start) { a.x = start[0][0]; a.y = start[0][1]; a.path = start.slice(1); a.state = "back"; a.spot = null; a.doing = "Arriving for the first day"; }
    else { [a.x, a.y] = a.home; a.state = "sit"; a.t = 1 + Math.random() * 10; a.path = []; a.doing = "At the desk"; }
    A.push(a);
    if (p.seat === 0) headA = a;
    return a;
  }

  function build() {
    const d = depts.find((x) => x.id === ui.floor)!;
    const hp = byId[d.id + "0"];
    const staff = d.staff.map((_, i) => byId[d.id + (i + 1)]);
    rooms = {
      head: { x: 20, y: 20, w: 230, h: 220, cx: 135, top: 1, t: `${hp.name}\u2019s office`, sub: hp.role, c: d.color },
      board: { x: 260, y: 20, w: 230, h: 220, cx: 375, top: 1, t: "Project board", c: "#8fd3ff" },
      meet: { x: 500, y: 20, w: 330, h: 220, cx: 665, top: 1, t: "Meeting room", c: "#8fd3ff" },
      lounge: { x: 840, y: 20, w: 340, h: 220, cx: 1010, top: 1, t: "Lounge", c: "#8fd3ff" },
      corr: {},
    };
    const per = staff.length <= 2 ? 1 : 2, pods = Math.ceil(staff.length / per), pw = (1160 - (pods - 1) * 8) / pods;
    const desks: any[] = [];
    for (let i = 0; i < pods; i++) {
      const x = 20 + i * (pw + 8), mem = staff.slice(i * per, i * per + per), id = "pod" + i;
      rooms[id] = { x, y: 340, w: pw, h: 400, cx: x + pw / 2, t: mem.map((p) => p.name).join(" and "), c: d.color };
      const ys = mem.length === 2 ? [450, 600] : [520], off = Math.min(100, pw / 2 - 30);
      mem.forEach((p, k) => {
        const dy = ys[k], cx = x + pw / 2, h = isH(p);
        desks.push({ x: cx, y: dy, c: d.color, name: h ? p.name : "Open seat", open: !h });
        p.room = id; p.home = [cx, dy - 3]; p.out = [[cx, dy - 14], [cx + off, dy - 14], [cx + off, 368]]; p.visit = { room: id, pt: [cx + off, dy - 8], in: [[cx + off, 368]] };
      });
    }
    hp.room = "head"; hp.home = [135, 89]; hp.out = [[135, 80], [215, 80], [215, 205]]; hp.visit = null;
    desks.push({ x: 135, y: 92, c: d.color, name: isH(hp) ? hp.name : "Open seat", big: 1, open: !isH(hp) });
    spots = [
      { room: "lounge", pt: [1118, 104], in: [], label: "Getting coffee" }, { room: "lounge", pt: [1082, 112], in: [], label: "Getting coffee" },
      { room: "lounge", pt: [880, 122], in: [], label: "Water break" }, { room: "lounge", pt: [888, 196], in: [], label: "Quick break" }, { room: "lounge", pt: [930, 196], in: [], label: "Quick break" },
      { room: "lounge", pt: [925, 116], in: [], label: "Chatting in the lounge" }, { room: "lounge", pt: [995, 116], in: [], label: "Chatting in the lounge" },
      { room: "meet", pt: [605, 172], in: [], label: "Team meeting" }, { room: "meet", pt: [665, 172], in: [], label: "Team meeting" }, { room: "meet", pt: [725, 172], in: [], label: "Team meeting" },
      { room: "meet", pt: [625, 78], in: [[800, 205], [800, 78]], label: "Team meeting" }, { room: "meet", pt: [705, 78], in: [[800, 205], [800, 78]], label: "Team meeting" },
      { room: "meet", pt: [540, 112], in: [[540, 205]], label: "At the whiteboard" },
      { room: "board", pt: [330, 180], in: [], label: "Checking the project board" }, { room: "board", pt: [420, 180], in: [], label: "Updating the project board" },
      { room: "head", pt: [112, 168], in: [], label: `Reporting to ${hp.name}`, vip: true }, { room: "head", pt: [160, 168], in: [], label: `Reporting to ${hp.name}`, vip: true },
      { room: "corr", pt: [1150, 302], in: [], label: "Printing" },
    ];
    let s = `<rect width="1200" height="760" fill="var(--corr)"/><g opacity=".25" stroke="var(--wall)" stroke-width=".6">${Array.from({ length: 40 }, (_, i) => `<path d="M${i * 30} 240v100"/>`).join("")}</g>`;
    for (const [k, r] of Object.entries(rooms)) {
      if (k === "corr") continue;
      s += `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="${mix(r.c, k === "head" || !r.top ? 14 : 10)}" stroke="var(--wall)" stroke-width="8"/>`;
      const dy = r.top ? r.y + r.h : r.y;
      s += `<rect x="${r.cx - 28}" y="${dy - 6}" width="56" height="12" fill="var(--corr)"/>`;
      s += `<text class="rname" x="${r.x + 14}" y="${r.top ? r.y + 24 : r.y + 26}" fill="var(--txt)">${esc(r.t)}</text>`;
      if (r.sub) s += `<text class="lbl" x="${r.x + 14}" y="${r.y + 40}" opacity=".75">${esc(r.sub)}</text>`;
      if (!r.top) s += `<rect x="${r.x + 14}" y="${r.y + 34}" width="40" height="4" rx="2" fill="${r.c}"/>`;
    }
    s += `<rect x="1096" y="34" width="44" height="40" rx="5" fill="#3b3f4a"/><rect x="1104" y="44" width="14" height="10" rx="2" fill="#8fd3ff"/><circle cx="1130" cy="49" r="3" fill="#ff5c8a"/><rect x="1110" y="62" width="10" height="8" fill="#fff"/><text class="lbl" x="1096" y="88" font-size="9">coffee</text>`;
    s += `<rect x="866" y="64" width="22" height="34" rx="4" fill="#d9e6f2"/><rect x="869" y="54" width="16" height="14" rx="6" fill="#8fd3ff" opacity=".85"/>`;
    s += `<rect x="860" y="200" width="104" height="30" rx="8" fill="#355070"/><rect x="860" y="194" width="104" height="10" rx="5" fill="#45648a"/><circle cx="960" cy="118" r="22" fill="var(--deskTop)" stroke="var(--desk)" stroke-width="3"/>`;
    s += `<ellipse cx="1060" cy="170" rx="70" ry="30" fill="#ff5c8a" opacity=".12"/>` + plant(1160, 205) + plant(1160, 140);
    s += `<rect x="575" y="82" width="180" height="62" rx="12" fill="var(--deskTop)" stroke="var(--desk)" stroke-width="3"/>`;
    s += [600, 640, 680, 720].map((x) => `<rect x="${x - 9}" y="148" width="18" height="10" rx="3" fill="var(--chair)"/><rect x="${x - 9}" y="68" width="18" height="10" rx="3" fill="var(--chair)"/>`).join("");
    s += `<rect x="506" y="62" width="8" height="96" fill="#fff" stroke="#9aa5b1"/><path d="M509 80l3 10m-3 12l3 14m-3 12l3 10" stroke="${d.color}" stroke-width="1.5"/>`;
    s += `<rect x="610" y="100" width="40" height="26" rx="2" fill="#fff" opacity=".7"/><rect x="690" y="104" width="22" height="16" rx="2" fill="#3b3f4a"/>` + plant(812, 210);
    s += `<rect x="274" y="50" width="202" height="98" rx="4" fill="#fff" stroke="#9aa5b1"/>`;
    const cols = ["#ffe08a", "#b8e1ff", "#ffc2d4", "#c8f0c0"];
    d.projects.slice(0, 6).forEach((pr, i) => {
      const x = 280 + (i % 3) * 66, y = 56 + Math.floor(i / 3) * 46, w = pr.length > 13 ? pr.slice(0, 12) + "\u2026" : pr;
      s += `<rect x="${x}" y="${y}" width="62" height="40" rx="2" fill="${cols[i % 4]}"/><text class="note" x="${x + 4}" y="${y + 14}">${esc(w)}</text>`;
    });
    if (d.projects.length > 6) s += `<text class="lbl" x="278" y="162" font-size="9">+${d.projects.length - 6} more projects</text>`;
    s += plant(40, 210) + plant(232, 210) + `<rect x="28" y="60" width="10" height="70" fill="var(--desk)"/>`;
    s += `<rect x="20" y="252" width="70" height="76" rx="3" fill="#9aa5b1"/><rect x="26" y="258" width="28" height="70" fill="#c9d2dc"/><rect x="56" y="258" width="28" height="70" fill="#c9d2dc"/><circle cx="98" cy="290" r="5" fill="${d.color}"/><text class="lbl" x="100" y="262" font-size="9">elevator</text>`;
    s += `<rect x="1132" y="276" width="40" height="22" rx="4" fill="#d0d6de"/><rect x="1138" y="270" width="28" height="8" fill="#f8f8f8"/><text class="lbl" x="1128" y="320" font-size="9">printer</text>`;
    s += `<rect x="470" y="254" width="260" height="18" rx="9" fill="${d.color}" opacity=".3"/><text class="lbl" x="600" y="267" text-anchor="middle">Floor ${d.floor} · ${esc(d.name)}</text>`;
    Object.entries(rooms).forEach(([k, r]) => { if (k.startsWith("pod")) s += plant(r.x + 24, r.y + r.h - 22) + `<rect x="${r.x + r.w - 60}" y="${r.y + r.h - 20}" width="44" height="10" rx="3" fill="var(--desk)" opacity=".6"/>`; });
    desks.forEach((k) => { s += `<rect x="${k.x - 13}" y="${k.y - 26}" width="26" height="24" rx="6" fill="var(--chair)"/>`; });
    let df = "";
    desks.forEach((k) => {
      const w = k.big ? 130 : 120, c = k.open ? "#8a94a3" : k.c;
      df += `<g opacity="${k.open ? 0.55 : 1}"><rect x="${k.x - w / 2}" y="${k.y - 4}" width="${w}" height="36" rx="4" fill="var(--desk)"/><rect x="${k.x - w / 2}" y="${k.y - 4}" width="${w}" height="10" rx="4" fill="var(--deskTop)"/>
  <rect x="${k.x - w / 2 + 6}" y="${k.y - 20}" width="24" height="17" rx="2" fill="#2b2f3a"/><rect x="${k.x - w / 2 + 8}" y="${k.y - 18}" width="20" height="12" fill="${c}" opacity=".7"/><rect x="${k.x - w / 2 + 16}" y="${k.y - 4}" width="4" height="4" fill="#2b2f3a"/>
  <rect x="${k.x + w / 2 - 30}" y="${k.y - 9}" width="9" height="8" rx="2" fill="#fff"/>
  <rect x="${k.x - 30}" y="${k.y + 14}" width="60" height="13" rx="3" fill="${c}"/><text class="nm" x="${k.x}" y="${k.y + 24}" text-anchor="middle">${esc(k.name)}</text></g>`;
    });
    svg.innerHTML = `<g>${s}</g><g class="gA"></g><g style="pointer-events:none">${df}</g>`;
    gAgents = svg.querySelector(".gA") as SVGGElement;
    A = []; headA = null;
    [hp, ...staff].forEach((p) => { if (isH(p) && !p.isCeo) makeAgent(p); });
    svg.setAttribute("aria-label", `Floor ${d.floor}, ${d.name}: animated office floor plan`);
  }

  function bubble(a: any, txt: string, sec = 0) {
    const t = a.bub.querySelector("text"), r = a.bub.querySelector("rect");
    const s = txt.length > 54 ? txt.slice(0, 52) + "\u2026" : txt;
    t.textContent = s;
    const w = s.length * 5.3 + 16;
    r.setAttribute("x", -w / 2); r.setAttribute("width", w);
    a.bub.setAttribute("opacity", s ? 1 : 0); a.say = sec;
  }
  function plan(a: any): Spot | null {
    if (A.filter((b) => b.state !== "sit").length >= Math.max(2, A.length / 2)) return null;
    const opts: { w: number; sp: Spot }[] = [];
    spots.filter((sp) => !sp.busy).forEach((sp) => {
      let w = 1;
      if (sp.vip) w = a.p.seat === 0 ? 0 : headA && headA.state === "sit" ? 0.9 : a.p.dept.head.isCeo ? 0.9 : 0;
      if (sp.room === "meet") w *= 1.1;
      if (sp.room === a.room) w = 0;
      if (w > 0) opts.push({ w, sp });
    });
    A.forEach((b) => { if (b !== a && b.state === "sit" && b.visit && !b.visit.busy) opts.push({ w: 1, sp: { ...b.visit, label: `Talking to ${b.p.name}`, ref: b.visit } }); });
    let r = Math.random() * opts.reduce((x, o) => x + o.w, 0);
    for (const o of opts) if ((r -= o.w) <= 0) return o.sp;
    return null;
  }
  function route(a: any, sp: Spot) {
    if (sp.room === a.room) return [a.out[0], a.out[1], sp.pt];
    return [...a.out, ...door(a.room), ...door(sp.room).reverse(), ...sp.in, sp.pt];
  }
  function go(a: any, sp: Spot, label: string) {
    (sp.ref || sp).busy = 1; a.spot = sp; a.go = route(a, sp); a.path = [...a.go]; a.state = "walk"; a.doing = label; bubble(a, ""); upd(a);
  }
  function step(a: any, dt: number) {
    if (a.say > 0) { a.say -= dt; if (a.say <= 0) bubble(a, ""); }
    if (a.state === "sit" || a.state === "stay") {
      a.t -= dt;
      if (S.mode === "simulation" && a.state === "sit" && a.say <= 0 && Math.random() < dt * 0.05 && a.p.dept.tasks.length) { a.doing = rnd(a.p.dept.tasks); bubble(a, a.doing, 3.5); upd(a); }
      if (a.t <= 0) {
        if (a.state === "sit") { const sp = plan(a); if (!sp) { a.t = 3 + Math.random() * 5; return; } go(a, sp, sp.label || ""); }
        else { a.path = [...a.go].reverse().slice(1).concat([a.home]); a.state = "back"; a.doing = "Heading back to the desk"; bubble(a, ""); upd(a); }
      }
    } else {
      const tgt = a.path[0]; if (!tgt) return;
      const dx = tgt[0] - a.x, dy = tgt[1] - a.y, d = Math.hypot(dx, dy), v = 72 * dt;
      if (dx) a.face = dx < 0 ? -1 : 1;
      if (d <= v) {
        a.x = tgt[0]; a.y = tgt[1]; a.path.shift();
        if (!a.path.length) {
          if (a.state === "walk") { a.state = "stay"; a.t = 4 + Math.random() * 5; bubble(a, a.doing, a.t); }
          else { if (a.spot) (a.spot.ref || a.spot).busy = 0; a.state = "sit"; a.t = 7 + Math.random() * 12; a.doing = "At the desk"; a.face = 1; }
          upd(a);
        }
      } else { a.x += (dx / d) * v; a.y += (dy / d) * v; }
    }
  }
  let clock = 0;
  function draw() {
    A.forEach((a) => {
      const w = a.state === "walk" || a.state === "back";
      const bob = w ? -Math.abs(Math.sin(clock * 11 + a.x)) * 2.2 : Math.sin(clock * 2 + a.x) * 0.4;
      a.el.setAttribute("transform", `translate(${a.x.toFixed(1)} ${(a.y + bob).toFixed(1)})`);
      a.body.setAttribute("transform", `scale(${a.face || 1} 1)`);
      a.tagEl.setAttribute("opacity", a.state === "sit" ? 0 : 1);
    });
    [...A].sort((p, q) => p.y - q.y).forEach((a, i) => { if (gAgents.children[i] !== a.el) gAgents.appendChild(a.el); });
  }

  /* ---------- real events drive the avatars ---------- */
  let lastEvent = S.events.at(-1)?.id ?? 0;
  function playEvent(e: ActivityEvent) {
    const from = byId[e.from], to = e.to ? byId[e.to] : null;
    if (e.kind === "hire") {
      if (!to || to.dept.id !== ui.floor) return;
      build();
      const old = A.find((a) => a.id === to.id);
      if (old) { old.el.remove(); A.splice(A.indexOf(old), 1); }
      const path = [[58, 300], [58, CY], ...door(to.room!).reverse(), ...[...to.out!].reverse(), to.home!];
      bubble(makeAgent(to, path), `Hi, I'm ${to.name}!`, 3);
      return;
    }
    if (!from || from.dept.id !== ui.floor) return;
    const a = A.find((x) => x.id === from.id);
    if (!a) return;
    if (to && to.id !== from.id && to.dept.id === ui.floor && a.state === "sit") {
      const target = to.visit ? to.visit : spots.find((sp) => sp.vip && !sp.busy);
      if (target && !target.busy) { go(a, { ...target, ref: target }, e.text); return; }
    }
    bubble(a, e.text, 4);
    a.doing = e.text; upd(a);
  }

  /* ---------- panels ---------- */
  const curA = (id: string) => A.find((a) => a.id === id);
  function upd(a: any) { if (ui.sel === a.id) prof(); }
  function prof() {
    const p = byId[ui.sel] || vice, a = curA(p.id), h = isH(p);
    const boss = p.isCeo ? `Owner of ${company.name}` : p.id === vice.id ? `Reports to ${ceo.name}` : p.seat === 0 ? `Reports to ${vice.name}, Vice CEO` : `Reports to ${p.dept.head.name}, ${p.dept.head.role}`;
    const mine = S.tasks.filter((t) => t.owner === p.id && t.status !== "done").length;
    $("prof").innerHTML = `${avSvg(p.look, 104)}<br><span class="tag" style="background:${p.dept.color}">Floor ${p.dept.floor} · ${esc(p.dept.name)}</span><h2 style="margin-top:8px">${esc(p.name)}</h2><div class="role">${esc(p.role)}</div><div>${esc(p.expertise)}</div>
 <div class="now">${p.isCeo ? "This is you, the CEO." : h ? `Right now: <b>${esc(a ? a.doing : "At the desk")}</b>` : `Seat not filled yet. ${esc(vice.name)} will hire for it soon.`}</div>
 <div class="role" style="margin-top:12px">${esc(boss)}${mine ? ` · ${mine} open task${mine > 1 ? "s" : ""}` : ""}</div>`;
    A.forEach((b) => b.el.querySelector(".ring").setAttribute("opacity", b.id === ui.sel ? 1 : 0));
    root.querySelectorAll(".card").forEach((c) => c.setAttribute("aria-pressed", String((c as HTMLElement).dataset.id === ui.sel)));
  }
  function select(id: string) {
    ui.sel = id;
    const p = byId[id];
    if (p.dept.id !== ui.floor) { ui.floor = p.dept.id; build(); lift(); roster(); }
    prof(); save();
  }
  function lift() {
    $("lift").innerHTML = depts.map((d) => {
      const ps = P.filter((p) => p.dept === d);
      return `<button style="--c:${d.color}" data-f="${d.id}" aria-pressed="${d.id === ui.floor}"><b>${d.floor}</b>${esc(d.name)}<br><small>${ps.filter(isH).length} of ${ps.length} seats</small></button>`;
    }).join("");
  }
  function roster() {
    const d = depts.find((x) => x.id === ui.floor)!, ps = P.filter((p) => p.dept === d);
    $("rTitle").textContent = `Floor ${d.floor} · ${d.name}`;
    $("rSub").textContent = `${ps.filter(isH).length} of ${ps.length} seats filled. ${d.projects.length} projects on this floor:`;
    $("rProj").innerHTML = d.projects.map((x) => `<span>${esc(x)}</span>`).join("");
    const grp: [string, P[]][] = [["Leadership", ps.slice(0, 1)], ["Team", ps.slice(1)]];
    $("roster").innerHTML = grp.map(([g, l]) => `<div class="team"><h3 style="color:${d.color}">${g}</h3><div class="cards">${l.map((p) => `<button class="card${isH(p) ? "" : " off"}" data-id="${p.id}" aria-pressed="false">${avSvg(p.look, 64)}<div><b>${esc(p.name)}${isH(p) ? "" : " · open seat"}</b><span>${esc(p.role)}</span><span>${esc(p.expertise)}</span></div></button>`).join("")}</div></div>`).join("");
    prof();
  }
  function tree() {
    const node = (p: P) => `<div class="node${isH(p) ? "" : " off"}" style="--c:${p.dept.color}"><div><b>${esc(p.name)} · ${esc(p.role)}</b><small>${esc(p.expertise)}</small></div><span class="st">${p.isCeo ? "you" : isH(p) ? "hired" : "open"}</span></div>`;
    const ex = ceo.dept, rest = depts.filter((d) => d !== ex);
    const others = [ex.head, ...ex.staff].map((_, i) => byId[ex.id + i]).filter((p) => p.id !== ceo.id && p.id !== vice.id);
    $("treeBox").innerHTML = `<ul class="tree"><li>${node(ceo)}<ul><li>${node(vice)}<ul>${others.map((p) => `<li>${node(p)}</li>`).join("")}</ul>
 <ul class="depts">${rest.map((d) => { const ps = P.filter((p) => p.dept === d); return `<li>${node(ps[0])}<ul>${ps.slice(1).map((p) => `<li>${node(p)}</li>`).join("")}</ul></li>`; }).join("")}</ul></li></ul></li></ul>`;
  }
  let fStep = -1, fTimer: ReturnType<typeof setInterval> | undefined;
  function flows() {
    if (!company.processes.length) { $("fBody").innerHTML = "<p>No processes in this company's settings yet.</p>"; return; }
    $("fPick").innerHTML = company.processes.map((f) => `<button data-f="${esc(f.id)}" aria-pressed="${f.id === ui.flow}">${esc(f.name)}</button>`).join("");
    const f = company.processes.find((x) => x.id === ui.flow) ?? company.processes[0];
    const dn = [...new Set(f.steps.map((s) => byId[s.owner]?.dept.name))];
    $("fBody").innerHTML = `<div class="fhead"><div><h3>${esc(f.name)}</h3><p>${esc(f.description)} ${f.steps.length} steps across ${dn.length} ${dn.length > 1 ? "departments" : "department"}.</p></div><button class="pri" data-r="fPlay">Play this process</button></div>
 <ol class="steps">${f.steps.map((s, i) => { const p = byId[s.owner]; return `<li class="stepi${i === fStep ? " on" : ""}" style="--c:${p.dept.color}"><button class="who" data-p="${p.id}" aria-label="Show ${esc(p.name)} on floor ${p.dept.floor}">${avSvg(p.look, 46)}</button>
 <div class="card2"><b>${i + 1}. ${esc(p.name)}</b>${s.approval ? '<span class="gate">Needs your approval</span>' : ""}<div class="meta">${esc(p.role)} · floor ${p.dept.floor}, ${esc(p.dept.name)}</div><div class="out">${esc(s.action)}</div><div class="meta">Hands over: ${esc(s.handover)}</div></div></li>`; }).join("")}</ol>
 ${f.loop ? `<p class="loopnote">${esc(f.loop)}</p>` : ""}`;
    $("fPlay").onclick = () => {
      clearInterval(fTimer); fStep = 0; flows();
      const show = () => { root.querySelectorAll(".stepi").forEach((e, i) => e.classList.toggle("on", i === fStep)); (root.querySelectorAll(".stepi")[fStep] as HTMLElement)?.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" }); };
      show();
      fTimer = setInterval(() => { fStep++; if (fStep >= f.steps.length) { clearInterval(fTimer); fStep = -1; root.querySelectorAll(".stepi").forEach((e) => e.classList.remove("on")); return; } show(); }, 1600);
    };
  }
  $("rhythm").innerHTML = company.rhythm.map((r) => `<div><b>${esc(r.when)}</b><span>${esc(r.what)}</span></div>`).join("");

  const statusWord: Record<Task["status"], string> = { todo: "To do", doing: "In progress", review: "In review", waiting_ceo: "Waiting for you", done: "Done", blocked: "Waiting for a hire" };
  function taskCard(t: Task, actions: boolean) {
    const o = byId[t.owner], d = company.departments.find((x) => x.id === t.deptId);
    const notes = t.notes.map((n) => `<li><time>${tm(n.at)}</time>${esc(n.text)}</li>`).join("");
    return `<details class="task" style="--c:${d?.color ?? "#8fd3ff"}"${actions ? " open" : ""}><summary><span class="st st-${t.status}">${statusWord[t.status]}</span> <b>${esc(t.title)}</b><span class="meta"> · ${esc(o?.name ?? t.owner)}, ${esc(d?.name ?? "")}${t.external ? " · leaves the company" : ""}</span></summary>
 <p>${esc(t.brief)}</p>${t.output ? `<pre class="out">${esc(t.output)}</pre>` : ""}${notes ? `<ul class="notes">${notes}</ul>` : ""}
 ${actions ? `<div class="row"><input data-note="${esc(t.id)}" placeholder="Optional note" aria-label="Note for ${esc(t.title)}"><button class="pri" data-ok="${esc(t.id)}">Approve</button><button data-back="${esc(t.id)}">Send back</button></div>` : ""}</details>`;
  }
  function tasksView() {
    const wait = S.tasks.filter((t) => t.status === "waiting_ceo");
    $("approvals").innerHTML = wait.length ? wait.map((t) => taskCard(t, true)).join("") : `<p class="small">Nothing is waiting for you.</p>`;
    const rest = [...S.tasks].filter((t) => t.status !== "waiting_ceo").reverse();
    $("tasks").innerHTML = rest.length ? rest.map((t) => taskCard(t, false)).join("") : `<p class="small">No tasks yet. Give the company a goal above.</p>`;
    const rows = Object.entries(S.spend).filter(([, v]) => v.usd > 0).sort((a, b) => b[1].usd - a[1].usd);
    const total = rows.reduce((a, [, v]) => a + v.usd, 0);
    $("spend").innerHTML = S.mode === "simulation" && !rows.length ? `<p class="small">Simulation mode costs nothing.</p>` :
      `<p class="small">$${total.toFixed(2)} of the $${company.budgets.companyUsdPerDay} company limit. Each agent may spend $${company.budgets.agentUsdPerDay} a day.</p>` +
      rows.map(([id, v]) => `<div class="spendrow"><span>${esc(byId[id]?.name ?? id)}</span><i style="width:${Math.min(100, (v.usd / company.budgets.agentUsdPerDay) * 100)}%"></i><span>$${v.usd.toFixed(2)}</span></div>`).join("");
  }
  function feed() {
    const ev = S.events.slice(-30).reverse();
    $("feed").innerHTML = ev.length ? ev.map((e) => { const p = byId[e.from]; return `<li><time>${tm(e.at)}</time><span class="dot" style="--c:${p?.dept.color ?? "#8fd3ff"}"></span><b>${esc(p?.name ?? e.from)}</b> · ${esc(e.text)}</li>`; }).join("") : `<li>Nothing yet. Hire some agents, then give the company a goal on the Tasks tab.</li>`;
  }
  function stats() {
    const n = P.filter(isH).length, nx = Q[S.hired];
    $("sHired").textContent = String(n - 1);
    $("sOpen").textContent = String(P.length - n);
    const wait = S.tasks.filter((t) => t.status === "waiting_ceo").length;
    $("sWait").textContent = String(wait);
    const wb = $("waitBadge"); wb.hidden = !wait; wb.textContent = String(wait);
    ($("pBar") as HTMLElement).style.width = (S.hired / Q.length) * 100 + "%";
    $("nextHire").textContent = nx ? `Next: ${nx.role}, ${nx.dept.name} (floor ${nx.dept.floor})` : "Every seat is filled. The whole company is at work.";
    ($("bNext") as HTMLButtonElement).disabled = ($("bAll") as HTMLButtonElement).disabled = !nx;
    if (!nx) ui.auto = false;
    $("bAuto").setAttribute("aria-pressed", String(ui.auto));
    $("work").setAttribute("aria-pressed", String(ui.work));
    $("mode").innerHTML = S.mode === "live"
      ? `<button class="live" data-r="modeBtn" title="Agents call Claude and spend real money">Live</button>`
      : `<button class="sim" data-r="modeBtn" title="${S.liveAvailable ? "Switch to live agents" : "Add a Claude API key to the server to go live"}">Simulation</button>`;
    $("foot").textContent = S.mode === "live"
      ? "Live mode: agents call Claude and every step costs money. Anything that would leave the company waits for your approval."
      : "Simulation mode: agents follow the real process with practice work and cost nothing. Agent names and faces are invented.";
  }

  /* ---------- talking to the server ---------- */
  let busy = false;
  async function call(action: string, body?: unknown) {
    const r = await api(action, body);
    apply(r.state);
    return r;
  }
  function apply(next: State) {
    const hiredChanged = next.hired !== S.hired;
    S = next;
    const fresh = S.events.filter((e) => e.id > lastEvent);
    lastEvent = S.events.at(-1)?.id ?? lastEvent;
    if (hiredChanged && !fresh.some((e) => e.kind === "hire" && byId[e.to ?? ""]?.dept.id === ui.floor)) build();
    fresh.forEach(playEvent);
    lift(); roster(); stats(); feed(); tree(); tasksView();
  }

  function view(v: string) {
    ui.view = v; save();
    root.querySelectorAll("[data-view]").forEach((el) => ((el as HTMLElement).hidden = (el as HTMLElement).dataset.view !== v));
    root.querySelectorAll("[data-v]").forEach((b) => b.setAttribute("aria-pressed", String((b as HTMLElement).dataset.v === v)));
    if (v === "w") flows();
  }

  root.addEventListener("click", async (e) => {
    const t = e.target as HTMLElement;
    const b = t.closest("button") as HTMLButtonElement | null;
    if (!b) return;
    try {
      if (b.dataset.v) return view(b.dataset.v);
      if (b.closest('[data-r="lift"]') && b.dataset.f) { ui.floor = b.dataset.f; const d = depts.find((x) => x.id === ui.floor)!; ui.sel = (d.head.isCeo ? vice : byId[d.id + "0"]).id; build(); lift(); roster(); save(); return; }
      if (b.closest('[data-r="fPick"]') && b.dataset.f) { clearInterval(fTimer); ui.flow = b.dataset.f; fStep = -1; save(); return flows(); }
      if (b.classList.contains("who") && b.dataset.p) { clearInterval(fTimer); view("b"); select(b.dataset.p); root.querySelector(".stage")?.scrollIntoView({ block: "start" }); return; }
      if (b.classList.contains("card") && b.dataset.id) { select(b.dataset.id); root.querySelector(".stage")?.scrollIntoView({ behavior: "smooth", block: "nearest" }); return; }
      const r = b.dataset.r;
      if (r === "bNext") { ui.auto = false; const nx = Q[S.hired]; if (nx && nx.dept.id !== ui.floor) { ui.floor = nx.dept.id; ui.sel = nx.id; build(); } await call("hire", { what: "next" }); return; }
      if (r === "bAuto") { ui.auto = !ui.auto; hireTimer = 0; stats(); return; }
      if (r === "bAll") { ui.auto = false; await call("hire", { what: "all" }); build(); lift(); roster(); return; }
      if (r === "bReset") {
        if (b.dataset.armed !== "1") { b.dataset.armed = "1"; b.textContent = "Tap again to clear everything"; setTimeout(() => { b.dataset.armed = ""; b.textContent = "Start over"; }, 4000); return; }
        ui.auto = false; ui.work = false; await call("hire", { what: "reset" }); build(); lift(); roster(); b.textContent = "Start over"; b.dataset.armed = ""; return;
      }
      if (r === "work") { ui.work = !ui.work; stats(); if (ui.work) runWork(); return; }
      if (r === "pause") { paused = !paused; b.textContent = paused ? "Play" : "Pause"; last = performance.now(); return; }
      if (r === "modeBtn") {
        if (S.mode === "simulation" && !S.liveAvailable) { $("stepMsg").textContent = "To go live, add ANTHROPIC_API_KEY to the server's settings (see README), then restart."; view("k"); return; }
        if (S.mode === "simulation" && b.dataset.armed !== "1") { b.dataset.armed = "1"; b.textContent = "Tap again: agents will spend real money"; setTimeout(() => { b.dataset.armed = ""; stats(); }, 5000); return; }
        await call("mode", { mode: S.mode === "live" ? "simulation" : "live" }); return;
      }
      if (b.dataset.ok || b.dataset.back) {
        const id = b.dataset.ok || b.dataset.back!;
        const note = (root.querySelector(`[data-note="${CSS.escape(id)}"]`) as HTMLInputElement | null)?.value ?? "";
        await call("decide", { taskId: id, approve: Boolean(b.dataset.ok), note });
      }
    } catch (err) {
      $("stepMsg").textContent = (err as Error).message;
    }
  });
  ($("goalForm") as HTMLFormElement).addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = $("goalText") as HTMLInputElement;
    try {
      await call("goal", { text: input.value });
      input.value = "";
      $("stepMsg").textContent = `${vice.name} has the goal. Turn on "Agents working" to let the company run.`;
    } catch (err) { $("stepMsg").textContent = (err as Error).message; }
  });

  async function runWork() {
    while (ui.work && !disposed) {
      if (!busy) {
        busy = true;
        try {
          const r = await call("step");
          const msg = r.result?.did ?? r.result?.idle ?? "";
          $("stepMsg").textContent = msg;
          if (r.result && "idle" in r.result) { ui.work = false; stats(); }
        } catch (err) { $("stepMsg").textContent = (err as Error).message; ui.work = false; stats(); }
        busy = false;
      }
      await new Promise((res) => setTimeout(res, S.mode === "live" ? 1200 : 2600));
    }
  }

  /* ---------- loop ---------- */
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let paused = reduce, last = performance.now(), hireTimer = 0, pollTimer = 0, disposed = false, raf = 0;
  $("pause").textContent = paused ? "Play" : "Pause";
  function loop(now: number) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!paused) { clock += dt; A.forEach((a) => step(a, dt)); }
    hireTimer -= dt;
    if (ui.auto && hireTimer < 0 && !busy) { hireTimer = 5; busy = true; call("hire", { what: "next" }).catch((e) => ($("stepMsg").textContent = e.message)).finally(() => (busy = false)); }
    pollTimer -= dt;
    if (pollTimer < 0 && !busy && !ui.work) { pollTimer = 8; busy = true; api("state").then((r) => apply(r.state)).catch(() => undefined).finally(() => (busy = false)); }
    draw();
    raf = requestAnimationFrame(loop);
  }
  build(); lift(); roster(); stats(); feed(); tree(); tasksView(); view(ui.view);
  raf = requestAnimationFrame(loop);
  return () => { disposed = true; cancelAnimationFrame(raf); clearInterval(fTimer); };
}
