// ============================================================================
//  notify-strategists 2.0: strategist emails for the MANUAL work on their
//  clients, with step-by-step instructions and links that open the exact item.
// ----------------------------------------------------------------------------
//  weekly  (Mondays 7:20am Central) one email per strategist with the week:
//          Business Profile posts and hand-placed website pieces due each day,
//          anything overdue, drafts to approve, contracts ending, setup gaps,
//          and what goes live on connected sites by itself.
//  hourly  (every hour at :05) reminders for tasks due within about two
//          hours, grouped per strategist, each task once; plus "check it"
//          emails when a piece just went live on a connected WordPress site.
//  A manual task's date is LOCKED the first time it is scheduled
//  (deliverables.due_at, weekends move to Monday), so it can actually come
//  due; the console shows the same locked date. Marking a piece posted in the
//  console (delivered_at) takes it off every email.
//  Every email carries an open pixel and tracked links (email-track), logged
//  in notification_log / notification_events (view: notification_stats).
//
//  (The Friday week-in-review for Scott and Jon is notify-summary.)
//
//  Actions (POST): preview {mode?: weekly|hourly, to?} · weekly · hourly ·
//  test {to, as?, mode?}. weekly/hourly do nothing while notify_settings.
//  enabled is false. Callers: the service role (pg_cron) or a Super Admin.
// ============================================================================
import { createClient } from "npm:@supabase/supabase-js@2";

const VERSION = "2.4.0";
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

// ── dates (ported from the console: contractMonthWindow / gbpSchedule /
// contentSchedule) ────────────────────────────────────────────────────────
const DAY = 864e5;
type Client = Record<string, any>;
function contractLen(c: Client): number | null { return c.contract_is_evergreen ? null : (c.contract_length_months || 6); }
function monthWindow(c: Client, engS: Date, m: number) {
  const y = engS.getUTCFullYear(), mo = engS.getUTCMonth(), d = engS.getUTCDate();
  const at = (k: number) => { const last = new Date(Date.UTC(y, mo + k + 1, 0)).getUTCDate(); return Date.UTC(y, mo + k, Math.min(d, last), 15, 0, 0); };
  let end = at(m) - DAY;
  const len = contractLen(c);
  if (len && m >= len) { const e = new Date(end); end = Date.UTC(e.getUTCFullYear(), e.getUTCMonth() + 1, 0, 15, 0, 0); }
  return { start: at(m - 1), end };
}
function cycleOf(c: Client, now: number): number {
  if (!c.engagement_start_date) return 1;
  const s = new Date(c.engagement_start_date + "T00:00:00Z"), n = new Date(now);
  const raw = (n.getUTCFullYear() - s.getUTCFullYear()) * 12 + (n.getUTCMonth() - s.getUTCMonth()) + 1;
  const len = contractLen(c);
  return Math.max(1, len ? Math.min(len, raw) : raw);
}
type T = { id: string; title: string; keyword: string; kind: string; status: string; link: string };
function gbpSchedule(c: Client, topics: T[], monthOfT: Record<string, number>, now: number) {
  const out: Record<string, { when: number; month: number | null; catchup: boolean }> = {};
  const tomorrow = Math.ceil((now + DAY) / DAY) * DAY + 15 * 3600e3;
  const engS = c.engagement_start_date ? new Date(c.engagement_start_date + "T00:00:00Z") : new Date(now);
  const byM: Record<number, T[]> = {};
  topics.filter((t) => t.kind === "gbp_post").forEach((t) => { const m = monthOfT[t.id] || 0; (byM[m] = byM[m] || []).push(t); });
  const months = Object.keys(byM).map(Number).filter((m) => m > 0).sort((a, b) => a - b);
  const live = months.filter((m) => monthWindow(c, engS, m).end >= tomorrow);
  const plan: Record<number, { t: T; m: number; catchup: boolean }[]> = {};
  live.forEach((m) => { plan[m] = byM[m].map((t) => ({ t, m, catchup: false })); });
  const overdue: { t: T; m: number; catchup: boolean }[] = [];
  months.filter((m) => monthWindow(c, engS, m).end < tomorrow).forEach((m) => byM[m].forEach((t) => overdue.push({ t, m, catchup: true })));
  const tail = (byM[0] || []).map((t) => ({ t, m: 0, catchup: false }));
  if (live.length) plan[live[0]] = [...overdue, ...plan[live[0]]]; else tail.unshift(...overdue);
  let prev = 0;
  live.forEach((m) => {
    const list = plan[m], w = monthWindow(c, engS, m), n = list.length;
    const s0 = Math.max(w.start + DAY, tomorrow);
    const e0 = Math.max(w.end, s0 + 2 * DAY * n);
    const span = e0 - s0;
    list.forEach((x, i) => {
      let when = s0 + Math.floor(span * (i + 0.5) / n / DAY) * DAY;
      when = Math.max(when, tomorrow, prev ? prev + 2 * DAY : 0); prev = when;
      out[x.t.id] = { when, month: x.m || null, catchup: x.catchup };
    });
  });
  tail.forEach((x, i) => {
    const when = Math.max(tomorrow + Math.floor((i + 0.5) * 28 / Math.max(1, tail.length)) * DAY, prev ? prev + 2 * DAY : 0); prev = when;
    out[x.t.id] = { when, month: x.m || null, catchup: x.catchup };
  });
  return out;
}
function contentSchedule(c: Client, approved: T[], monthOfT: Record<string, number>, now: number) {
  const out: Record<string, number> = {};
  const engS = c.engagement_start_date ? new Date(c.engagement_start_date + "T00:00:00Z") : new Date(now);
  const byM: Record<number, T[]> = {};
  // landing pages: all live at once unless the client drips them (setup.tlp_mode)
  const drip = String(c.setup?.tlp_mode || "") === "drip";
  approved.filter((t) => t.kind !== "gbp_post" && (drip || t.kind !== "landing")).forEach((t) => { const m = monthOfT[t.id] || 0; (byM[m] = byM[m] || []).push(t); });
  Object.keys(byM).map(Number).sort((a, b) => a - b).forEach((m) => {
    const list = byM[m];
    let ws: number, we: number;
    if (m > 0) { const w = monthWindow(c, engS, m); ws = w.start + DAY; we = w.end; } else { ws = now + DAY; we = now + 28 * DAY; }
    const s0 = Math.max(ws, now + DAY), e0 = Math.max(we, s0 + 2 * DAY);
    const step = list.length > 1 ? Math.max(2 * DAY, Math.floor((e0 - s0) / (list.length - 1))) : 0;
    list.forEach((t, i) => { out[t.id] = Math.min(s0 + i * step, e0); });
  });
  if (!drip) approved.filter((t) => t.kind === "landing").forEach((t) => { out[t.id] = now; });   // landing pages go live on import
  return out;
}

