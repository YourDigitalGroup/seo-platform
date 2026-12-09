// ============================================================================
//  notify-summary: the Friday week-in-review (Fridays 3:30pm Central) to
//  notify_settings.summary_to (Scott, Jon): per strategist what was posted,
//  went live, approved and fixed this week, what is past due, and how they
//  engage with their emails. Same look and tracking as notify-strategists.
//  Actions (POST): preview · send (pg_cron; off while notify_settings.enabled
//  is false unless force) · test {to}. Callers: service role or a Super Admin.
// ============================================================================
import { createClient } from "npm:@supabase/supabase-js@2";

const VERSION = "1.0.0";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SVC = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = () => createClient(SB_URL, SVC, { auth: { persistSession: false } });

async function platformKey(name: string): Promise<string> {
  let v = "";
  try { const { data } = await admin().rpc("platform_key", { p_name: name }); if (typeof data === "string") v = data; } catch { /* fall back */ }
  return v || Deno.env.get(name) || "";
}

function isServiceRole(tok: string): boolean {
  if (!tok) return false;
  if (tok === SVC) return true;
  try {
    const part = tok.split(".")[1] || "";
    const claims = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=")));
    return claims?.role === "service_role";
  } catch { return false; }
}
async function gate(req: Request): Promise<{ who: string } | Response> {
  const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (isServiceRole(tok)) return { who: "service" };
  const a = admin();
  const { data } = await a.auth.getUser(tok);
  if (!data?.user) return json({ error: "sign in required" }, 401);
  const { data: prof } = await a.from("profiles").select("role").eq("id", data.user.id).maybeSingle();
  if (!prof || !["super_admin", "admin"].includes(String(prof.role))) return json({ error: "Super Admins only" }, 403);
  return { who: data.user.email || "admin" };
}

const DAY = 864e5;
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]!));
function splitHeader(body: string) {
  const lines = String(body || "").split("\n"); const meta: Record<string, string> = {}; let i = 0;
  while (i < lines.length) {
    const m = lines[i].match(/^(SLUG|TITLE TAG|META DESCRIPTION|H1)\s*:\s*(.+)$/i);
    if (m) { meta[m[1].toUpperCase()] = m[2].replace(/\s*\(\d+\s*chars?\)\s*$/i, "").trim(); i++; continue; }
    if (!lines[i].trim() && Object.keys(meta).length) { i++; continue; }
    break;
  }
  return { meta, body: Object.keys(meta).length ? lines.slice(i).join("\n") : String(body || "") };
}
function mdToPlain(md: string) {
  return String(md || "").replace(/!\[([^\]]*)\]\((https?:[^)\s]+)\)/g, (_w, a, u) => "[Photo: " + (a.trim() || "image") + " - " + u + "]")
    .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, "$1 ($2)").replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\*([^*]+)\*/g, "$1")
    .replace(/^#{1,6}\s+/gm, "").replace(/^>\s?/gm, "").replace(/\n{3,}/g, "\n\n").trim();
}
const fmtDay = (ms: number) => new Date(ms).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "America/Chicago" });
const chicagoDay = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
const LOGO_URL = "https://seo.yourdigitalgroupresources.com/assets/email-logo.png";