// ── Fourge scheduled publishing ─────────────────────────────────────────
async function fourgeTicks(a: any) {
  const { data } = await a.from("clients").select("url, wp_api_key, intake").eq("status", "active").not("wp_api_key", "is", null);
  const sites = (data || []).filter((c: any) => String(c.intake?.site_platform || "").toLowerCase() === "fourge");
  const res = await Promise.allSettled(sites.map(async (c: any) => {
    const host = String(c.url || "").replace(/^https?:\/\//i, "").replace(/\/.*$/, "").toLowerCase();
    if (!host || !host.includes(".")) return { host, ok: false };
    const r = await fetch(`https://${host}/api/seo-platform/tick`, { method: "POST", redirect: "manual", signal: AbortSignal.timeout(15000),
      headers: { "Authorization": `Bearer ${c.wp_api_key}`, "X-SEO-PKG-TOKEN": String(c.wp_api_key), "Content-Type": "application/json" }, body: "{}" });
    const j = await r.json().catch(() => null);
    return { host, ok: r.ok && !!j?.ok, published: j?.count || 0 };
  }));
  return res.map((x) => x.status === "fulfilled" ? x.value : { ok: false });
}

// ── text helpers ────────────────────────────────────────────────────────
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
const siteUrl = (u: string) => { const s = String(u || "").trim(); return !s ? "" : /^https?:\/\//i.test(s) ? s : "https://" + s.replace(/^\/+/, ""); };
const KIND_LABEL: Record<string, string> = { blog: "blog post", pillar: "pillar page", landing: "landing page", service: "service page", faq: "FAQ page", gbp_post: "Business Profile post" };

type Item = { key: string; client_id: string; client: string; kind: string; title: string; due?: number; html: string; link: string; cta: string; sort: number; tactic?: string; note?: string };

// ── build every digest ──────────────────────────────────────────────────
async function buildDigests(now: number, mode: "weekly" | "hourly") {
  const includeSetup = mode === "weekly";
  const a = admin();
  const { data: st } = await a.from("notify_settings").select("*").eq("id", 1).maybeSingle();
  const settings = st || { enabled: false, fallback_email: "scott@44interactive.com", console_url: "https://seo.yourdigitalgroupresources.com/", from_address: "44i SEO Platform <noreply@mail.yourdigitalgroupresources.com>" };
  const base = String(settings.console_url || "").replace(/\/?$/, "/");
  const deep = (cid: string, go: string, topic?: string) => `${base}?client=${cid}&go=${go}${topic ? `&topic=${topic}` : ""}`;

  const { data: clients } = await a.from("clients").select("id,name,url,status,strategist_id,engagement_start_date,contract_length_months,contract_is_evergreen,contract_end_date,wp_connected,setup,ga4_connected,gsc_verification_token,local_incite_location_id,partner_group_id").eq("status", "active");
  const cl = (clients || []) as Client[];
  const ids = cl.map((c) => c.id);
  const [{ data: profs }, { data: groups }] = await Promise.all([
    a.from("profiles").select("id,name,email,role"),
    a.from("partner_groups").select("id,name"),
  ]);
  const prof = new Map((profs || []).map((p: any) => [p.id, p]));
  const grp = new Map((groups || []).map((g: any) => [g.id, g.name]));
  const chunk = <X,>(arr: X[], n = 150) => { const o: X[][] = []; for (let i = 0; i < arr.length; i += n) o.push(arr.slice(i, i + n)); return o; };
  const all = async (table: string, cols: string, col: string, vals: string[], key = "id") => {
    const out: any[] = [];
    // PostgREST caps every response at 1000 rows, so page through each chunk.
    // Without this, clients past the cap lost their deliverables, their topics
    // looked monthless, and every GBP post was spread from tomorrow.
    for (const part of chunk(vals)) {
      if (!part.length) continue;
      for (let from = 0; ; from += 1000) {
        const { data, error } = await a.from(table).select(cols).in(col, part).order(key).range(from, from + 999);
        if (error) throw new Error(table + ": " + error.message);
        out.push(...(data || []));
        if (!data || data.length < 1000) break;
      }
    }
    return out;
  };
  const [delivs, pkgs, health, live] = await Promise.all([
    all("deliverables", "id,client_id,topic_id,month_offset,state,delivered_at,due_at", "client_id", ids),
    all("packages", "id,client_id", "client_id", ids),
    all("gsc_pull_health", "client_id,last_status,error_code", "client_id", ids, "client_id"),
    all("wp_publish_events", "topic_id,client_id,url", "client_id", ids),
  ]);
  const pkgClient = new Map(pkgs.map((p: any) => [p.id, p.client_id]));
  const topicsRaw = await all("content_topics", "id,package_id,title,target_keyword,kind,status,link_target", "package_id", pkgs.map((p: any) => p.id));
  const liveSet = new Set(live.filter((e: any) => e.topic_id).map((e: any) => e.topic_id));
  const healthOf = new Map(health.map((h: any) => [h.client_id, h]));
  // Locked dates: a manual task keeps the first date it was scheduled for.
  const dueOf = new Map<string, number>();
  delivs.forEach((d: any) => { if (d.topic_id && d.due_at) dueOf.set(d.topic_id, Date.parse(d.due_at)); });
  const freeze: { topic_id: string; due_at: string }[] = [];
  const lock = (topicId: string, when: number) => {
    const have = dueOf.get(topicId); if (have) return have;
    const wd = new Date(when).toLocaleDateString("en-US", { weekday: "short", timeZone: "America/Chicago" });
    const t = when + (wd === "Sat" ? 2 : wd === "Sun" ? 1 : 0) * DAY;   // weekends move to Monday
    dueOf.set(topicId, t); freeze.push({ topic_id: topicId, due_at: new Date(t).toISOString() }); return t;
  };

  const items: Item[] = [];
  const draftsNeeded = new Set<string>();
  const perClient: { c: Client; topics: T[]; monthOfT: Record<string, number>; delivered: Set<string>; skipped: Set<string>; gs: any; cs: Record<string, number> }[] = [];
  for (const c of cl) {
    const topics: T[] = topicsRaw.filter((t: any) => pkgClient.get(t.package_id) === c.id && t.status !== "retired")
      .map((t: any) => ({ id: t.id, title: t.title || "", keyword: t.target_keyword || "", kind: t.kind || "blog", status: t.status || "queued", link: t.link_target || "" }));
    const cd = delivs.filter((d: any) => d.client_id === c.id);
    const monthOfT: Record<string, number> = {}; cd.forEach((d: any) => { if (d.topic_id) monthOfT[d.topic_id] = d.month_offset || 1; });
    const delivered = new Set<string>(cd.filter((d: any) => d.topic_id && (d.delivered_at || d.state === "delivered")).map((d: any) => d.topic_id));
    const skipped = new Set<string>(cd.filter((d: any) => d.topic_id && d.state === "skipped").map((d: any) => d.topic_id));
    const open = topics.filter((t) => !delivered.has(t.id) && !skipped.has(t.id));
    const gs = gbpSchedule(c, open, monthOfT, now);
    const cs = contentSchedule(c, open.filter((t) => t.status === "approved"), monthOfT, now);
    perClient.push({ c, topics: open, monthOfT, delivered, skipped, gs, cs });
    // lock every manual task's date (GBP posts; approved pieces on sites the
    // plugin can't reach) the first time it is scheduled
    open.forEach((t) => {
      if (t.kind === "gbp_post" && gs[t.id]) gs[t.id].when = lock(t.id, gs[t.id].when);
      if (t.kind !== "gbp_post" && t.status === "approved" && cs[t.id] !== undefined && !c.wp_connected) cs[t.id] = lock(t.id, cs[t.id]);
    });
    const horizonD = mode === "weekly" ? now + 7 * DAY : now + 2.25 * 3600e3;
    open.forEach((t) => {
      if (t.kind === "gbp_post" && gs[t.id] && gs[t.id].when <= horizonD) draftsNeeded.add(t.id);
      if (t.kind !== "gbp_post" && t.status === "approved" && cs[t.id] !== undefined && cs[t.id] <= horizonD && !c.wp_connected) draftsNeeded.add(t.id);
    });
  }
  for (let i = 0; i < freeze.length; i += 25) {
    await Promise.all(freeze.slice(i, i + 25).map((f) => a.from("deliverables").update({ due_at: f.due_at }).eq("topic_id", f.topic_id).is("due_at", null)));
  }
  const drafts = await all("content_drafts", "topic_id,body,revision,image_url,image_alt", "topic_id", [...draftsNeeded]);
  const draftOf = new Map<string, any>();
  drafts.forEach((d: any) => { const p = draftOf.get(d.topic_id); if (!p || (d.revision || 1) > (p.revision || 1)) draftOf.set(d.topic_id, d); });

  // weekly: everything due in the next 7 days plus anything overdue;
  // hourly: only tasks due within ~2 hours (the reminder)
  const inWindow = (when: number) => mode === "weekly" ? when <= now + 7 * DAY : (when > now && when <= now + 2.25 * 3600e3);
  for (const { c, topics, monthOfT, gs, cs } of perClient) {
    const cname = c.name || c.url;
    const url = siteUrl(c.url);
    const cyc = cycleOf(c, now);
    // Business Profile posts
    topics.filter((t) => t.kind === "gbp_post" && gs[t.id] && inWindow(gs[t.id].when)).forEach((t) => {
      const s = gs[t.id];
      const approved = t.status === "approved";
      items.push({ key: `gbp:${t.id}`, client_id: c.id, client: cname, kind: "gbp", title: t.title, due: s.when, sort: s.when,
        tactic: "Google post", note: [approved ? "" : "approve first", s.catchup ? "catch-up" : ""].filter(Boolean).join(" · "),
        link: deep(c.id, "plan", t.id), cta: approved ? "Open the post" : "Open & approve",
        html: "" });
    });
    // Website pieces to place by hand (site not reachable by the plugin)
    if (!c.wp_connected) {
      topics.filter((t) => t.kind !== "gbp_post" && t.status === "approved" && cs[t.id] !== undefined && inWindow(cs[t.id])).forEach((t) => {
        items.push({ key: `place:${t.id}`, client_id: c.id, client: cname, kind: "place", title: t.title, due: cs[t.id], sort: cs[t.id],
          tactic: (KIND_LABEL[t.kind] || "Page").replace(/^./, (x) => x.toUpperCase()), note: "post by hand",
          link: deep(c.id, "plan", t.id), cta: "Open the piece",
          html: "" });
      });
    } else if (mode === "weekly") {
      // Connected WordPress site: what goes live by itself this week (they'll
      // get a "check it" email when it does) ...
      const auto = topics.filter((t) => t.kind !== "gbp_post" && t.status === "approved" && !liveSet.has(t.id) && cs[t.id] !== undefined && cs[t.id] >= now - 2 * DAY && cs[t.id] <= now + 7 * DAY);
      if (auto.length) items.push({ key: `auto:${c.id}:${chicagoDay(now)}`, client_id: c.id, client: cname, kind: "auto", title: `${auto.length} piece${auto.length === 1 ? "" : "s"} ${auto.length === 1 ? "going live on the site by itself" : "going live on the site by themselves"}`, sort: now + 7.5 * DAY,
        link: deep(c.id, "plan"), cta: "Open the plan",
        html: "" });
      // ... and anything that should be live by now and isn't
      topics.filter((t) => t.kind !== "gbp_post" && t.status === "approved" && !liveSet.has(t.id) && cs[t.id] !== undefined && cs[t.id] < now - 2 * DAY).forEach((t) => {
        items.push({ key: `notlive:${t.id}`, client_id: c.id, client: cname, kind: "not_live", title: t.title, due: cs[t.id], sort: cs[t.id],
          link: deep(c.id, "plan", t.id), cta: "Open the piece",
          html: "" });
      });
    }
    // Drafts waiting for approval, due this contract month or earlier
    const waiting = mode !== "weekly" ? [] : topics.filter((t) => t.status !== "approved" && t.status !== "queued" && t.status !== "drafting" && (monthOfT[t.id] || 0) > 0 && (monthOfT[t.id] || 0) <= cyc && !(t.kind === "gbp_post" && gs[t.id] && gs[t.id].when <= now + 7 * DAY));
    if (waiting.length) {
      const list = waiting.slice(0, 12);
      items.push({ key: `approve:${c.id}:${waiting.length}`, client_id: c.id, client: cname, kind: "approve", title: `${waiting.length} draft${waiting.length === 1 ? "" : "s"} to review and approve`, sort: now + 8 * DAY,
        link: deep(c.id, "plan"), cta: "Review drafts",
        html: "" });
    }
    // Contract ending
    if (mode === "weekly" && c.contract_end_date) {
      const end = Date.parse(c.contract_end_date + "T15:00:00Z"); const days = Math.round((end - now) / DAY);
      if (days <= 21) items.push({ key: `contract:${c.id}:${c.contract_end_date}`, client_id: c.id, client: cname, kind: "contract",
        title: days < 0 ? `Contract ended ${fmtDay(end)}` : `Contract ends ${fmtDay(end)}`, sort: now - DAY,
        link: deep(c.id, "setup"), cta: "Open the client",
        html: "" });
    }
    // Setup blockers (Mondays, or on request)
    if (includeSetup) {
      const h: any = healthOf.get(c.id);
      if (!h || h.last_status !== "success") {
        const notAdded = h && /not_added|403/.test(String(h.error_code || ""));
        const tag = c.gsc_verification_token ? `<meta name="google-site-verification" content="${c.gsc_verification_token}" />` : "";
        items.push({ key: `setup:gsc:${c.id}`, client_id: c.id, client: cname, kind: "setup", title: "Search Console isn't connected", sort: now + 9 * DAY,
          link: deep(c.id, "setup"), cta: "Open setup",
          html: "" });
      }
      if (!c.local_incite_location_id) items.push({ key: `setup:rep:${c.id}`, client_id: c.id, client: cname, kind: "setup", title: "Reputation location not linked", sort: now + 9 * DAY,
        link: deep(c.id, "reputation"), cta: "Link the location",
        html: "" });
      if (!c.wp_connected) items.push({ key: `setup:wp:${c.id}`, client_id: c.id, client: cname, kind: "setup", title: "Website isn't connected", sort: now + 9 * DAY,
        link: deep(c.id, "setup"), cta: "Open setup",
        html: "" });
      if (!c.ga4_connected) items.push({ key: `setup:ga4:${c.id}`, client_id: c.id, client: cname, kind: "setup", title: "Google Analytics access missing", sort: now + 9 * DAY,
        link: deep(c.id, "setup"), cta: "Open setup",
        html: "" });
    }
  }

  // Hourly: "check it" for pieces that just went live on a connected site.
  if (mode === "hourly") {
    const since = new Date(now - 3 * 3600e3).toISOString();
    const { data: fresh } = await a.from("wp_publish_events").select("id,client_id,topic_id,title,url,published_at").in("client_id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]).gte("published_at", since);
    const byId = new Map(cl.map((c) => [c.id, c]));
    (fresh || []).forEach((e: any) => {
      const c = byId.get(e.client_id); if (!c || !e.url) return;
      const cname = c.name || c.url;
      items.push({ key: `golive:${e.id}`, client_id: c.id, client: cname, kind: "golive", title: e.title || "New page", due: Date.parse(e.published_at), sort: Date.parse(e.published_at),
        link: e.url, cta: "Open the live page",
        html: "" });
    });
  }

  // Route to strategists; clients with none go to the fallback address.
  const byTo = new Map<string, { to: string; name: string; strategist_id: string | null; items: Item[]; unassigned: string[] }>();
  const clientOwner = new Map(cl.map((c) => [c.id, c.strategist_id && prof.get(c.strategist_id)?.email ? c.strategist_id : null]));
  for (const it of items) {
    const sid = clientOwner.get(it.client_id) || null;
    const p: any = sid ? prof.get(sid) : null;
    const to = (p?.email || settings.fallback_email).toLowerCase();
    if (!byTo.has(to)) byTo.set(to, { to, name: p?.name || (p ? to.split("@")[0] : "there"), strategist_id: sid, items: [], unassigned: [] });
    byTo.get(to)!.items.push(it);
  }
  const unassigned = cl.filter((c) => !clientOwner.get(c.id)).map((c) => c.name || c.url);
  if (unassigned.length && includeSetup) {
    const fb = settings.fallback_email.toLowerCase();
    if (!byTo.has(fb)) byTo.set(fb, { to: fb, name: "there", strategist_id: null, items: [], unassigned: [] });
    byTo.get(fb)!.unassigned = unassigned;
  }
  const digests = [...byTo.values()].map((d) => ({ ...d, subject: subjectFor(d.items, now, mode), html: renderEmail(d, now, base, mode) }));
  return { settings, digests };
}

function subjectFor(items: Item[], now: number, mode: "weekly" | "hourly") {
  const n = items.length;
  if (mode === "weekly") {
    const over = items.filter((i) => i.due && i.due < now && (i.kind === "gbp" || i.kind === "place")).length;
    return `Your SEO week: ${n} item${n === 1 ? "" : "s"}${over ? ` (${over} overdue)` : ""}`;
  }
  const due = items.filter((i) => i.kind === "gbp" || i.kind === "place");
  const live = items.filter((i) => i.kind === "golive");
  const parts: string[] = [];
  if (due.length) {
    const at = new Date(Math.min(...due.map((i) => i.due || now))).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" });
    parts.push(due.length === 1 ? `Due at ${at}: ${due[0].title} (${due[0].client})` : `Due at ${at}: ${due.length} tasks`);
  }
  if (live.length) parts.push(live.length === 1 ? `Now live, check it: ${live[0].title}` : `${live.length} pieces just went live, check them`);
  return parts.join(" · ");
}

const LOGO_URL = "https://seo.yourdigitalgroupresources.com/assets/email-logo.png";   // served with the console
const CHIP: Record<string, [string, string]> = {   // kind → [background, text]
  gbp: ["#E3EEF9", "#2F6EA8"], place: ["#E4F3E2", "#3F7F38"], golive: ["#E9EEF4", "#2C4863"], not_live: ["#FDECEC", "#B91C1C"],
  approve: ["#FDF3E1", "#9A5B00"], contract: ["#FDECEC", "#B91C1C"], setup: ["#EEF0F3", "#4B5563"], auto: ["#EEF5FB", "#51708D"],
};
const TACTIC: Record<string, string> = { golive: "Check live page", not_live: "Not live yet", approve: "Approve", contract: "Contract", setup: "Setup", auto: "Goes live itself" };
const FONT = "Manrope,Segoe UI,Helvetica,Arial,sans-serif";
const fmtTime = (ms: number) => new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" });
const fmtShort = (ms: number) => new Date(ms).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "America/Chicago" });

function emailShell(inner: string, base: string, header: { title: string; sub: string; tiles?: [string, number, boolean?][] }) {
  const tiles = header.tiles?.length ? `<tr><td style="padding:0 24px 20px;background:#2C4863"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${header.tiles.map(([label, n, warn], i) =>
    `<td width="${Math.floor(100 / header.tiles!.length)}%" style="padding:0 ${i < header.tiles!.length - 1 ? 8 : 0}px 0 0"><div style="background:${warn && n ? "#5B2C3A" : "#38587A"};border-radius:12px;padding:12px 14px"><div style="font:800 24px/1.1 ${FONT};color:#FFFFFF">${n}</div><div style="font:600 12px/1.3 ${FONT};color:#C3D4E5;margin-top:2px">${esc(label)}</div></div></td>`).join("")}</tr></table></td></tr>` : "";
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"></head><body style="margin:0;padding:0;background:#EEF1F4">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#EEF1F4"><tr><td align="center" style="padding:24px 10px">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#FFFFFF;border-radius:18px;overflow:hidden;border-collapse:separate">
    <tr><td style="background:#2C4863;padding:22px 24px 18px">
      <img src="${LOGO_URL}" width="112" height="42" alt="44i Digital" style="display:block;border:0;width:112px;height:42px">
      <div style="font:700 24px/1.2 ${FONT};color:#FFFFFF;margin-top:16px">${header.title}</div>
      <div style="font:500 14px/1.4 ${FONT};color:#C3D4E5;margin-top:4px">${header.sub}</div>
    </td></tr>
    ${tiles}
    <tr><td style="padding:6px 0 8px">${inner}</td></tr>
    <tr><td style="padding:14px 24px 20px;border-top:1px solid #EEF0F3;font:500 12px/1.5 ${FONT};color:#8499AB">Done one? Click <b>Mark as posted</b> (or Approve) in the platform and it comes off your list. · <a href="${esc(base)}" style="color:#629AD0;text-decoration:none">Open the platform</a> · Questions: reply to Scott</td></tr>
  </table></td></tr></table>{{PIXEL}}</body></html>`;
}
function sectionHead(label: string, color = "#2C4863") {
  return `<tr><td colspan="2" style="padding:18px 24px 6px;font:800 13px/1.2 ${FONT};color:${color};letter-spacing:.02em">${esc(label)}</td></tr>`;
}
function row(i: Item, meta: string) {
  const [bg, fg] = CHIP[i.kind] || CHIP.setup;
  return `<tr>
    <td style="padding:9px 8px 9px 24px;border-top:1px solid #F0F2F5;vertical-align:middle">
      <span style="display:inline-block;background:${bg};color:${fg};font:700 11px/1 ${FONT};padding:4px 8px;border-radius:999px;white-space:nowrap">${esc(i.tactic || TACTIC[i.kind] || i.kind)}</span>
      <div style="font:600 14px/1.35 ${FONT};color:#2C4863;margin-top:5px">${esc(i.title)}</div>
      <div style="font:500 12px/1.4 ${FONT};color:#8499AB;margin-top:1px">${meta}</div>
    </td>
    <td align="right" style="padding:9px 24px 9px 8px;border-top:1px solid #F0F2F5;vertical-align:middle;white-space:nowrap">
      <a href="${esc(i.link)}" style="display:inline-block;background:#629AD0;color:#FFFFFF;font:700 12px/1 ${FONT};text-decoration:none;padding:9px 14px;border-radius:999px">Open</a>
    </td></tr>`;
}
const metaOf = (i: Item, withDay: boolean) => [esc(i.client), i.due ? (withDay ? `${fmtShort(i.due)}, ${fmtTime(i.due)}` : fmtTime(i.due)) : "", i.note ? `<span style="color:#B45309">${esc(i.note)}</span>` : ""].filter(Boolean).join(" · ");

function renderEmail(d: { name: string; items: Item[]; unassigned: string[] }, now: number, base: string, mode: "weekly" | "hourly") {
  const first = esc(d.name.split(" ")[0]);
  const T = (k: string[]) => d.items.filter((i) => k.includes(i.kind));
  const timed = T(["gbp", "place"]).sort((a, b) => (a.due || 0) - (b.due || 0));
  const table = (rows: string) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>`;
  if (mode === "hourly") {
    const due = timed, live = T(["golive"]);
    const rows = (due.length ? sectionHead(`Due at ${fmtTime(Math.min(...due.map((i) => i.due || now)))}`) + due.map((i) => row(i, metaOf(i, false))).join("") : "")
      + (live.length ? sectionHead("Just went live: give it a quick look") + live.map((i) => row(i, `${esc(i.client)} · open it and check the title, photo, links and phone number`)).join("") : "");
    return emailShell(table(rows), base, { title: due.length ? `Coming up in about 2 hours` : `Quick check, ${first}`, sub: due.length ? `${due.length} task${due.length === 1 ? "" : "s"} for ${first}. Open each one for the text and steps.` : `${live.length} piece${live.length === 1 ? "" : "s"} just published on ${live.length === 1 ? "its own" : "their own"}.` });
  }
  // weekly: week at a glance
  const over = timed.filter((i) => (i.due || 0) < now);
  const upcoming = timed.filter((i) => (i.due || 0) >= now);
  const byDay = new Map<string, Item[]>();
  upcoming.forEach((i) => { const k = chicagoDay(i.due!); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k)!.push(i); });
  const approve = T(["approve"]), contract = T(["contract"]), setup = T(["setup"]), auto = T(["auto"]), notLive = T(["not_live"]);
  // setup: one line per client listing what's missing
  const setupByClient = new Map<string, Item[]>(); setup.forEach((i) => { if (!setupByClient.has(i.client)) setupByClient.set(i.client, []); setupByClient.get(i.client)!.push(i); });
  let rows = "";
  if (d.unassigned.length) rows += `<tr><td colspan="2" style="padding:14px 24px 0"><div style="background:#FFF7ED;border-radius:12px;padding:10px 14px;font:500 13px/1.45 ${FONT};color:#7C2D12"><b>${d.unassigned.length} client${d.unassigned.length === 1 ? "" : "s"} without a strategist</b> come to you: ${d.unassigned.map(esc).join(", ")}</div></td></tr>`;
  if (over.length) rows += sectionHead(`Overdue (${over.length})`, "#B91C1C") + over.map((i) => row(i, metaOf(i, true))).join("");
  [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0])).forEach(([day, its]) => {
    rows += sectionHead(`${new Date(day + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" })} · ${its.length}`) + its.map((i) => row(i, metaOf(i, false))).join("");
  });
  if (notLive.length) rows += sectionHead("Should be live, isn't", "#B91C1C") + notLive.map((i) => row(i, metaOf(i, true))).join("");
  if (approve.length) rows += sectionHead("Drafts to approve") + approve.map((i) => row({ ...i, title: i.client }, i.title.replace(/ to review and approve$/, ""))).join("");
  if (contract.length) rows += sectionHead("Contracts ending") + contract.map((i) => row(i, esc(i.client))).join("");
  if (setupByClient.size) rows += sectionHead("Setup to finish") + [...setupByClient.entries()].map(([client, its]) => row({ ...its[0], title: client }, its.map((x) => esc(x.title.replace(/ isn't connected| not linked| missing/g, ""))).join(" · "))).join("");
  if (auto.length) rows += sectionHead("Going live by itself (nothing to do)", "#51708D") + auto.map((i) => row({ ...i, title: i.client }, esc(i.title))).join("");
  if (!rows) rows = `<tr><td style="padding:24px;font:500 14px ${FONT};color:#51708D">Nothing needs you this week.</td></tr>`;
  const monday = new Date(now);
  const tasks = timed.length;
  return emailShell(table(rows), base, {
    title: `Your week at a glance`,
    sub: `Week of ${esc(fmtShort(monday.getTime()).replace(/^\w+, /, ""))} · ${first}, you have ${tasks} task${tasks === 1 ? "" : "s"} with a due date this week.`,
    tiles: [["due this week", upcoming.length], ["overdue", over.length, true], ["drafts to approve", approve.reduce((n, i) => n + (parseInt(i.title, 10) || 0), 0)], ["setup items", setup.length]],
  });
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
    const a = admin();
    const mode: "weekly" | "hourly" = action === "hourly" || body.mode === "hourly" ? "hourly" : "weekly";
    // Fourge sites publish their scheduled pieces when their tick is called;
    // this hourly run is that clock (independent of whether emails are on).
    const ticks = action === "hourly" ? await fourgeTicks(a) : null;
    const { settings, digests } = await buildDigests(now, mode);
    if (action === "preview") {
      const one = body.to ? digests.find((d) => d.to === String(body.to).toLowerCase()) : digests[0];
      return json({ ok: true, version: VERSION, mode, enabled: settings.enabled,
        digests: digests.map((d) => ({ to: d.to, name: d.name, subject: d.subject, items: d.items.length,
          by_kind: d.items.reduce((m: Record<string, number>, i) => { m[i.kind] = (m[i.kind] || 0) + 1; return m; }, {}), unassigned: d.unassigned.length })),
        html: one ? one.html.replace("{{PIXEL}}", "") : null, html_for: one ? one.to : null });
    }
    if (action === "test") {
      const to = String(body.to || "").trim(); if (!/@/.test(to)) return json({ error: "to (an email address) is required" }, 400);
      const d = body.as ? digests.find((x) => x.to === String(body.as).toLowerCase()) : digests.slice().sort((x, y) => y.items.length - x.items.length)[0];
      if (!d) return json({ error: `no ${mode} email for that strategist right now` }, 404);
      const r = await sendTracked(settings.from_address, to, `[TEST for ${d.to}] ${d.subject}`, d.html, { strategist_id: d.strategist_id, kind: "test", keys: d.items.map((i) => i.key) });
      return json({ ok: r.ok, error: r.error, sent_to: to, digest_of: d.to, mode, items: d.items.length });
    }
    if (action === "weekly" || action === "hourly") {
      if (!settings.enabled && !body.force) return json({ ok: true, skipped: "disabled — turn on notify_settings.enabled", would_send: digests.filter((d) => d.items.length).length, fourge_ticks: ticks });
      const kind = action === "weekly" ? "weekly_digest" : "reminder";
      const results: any[] = [];
      // hourly: each task is reminded once (keys already sent are dropped)
      let sentKeys = new Set<string>();
      if (action === "hourly") {
        const keys = digests.flatMap((d) => d.items.map((i) => i.key));
        if (keys.length) {
          const { data: prev } = await a.from("notification_log").select("item_keys").eq("kind", "reminder").eq("ok", true).overlaps("item_keys", keys);
          sentKeys = new Set((prev || []).flatMap((p: any) => p.item_keys || []));
        }
      } else {
        const { data: sent } = await a.from("notification_log").select("recipient").eq("kind", "weekly_digest").eq("ok", true).gte("sent_at", new Date(now - 20 * 3600e3).toISOString());
        (sent || []).forEach((s: any) => sentKeys.add("to:" + s.recipient));
      }
      for (const d0 of digests) {
        const d = action === "hourly" ? { ...d0, items: d0.items.filter((i) => !sentKeys.has(i.key)) } : d0;
        if (!d.items.length && !d.unassigned.length) continue;
        if (action === "weekly" && sentKeys.has("to:" + d.to)) { results.push({ to: d.to, skipped: "already sent today" }); continue; }
        const subject = action === "hourly" ? subjectFor(d.items, now, "hourly") : d.subject;
        const html = action === "hourly" ? renderEmail(d, now, String(settings.console_url || "").replace(/\/?$/, "/"), "hourly") : d.html;
        const r = await sendTracked(settings.from_address, d.to, subject, html, { strategist_id: d.strategist_id, kind, keys: d.items.map((i) => i.key) });
        results.push({ to: d.to, items: d.items.length, ok: r.ok, error: r.error });
      }
      return json({ ok: true, version: VERSION, action, sent: results, fourge_ticks: ticks });
    }
    return json({ error: "unknown action" }, 400);
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