// ── Friday summary ────────────────────────────────────────────────────────
async function buildFriday(now: number) {
  const a = admin();
  const { data: st } = await a.from("notify_settings").select("*").eq("id", 1).maybeSingle();
  const base = String(st?.console_url || "https://seo.yourdigitalgroupresources.com/").replace(/\/?$/, "/");
  // Monday 00:00 Central this week
  const today = chicagoDay(now);
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(new Date(now).toLocaleDateString("en-US", { weekday: "short", timeZone: "America/Chicago" }));
  const back = (wd + 6) % 7;
  const monDay = new Date(Date.parse(today + "T12:00:00Z") - back * DAY).toISOString().slice(0, 10);
  const since = new Date(Date.parse(monDay + "T06:00:00Z")).toISOString();   // ~midnight Central
  const [{ data: clients }, { data: profs }] = await Promise.all([
    a.from("clients").select("id,name,url,status,strategist_id").eq("status", "active"),
    a.from("profiles").select("id,name,email,role"),
  ]);
  const cl = clients || []; const ids = cl.map((c: any) => c.id);
  const cById = new Map(cl.map((c: any) => [c.id, c]));
  const prof = new Map((profs || []).map((p: any) => [p.id, p]));
  const none = ["00000000-0000-0000-0000-000000000000"];
  const [{ data: pk }, { data: dv }, { data: lv }, { data: em }] = await Promise.all([
    a.from("packages").select("id,client_id").in("client_id", ids.length ? ids : none),
    a.from("deliverables").select("client_id,topic_id,delivered_at,due_at").in("client_id", ids.length ? ids : none).or(`delivered_at.gte.${since},and(due_at.gte.${since},due_at.lt.${new Date(now).toISOString()},delivered_at.is.null)`),
    a.from("wp_publish_events").select("client_id,title,url,published_at").in("client_id", ids.length ? ids : none).gte("published_at", since),
    a.from("notification_stats").select("recipient,kind,opens,clicks,ok").gte("sent_at", since).neq("kind", "test"),
  ]);
  const pkgClient = new Map((pk || []).map((p: any) => [p.id, p.client_id]));
  const pkgIds = (pk || []).map((p: any) => p.id);
  const [{ data: ap }, { data: fx }] = await Promise.all([
    a.from("content_drafts").select("package_id").eq("approved", true).gte("approved_at", since).in("package_id", pkgIds.length ? pkgIds : none),
    a.from("fixes").select("package_id").in("status", ["pushed", "verified"]).gte("updated_at", since).in("package_id", pkgIds.length ? pkgIds : none),
  ]);
  const topicIds = [...new Set((dv || []).map((d: any) => d.topic_id).filter(Boolean))];
  const { data: tps } = topicIds.length ? await a.from("content_topics").select("id,title,kind").in("id", topicIds) : { data: [] as any[] };
  const topic = new Map((tps || []).map((t: any) => [t.id, t]));
  type Row = { name: string; email: string; posts: number; placed: number; live: number; approved: number; fixes: number; missed: { client: string; title: string; due: number }[]; emails: number; opened: number; clicked: number; clients: number };
  const rows = new Map<string, Row>();
  const rowFor = (cid: string): Row | null => {
    const c: any = cById.get(cid); if (!c) return null;
    const p: any = c.strategist_id ? prof.get(c.strategist_id) : null;
    const key = p?.email || "unassigned";
    if (!rows.has(key)) rows.set(key, { name: p?.name || "No strategist", email: key, posts: 0, placed: 0, live: 0, approved: 0, fixes: 0, missed: [], emails: 0, opened: 0, clicked: 0, clients: 0 });
    return rows.get(key)!;
  };
  cl.forEach((c: any) => { const r = rowFor(c.id); if (r) r.clients++; });
  (dv || []).forEach((d: any) => {
    const r = rowFor(d.client_id); if (!r) return; const t: any = topic.get(d.topic_id) || {};
    if (d.delivered_at && d.delivered_at >= since) { if (t.kind === "gbp_post") r.posts++; else r.placed++; }
    else if (!d.delivered_at && d.due_at) r.missed.push({ client: (cById.get(d.client_id) as any)?.name || "", title: t.title || "(untitled)", due: Date.parse(d.due_at) });
  });
  (lv || []).forEach((e: any) => { const r = rowFor(e.client_id); if (r) r.live++; });
  (ap || []).forEach((d: any) => { const r = rowFor(pkgClient.get(d.package_id)); if (r) r.approved++; });
  (fx || []).forEach((f: any) => { const r = rowFor(pkgClient.get(f.package_id)); if (r) r.fixes++; });
  (em || []).forEach((e: any) => { const r = rows.get(String(e.recipient).toLowerCase()); if (r && e.ok) { r.emails++; if (e.opens > 0) r.opened++; if (e.clicks > 0) r.clicked++; } });
  const list = [...rows.values()].sort((x, y) => y.clients - x.clients);
  const tot = list.reduce((t, r) => ({ posts: t.posts + r.posts, placed: t.placed + r.placed, live: t.live + r.live, approved: t.approved + r.approved, fixes: t.fixes + r.fixes, missed: t.missed + r.missed.length }), { posts: 0, placed: 0, live: 0, approved: 0, fixes: 0, missed: 0 });
  const pct = (x: number, y: number) => y ? Math.round(100 * x / y) + "%" : "—";
  const cell = 'style="padding:8px 10px;border-top:1px solid #EEF0F3;font-size:13px;color:#1F2933;text-align:right"';
  const head = 'style="padding:8px 10px;font-size:11px;color:#6B7280;text-align:right;text-transform:uppercase;letter-spacing:.04em"';
  const fig = (n: number, label: string, bad = false) => `<td style="padding:10px 12px;background:${bad && n ? "#FEF2F2" : "#F6F6F8"};border-radius:10px"><div style="font-size:24px;font-weight:800;color:${bad && n ? "#B91C1C" : "#2C4863"}">${n}</div><div style="font-size:12px;color:#6B7280">${label}</div></td>`;
  const weekOf = new Date(Date.parse(monDay + "T12:00:00Z")).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
  const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"></head><body style="margin:0;padding:0;background:#EEF1F4">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#EEF1F4"><tr><td align="center" style="padding:24px 10px">
  <table role="presentation" width="680" cellpadding="0" cellspacing="0" style="max-width:680px;width:100%;background:#FFFFFF;border-radius:18px;overflow:hidden;border-collapse:separate;font-family:Manrope,Segoe UI,Helvetica,Arial,sans-serif">
    <tr><td style="background:#2C4863;padding:22px 24px 20px">
      <img src="${LOGO_URL}" width="112" height="42" alt="44i Digital" style="display:block;border:0;width:112px;height:42px">
      <div style="font-size:24px;font-weight:700;line-height:1.2;color:#FFFFFF;margin-top:16px">Week in review</div>
      <div style="font-size:14px;line-height:1.4;color:#C3D4E5;margin-top:4px">Week of ${esc(weekOf)} · what the team got done</div>
    </td></tr>
    <tr><td style="padding:18px 20px 20px">
    <table role="presentation" width="100%"><tr><td><table role="presentation" cellpadding="0" cellspacing="6" style="width:100%;margin:0 -6px 10px"><tr>
      ${fig(tot.posts, "Business Profile posts posted")}${fig(tot.placed + tot.live, "pieces live on sites")}${fig(tot.approved, "drafts approved")}${fig(tot.fixes, "fixes applied")}${fig(tot.missed, "tasks past due, not done", true)}
    </tr></table></td></tr>
    <tr><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FFFFFF;border:1px solid #E3E6EA;border-radius:12px;border-collapse:separate">
      <tr><td style="padding:8px 10px;font-size:11px;color:#6B7280;text-transform:uppercase;letter-spacing:.04em">Strategist</td><td ${head}>Clients</td><td ${head}>Posted</td><td ${head}>Live</td><td ${head}>Approved</td><td ${head}>Fixes</td><td ${head}>Past due</td><td ${head}>Emails opened / clicked</td></tr>
      ${list.map((r) => `<tr><td style="padding:8px 10px;border-top:1px solid #EEF0F3;font-size:13px;font-weight:600;color:#2C4863">${esc(r.name)}</td><td ${cell}>${r.clients}</td><td ${cell}>${r.posts}</td><td ${cell}>${r.placed + r.live}</td><td ${cell}>${r.approved}</td><td ${cell}>${r.fixes}</td><td ${r.missed.length ? 'style="padding:8px 10px;border-top:1px solid #EEF0F3;font-size:13px;color:#B91C1C;font-weight:700;text-align:right"' : cell}>${r.missed.length}</td><td ${cell}>${r.emails ? `${pct(r.opened, r.emails)} / ${pct(r.clicked, r.emails)}` : "—"}</td></tr>`).join("")}
    </table></td></tr>
    ${list.filter((r) => r.missed.length).map((r) => `<tr><td style="padding:14px 0 0"><div style="font-size:14px;font-weight:700;color:#2C4863">${esc(r.name)}: past due and not done</div>
      <ul style="margin:6px 0 0 18px;padding:0;font-size:13px;color:#1F2933">${r.missed.sort((x, y) => x.due - y.due).slice(0, 15).map((m) => `<li style="margin:2px 0">${esc(m.client)} · ${esc(m.title)} <span style="color:#6B7280">· due ${esc(fmtDay(m.due))}</span></li>`).join("")}${r.missed.length > 15 ? `<li style="color:#6B7280">…and ${r.missed.length - 15} more</li>` : ""}</ul></td></tr>`).join("")}
    <tr><td style="padding:16px 0 0;font-size:12px;color:#6B7280">"Posted" and "past due" count Business Profile posts and hand-placed pieces (marked in the platform). "Live" adds pieces that published themselves on connected sites. Opens are approximate; clicks are reliable. <a href="${esc(base)}" style="color:#6B7280">Open the platform</a></td></tr>
    </table></td></tr>
  </table></td></tr></table>{{PIXEL}}</body></html>`;
  return { settings: st, html, subject: `Week in review: ${tot.posts} posts, ${tot.placed + tot.live} pieces live, ${tot.approved} approved${tot.missed ? `, ${tot.missed} past due` : ""}`, totals: tot };
}

// ── open / click tracking (email-track verifies the same signature) ────────
let _tk: CryptoKey | null = null;
async function sig(msg: string): Promise<string> {
  if (!_tk) _tk = await crypto.subtle.importKey("raw", new TextEncoder().encode(SVC + "|email-track"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const b = await crypto.subtle.sign("HMAC", _tk, new TextEncoder().encode(msg));
  return [...new Uint8Array(b)].slice(0, 16).map((x) => x.toString(16).padStart(2, "0")).join("");
}
async function track(html: string, mid: string): Promise<string> {
  const T = `${SB_URL}/functions/v1/email-track`;
  const hrefs: string[] = [];
  html.replace(/href="(https?:\/\/[^"]+)"/g, (_m, u) => { hrefs.push(u); return ""; });
  const map = new Map<string, string>();
  let i = 0;
  for (const raw of hrefs) {
    if (map.has(raw)) continue;
    const u = raw.replace(/&amp;/g, "&");
    const n = i++;
    map.set(raw, `${T}?m=${mid}&i=${n}&u=${encodeURIComponent(u)}&s=${await sig(`${mid}|${n}|${u}`)}`);
  }
  let out = html.replace(/href="(https?:\/\/[^"]+)"/g, (_m, u) => `href="${esc(map.get(u) || u)}"`);
  out = out.replace("{{PIXEL}}", `<img src="${T}?m=${mid}&o=1&s=${await sig(`${mid}|open`)}" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0">`);
  return out;
}

async function sendEmail(from: string, to: string, subject: string, html: string): Promise<{ ok: boolean; error?: string }> {
  const key = await platformKey("RESEND_API_KEY");
  if (!key) return { ok: false, error: "RESEND_API_KEY is not set (Team & access → API keys)" };
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [to], subject, html, reply_to: "scott@44interactive.com" }),
  });
  if (r.ok) return { ok: true };
  return { ok: false, error: `Resend ${r.status}: ${(await r.text()).slice(0, 300)}` };
}
async function sendTracked(from: string, to: string, subject: string, html: string, log: { strategist_id: string | null; kind: string; keys: string[] }) {
  const mid = crypto.randomUUID();
  const r = await sendEmail(from, to, subject, await track(html, mid));
  await admin().from("notification_log").insert({ recipient: to, strategist_id: log.strategist_id, kind: log.kind, item_count: log.keys.length, item_keys: log.keys, ok: r.ok, error: r.error || null, message_id: mid, subject });
  return r;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const g = await gate(req); if (g instanceof Response) return g;
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "preview");
    const now = Date.now();
    const f = await buildFriday(now);
    if (action === "preview") return json({ ok: true, version: VERSION, subject: f.subject, totals: f.totals, to: f.settings?.summary_to, html: f.html.replace("{{PIXEL}}", "") });
    if (action !== "send" && action !== "test") return json({ error: "unknown action" }, 400);
    if (action === "send" && !f.settings?.enabled && !body.force) return json({ ok: true, skipped: "disabled — turn on notify_settings.enabled" });
    const to: string[] = action === "test" ? [String(body.to || "")] : (f.settings?.summary_to || []);
    const results: any[] = [];
    for (const r of to.filter((x) => /@/.test(x))) {
      const res = await sendTracked(f.settings?.from_address || "44i SEO Platform <noreply@mail.yourdigitalgroupresources.com>", r, (action === "test" ? "[TEST] " : "") + f.subject, f.html,
        { strategist_id: null, kind: action === "test" ? "test" : "friday_summary", keys: [`friday:${chicagoDay(now)}`] });
      results.push({ to: r, ok: res.ok, error: res.error });
    }
    return json({ ok: true, version: VERSION, sent: results });
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
