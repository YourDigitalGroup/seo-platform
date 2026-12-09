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
//  friday  (Fridays 3:30pm Central) one summary to notify_settings.summary_to
//          (Scott, Jon): per strategist what got done this week, what slipped,
//          and email opens/clicks.
//
//  Actions (POST): preview {mode?: weekly|hourly|friday, to?} · weekly ·
//  hourly · friday · test {to, as?, mode?}. weekly/hourly do nothing while notify_settings.
//  enabled is false. Callers: the service role (pg_cron) or a Super Admin.
// ============================================================================
import { createClient } from "npm:@supabase/supabase-js@2";

const VERSION = "2.2.0";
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
  approved.filter((t) => t.kind !== "gbp_post" && t.kind !== "landing").forEach((t) => { const m = monthOfT[t.id] || 0; (byM[m] = byM[m] || []).push(t); });
  Object.keys(byM).map(Number).sort((a, b) => a - b).forEach((m) => {
    const list = byM[m];
    let ws: number, we: number;
    if (m > 0) { const w = monthWindow(c, engS, m); ws = w.start + DAY; we = w.end; } else { ws = now + DAY; we = now + 28 * DAY; }
    const s0 = Math.max(ws, now + DAY), e0 = Math.max(we, s0 + 2 * DAY);
    const step = list.length > 1 ? Math.max(2 * DAY, Math.floor((e0 - s0) / (list.length - 1))) : 0;
    list.forEach((t, i) => { out[t.id] = Math.min(s0 + i * step, e0); });
  });
  approved.filter((t) => t.kind === "landing").forEach((t) => { out[t.id] = now; });   // landing pages go live on import
  return out;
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

  const { data: clients } = await a.from("clients").select("id,name,url,status,strategist_id,engagement_start_date,contract_length_months,contract_is_evergreen,contract_end_date,wp_connected,ga4_connected,gsc_verification_token,local_incite_location_id,partner_group_id").eq("status", "active");
  const cl = (clients || []) as Client[];
  const ids = cl.map((c) => c.id);
  const [{ data: profs }, { data: groups }] = await Promise.all([
    a.from("profiles").select("id,name,email,role"),
    a.from("partner_groups").select("id,name"),
  ]);
  const prof = new Map((profs || []).map((p: any) => [p.id, p]));
  const grp = new Map((groups || []).map((g: any) => [g.id, g.name]));
  const chunk = <X,>(arr: X[], n = 150) => { const o: X[][] = []; for (let i = 0; i < arr.length; i += n) o.push(arr.slice(i, i + n)); return o; };
  const all = async (table: string, cols: string, col: string, vals: string[]) => {
    const out: any[] = [];
    for (const part of chunk(vals)) { if (!part.length) continue; const { data } = await a.from(table).select(cols).in(col, part); out.push(...(data || [])); }
    return out;
  };
  const [delivs, pkgs, health, live] = await Promise.all([
    all("deliverables", "id,client_id,topic_id,month_offset,state,delivered_at,due_at", "client_id", ids),
    all("packages", "id,client_id", "client_id", ids),
    all("gsc_pull_health", "client_id,last_status,error_code", "client_id", ids),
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
      const s = gs[t.id], d = draftOf.get(t.id); const text = d ? mdToPlain(splitHeader(d.body).body) : "";
      const approved = t.status === "approved";
      const steps = [
        approved ? null : `<b>Approve the post first</b> — open it with the button below, read it, and click Approve.`,
        `Open <b>${esc(cname)}</b>'s Google Business Profile (sign in to Google as the profile manager, search the business name, or go to business.google.com).`,
        `Click <b>Add update</b>.`,
        `Paste the text below.${d?.image_url ? ` Add the photo (link below).` : ` Add a photo of the business or its work.`}`,
        t.link ? `Add a button: <b>Learn more</b> → ${esc(t.link)}` : null,
        `Click <b>Post</b>, then click <b>Mark as posted</b> in the platform so it comes off your list.`,
      ].filter(Boolean);
      items.push({ key: `gbp:${t.id}`, client_id: c.id, client: cname, kind: "gbp", title: t.title, due: s.when, sort: s.when,
        tactic: "Google post", note: [approved ? "" : "approve first", s.catchup ? "catch-up" : ""].filter(Boolean).join(" · "),
        link: deep(c.id, "plan", t.id), cta: approved ? "Open the post" : "Open & approve",
        html: `<p style="margin:0 0 6px"><b>${s.when < now ? `Overdue — was due ${fmtDay(s.when)}` : `Post on ${fmtDay(s.when)}`}</b>${s.catchup ? ` <span style="color:#B45309">(catch-up from an earlier month)</span>` : ""}${approved ? "" : ` · <span style="color:#B91C1C">not approved yet</span>`}</p>
          <ol style="margin:6px 0 8px 18px;padding:0">${steps.map((x) => `<li style="margin:2px 0">${x}</li>`).join("")}</ol>
          ${text ? `<div style="background:#F6F7F9;border:1px solid #E3E6EA;border-radius:6px;padding:10px 12px;white-space:pre-wrap;font-size:13px;color:#1F2933">${esc(text.slice(0, 1500))}</div>` : `<p style="color:#B91C1C;margin:6px 0">No text written yet — open it and click Redraft.</p>`}
          ${d?.image_url ? `<p style="margin:6px 0 0;font-size:13px">Photo: <a href="${esc(d.image_url)}">${esc(d.image_alt || "download the photo")}</a></p>` : ""}` });
    });
    // Website pieces to place by hand (site not reachable by the plugin)
    if (!c.wp_connected) {
      topics.filter((t) => t.kind !== "gbp_post" && t.status === "approved" && cs[t.id] !== undefined && inWindow(cs[t.id])).forEach((t) => {
        const d = draftOf.get(t.id); const hdr = d ? splitHeader(d.body) : { meta: {} as Record<string, string>, body: "" };
        const slug = (hdr.meta["SLUG"] || "").replace(/^\/+|\/+$/g, "");
        const isPost = t.kind === "blog";
        const steps = [
          `Sign in to <b>${esc(cname)}</b>'s website editor${url ? ` (${esc(url)})` : ""}.`,
          isPost ? `Add a new <b>blog post</b>.` : `Add a new <b>page</b>${t.kind === "pillar" ? " (link it from the main menu or the services page)" : ""}.`,
          `Copy the title and the full text from the platform (button below) and paste them in. Keep the headings as headings.`,
          slug ? `Set the page address (URL slug) to <b>/${esc(slug)}</b>${url ? ` → ${esc(url.replace(/\/$/, ""))}/${esc(slug)}` : ""}.` : null,
          hdr.meta["TITLE TAG"] ? `SEO title: <b>${esc(hdr.meta["TITLE TAG"])}</b>` : null,
          hdr.meta["META DESCRIPTION"] ? `Meta description: <b>${esc(hdr.meta["META DESCRIPTION"])}</b>` : null,
          d?.image_url ? `Featured image: <a href="${esc(d.image_url)}">download it here</a>${d.image_alt ? ` (alt text: ${esc(d.image_alt)})` : ""}.` : null,
          t.link ? `Make sure the piece links to ${esc(t.link)}.` : null,
          `Publish it on <b>${fmtDay(cs[t.id])}</b>, then click <b>Mark as posted</b> in the platform.`,
        ].filter(Boolean);
        items.push({ key: `place:${t.id}`, client_id: c.id, client: cname, kind: "place", title: t.title, due: cs[t.id], sort: cs[t.id],
          tactic: (KIND_LABEL[t.kind] || "Page").replace(/^./, (x) => x.toUpperCase()), note: "post by hand",
          link: deep(c.id, "plan", t.id), cta: "Open the piece",
          html: `<p style="margin:0 0 6px"><b>${cs[t.id] < now ? `Overdue — was due ${fmtDay(cs[t.id])}` : `Publish on ${fmtDay(cs[t.id])}`}</b> · ${esc(KIND_LABEL[t.kind] || t.kind)} · placed by hand (the site isn't connected to the platform)</p>
            <ol style="margin:6px 0 0 18px;padding:0">${steps.map((x) => `<li style="margin:2px 0">${x}</li>`).join("")}</ol>` });
      });
    } else if (mode === "weekly") {
      // Connected WordPress site: what goes live by itself this week (they'll
      // get a "check it" email when it does) ...
      const auto = topics.filter((t) => t.kind !== "gbp_post" && t.status === "approved" && !liveSet.has(t.id) && cs[t.id] !== undefined && cs[t.id] >= now - 2 * DAY && cs[t.id] <= now + 7 * DAY);
      if (auto.length) items.push({ key: `auto:${c.id}:${chicagoDay(now)}`, client_id: c.id, client: cname, kind: "auto", title: `${auto.length} piece${auto.length === 1 ? "" : "s"} going live on the site by itself`, sort: now + 7.5 * DAY,
        link: deep(c.id, "plan"), cta: "Open the plan",
        html: `<p style="margin:0 0 6px">Nothing to do now. Each one publishes on its date through the plugin, and you'll get an email with the live link to check it looks right.</p>
          <ul style="margin:0 0 0 18px;padding:0">${auto.map((t) => `<li style="margin:2px 0">${esc(t.title)} <span style="color:#6B7280">· ${fmtDay(cs[t.id])}</span></li>`).join("")}</ul>` });
      // ... and anything that should be live by now and isn't
      topics.filter((t) => t.kind !== "gbp_post" && t.status === "approved" && !liveSet.has(t.id) && cs[t.id] !== undefined && cs[t.id] < now - 2 * DAY).forEach((t) => {
        items.push({ key: `notlive:${t.id}`, client_id: c.id, client: cname, kind: "not_live", title: t.title, due: cs[t.id], sort: cs[t.id],
          link: deep(c.id, "plan", t.id), cta: "Open the piece",
          html: `<p style="margin:0">Approved and due ${fmtDay(cs[t.id])}, but it isn't live on the site yet. Open the client, download the latest deploy file and import it in WordPress (Settings → SEO Platform → Import package). If it still doesn't appear, reply to Scott.</p>` });
      });
    }
    // Drafts waiting for approval, due this contract month or earlier
    const waiting = mode !== "weekly" ? [] : topics.filter((t) => t.status !== "approved" && t.status !== "queued" && t.status !== "drafting" && (monthOfT[t.id] || 0) > 0 && (monthOfT[t.id] || 0) <= cyc && !(t.kind === "gbp_post" && gs[t.id] && gs[t.id].when <= now + 7 * DAY));
    if (waiting.length) {
      const list = waiting.slice(0, 12);
      items.push({ key: `approve:${c.id}:${waiting.length}`, client_id: c.id, client: cname, kind: "approve", title: `${waiting.length} draft${waiting.length === 1 ? "" : "s"} to review and approve`, sort: now + 8 * DAY,
        link: deep(c.id, "plan"), cta: "Review drafts",
        html: `<p style="margin:0 0 6px">These are due this contract month (month ${cyc}) or earlier. Read each one, fix anything that's off (you can change the keyword and click Redraft), then Approve.</p>
          <ul style="margin:0 0 0 18px;padding:0">${list.map((t) => `<li style="margin:2px 0"><a href="${esc(deep(c.id, "plan", t.id))}">${esc(t.title)}</a> <span style="color:#6B7280">· ${esc(KIND_LABEL[t.kind] || t.kind)} · month ${monthOfT[t.id]}</span></li>`).join("")}</ul>
          ${waiting.length > list.length ? `<p style="margin:6px 0 0;color:#6B7280">…and ${waiting.length - list.length} more.</p>` : ""}` });
    }
    // Contract ending
    if (mode === "weekly" && c.contract_end_date) {
      const end = Date.parse(c.contract_end_date + "T15:00:00Z"); const days = Math.round((end - now) / DAY);
      if (days <= 21) items.push({ key: `contract:${c.id}:${c.contract_end_date}`, client_id: c.id, client: cname, kind: "contract",
        title: days < 0 ? `Contract ended ${fmtDay(end)}` : `Contract ends ${fmtDay(end)}`, sort: now - DAY,
        link: deep(c.id, "setup"), cta: "Open the client",
        html: `<p style="margin:0">${days < 0 ? `The contract ended ${-days} day${days === -1 ? "" : "s"} ago and the client is still active.` : `${days} day${days === 1 ? "" : "s"} left.`} Ask ${esc(grp.get(c.partner_group_id) || "the partner")} whether it renews. If it does, open the client, click <b>Edit</b> and set the new contract length (the plan extends to the new end date). If not, tell Scott so the client can be paused.</p>` });
    }
    // Setup blockers (Mondays, or on request)
    if (includeSetup) {
      const h: any = healthOf.get(c.id);
      if (!h || h.last_status !== "success") {
        const notAdded = h && /not_added|403/.test(String(h.error_code || ""));
        const tag = c.gsc_verification_token ? `<meta name="google-site-verification" content="${c.gsc_verification_token}" />` : "";
        items.push({ key: `setup:gsc:${c.id}`, client_id: c.id, client: cname, kind: "setup", title: "Search Console isn't connected", sort: now + 9 * DAY,
          link: deep(c.id, "setup"), cta: "Open setup",
          html: `<p style="margin:0 0 6px">${notAdded ? "Google says our account hasn't been given access to this site's Search Console." : "No Search Console data is coming in, so the monthly report's search numbers are blank."} Do ONE of these:</p>
            <ol style="margin:0 0 0 18px;padding:0">
              <li style="margin:2px 0">Ask the client (or partner) to add <b>yourdigitalgroup@gmail.com</b> as an <b>Owner</b> in Search Console → Settings → Users and permissions.</li>
              ${c.wp_connected ? `<li style="margin:2px 0">The site is connected, so the plugin adds Google's verification tag itself — open setup and click <b>Verify</b>.</li>`
                : tag ? `<li style="margin:2px 0">Or add this line inside the site's &lt;head&gt; (Squarespace: Settings → Advanced → Code Injection → Header; Fourge: Analytics → Custom code → Functional header), then open setup and click <b>Verify</b>:<br><code style="font-size:12px;background:#F6F7F9;padding:2px 4px;border-radius:4px">${esc(tag)}</code></li>` : ""}
            </ol>` });
      }
      if (!c.local_incite_location_id) items.push({ key: `setup:rep:${c.id}`, client_id: c.id, client: cname, kind: "setup", title: "Reputation location not linked", sort: now + 9 * DAY,
        link: deep(c.id, "reputation"), cta: "Link the location",
        html: `<p style="margin:0">The report's reviews page falls back to Google only. Open the client → <b>Reputation</b>, pick the matching Local Incite location (same name and street address) and save.</p>` });
      if (!c.wp_connected) items.push({ key: `setup:wp:${c.id}`, client_id: c.id, client: cname, kind: "setup", title: "Website isn't connected", sort: now + 9 * DAY,
        link: deep(c.id, "setup"), cta: "Open setup",
        html: `<p style="margin:0">Content and fixes can't reach this site automatically. If it's a <b>WordPress</b> site, install the SEO Platform plugin (<a href="https://github.com/YourDigitalGroup/seo-platform/raw/main/wp-plugin/dist/seo-platform-connector-1.17.1.zip">download</a> → WordPress → Plugins → Add New → Upload) and it connects itself within a few minutes. If it's <b>not</b> WordPress (Squarespace, Fourge, Wix…), that's fine: every piece will show up in this email with what to paste and where.</p>` });
      if (!c.ga4_connected) items.push({ key: `setup:ga4:${c.id}`, client_id: c.id, client: cname, kind: "setup", title: "Google Analytics access missing", sort: now + 9 * DAY,
        link: deep(c.id, "setup"), cta: "Open setup",
        html: `<p style="margin:0">Ask the client to add <b>yourdigitalgroup@gmail.com</b> as a <b>Viewer</b> in Google Analytics (Admin → Property access management), then tick it off in setup.</p>` });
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
        html: `<p style="margin:0 0 6px">It just went live on the site by itself. Give it a two-minute check:</p>
          <ol style="margin:0 0 0 18px;padding:0">
            <li style="margin:2px 0">Open it: <a href="${esc(e.url)}">${esc(e.url)}</a></li>
            <li style="margin:2px 0">The title, headings and photo look right, and nothing is cut off or doubled.</li>
            <li style="margin:2px 0">Links work, and the phone number and business name are correct.</li>
            <li style="margin:2px 0">Something off? Fix it in WordPress, or open the piece in the platform${e.topic_id ? ` (<a href="${esc(deep(c.id, "plan", e.topic_id))}">here</a>)` : ""} and tell Scott.</li>
          </ol>` });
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

const LOGO_URL = `${SB_URL}/functions/v1/email-track?a=logo`;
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
  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#EEF1F4">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#EEF1F4"><tr><td align="center" style="padding:24px 12px">
  <table role="presentation" width="680" cellpadding="0" cellspacing="0" style="max-width:680px;width:100%;font-family:Manrope,Arial,Helvetica,sans-serif">
    <tr><td style="padding:0 0 14px"><div style="font-size:13px;color:#6B7280">Week of ${esc(new Date(Date.parse(monDay + "T12:00:00Z")).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" }))}</div>
      <div style="font-size:22px;font-weight:700;color:#2C4863;margin-top:2px">What the team got done this week</div></td></tr>
    <tr><td><table role="presentation" cellpadding="0" cellspacing="6" style="width:100%;margin:0 -6px 10px"><tr>
      ${fig(tot.posts, "Business Profile posts posted")}${fig(tot.placed + tot.live, "pieces live on sites")}${fig(tot.approved, "drafts approved")}${fig(tot.fixes, "fixes applied")}${fig(tot.missed, "tasks past due, not done", true)}
    </tr></table></td></tr>
    <tr><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FFFFFF;border:1px solid #E3E6EA;border-radius:12px;border-collapse:separate">
      <tr><td style="padding:8px 10px;font-size:11px;color:#6B7280;text-transform:uppercase;letter-spacing:.04em">Strategist</td><td ${head}>Clients</td><td ${head}>Posted</td><td ${head}>Live</td><td ${head}>Approved</td><td ${head}>Fixes</td><td ${head}>Past due</td><td ${head}>Emails opened / clicked</td></tr>
      ${list.map((r) => `<tr><td style="padding:8px 10px;border-top:1px solid #EEF0F3;font-size:13px;font-weight:600;color:#2C4863">${esc(r.name)}</td><td ${cell}>${r.clients}</td><td ${cell}>${r.posts}</td><td ${cell}>${r.placed + r.live}</td><td ${cell}>${r.approved}</td><td ${cell}>${r.fixes}</td><td ${r.missed.length ? 'style="padding:8px 10px;border-top:1px solid #EEF0F3;font-size:13px;color:#B91C1C;font-weight:700;text-align:right"' : cell}>${r.missed.length}</td><td ${cell}>${r.emails ? `${pct(r.opened, r.emails)} / ${pct(r.clicked, r.emails)}` : "—"}</td></tr>`).join("")}
    </table></td></tr>
    ${list.filter((r) => r.missed.length).map((r) => `<tr><td style="padding:14px 0 0"><div style="font-size:14px;font-weight:700;color:#2C4863">${esc(r.name)}: past due and not done</div>
      <ul style="margin:6px 0 0 18px;padding:0;font-size:13px;color:#1F2933">${r.missed.sort((x, y) => x.due - y.due).slice(0, 15).map((m) => `<li style="margin:2px 0">${esc(m.client)} · ${esc(m.title)} <span style="color:#6B7280">· due ${esc(fmtDay(m.due))}</span></li>`).join("")}${r.missed.length > 15 ? `<li style="color:#6B7280">…and ${r.missed.length - 15} more</li>` : ""}</ul></td></tr>`).join("")}
    <tr><td style="padding:16px 0 0;font-size:12px;color:#6B7280">"Posted" and "past due" count Business Profile posts and hand-placed pieces (marked in the platform). "Live" adds pieces that published themselves on connected sites. Opens are approximate; clicks are reliable. <a href="${esc(base)}" style="color:#6B7280">Open the platform</a></td></tr>
  </table></td></tr></table>{{PIXEL}}</body></html>`;
  return { settings: st, html, subject: `Week in review: ${tot.posts} posts, ${tot.placed + tot.live} pieces live, ${tot.approved} approved${tot.missed ? `, ${tot.missed} past due` : ""}`, totals: tot };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const g = await gate(req); if (g instanceof Response) return g;
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "preview");
    const now = Date.now();
    const a = admin();
    if (action === "friday" || body.mode === "friday") {
      const f = await buildFriday(now);
      const to: string[] = action === "test" ? [String(body.to || "")] : (f.settings?.summary_to || []);
      if (action === "preview") return json({ ok: true, version: VERSION, mode: "friday", subject: f.subject, totals: f.totals, to: f.settings?.summary_to, html: f.html.replace("{{PIXEL}}", "") });
      if (action === "friday" && !f.settings?.enabled && !body.force) return json({ ok: true, skipped: "disabled — turn on notify_settings.enabled" });
      const results: any[] = [];
      for (const r of to.filter((x) => /@/.test(x))) {
        const res = await sendTracked(f.settings?.from_address || "44i SEO Platform <noreply@mail.yourdigitalgroupresources.com>", r, (action === "test" ? "[TEST] " : "") + f.subject, f.html, { strategist_id: null, kind: action === "test" ? "test" : "friday_summary", keys: [`friday:${chicagoDay(now)}`] });
        results.push({ to: r, ok: res.ok, error: res.error });
      }
      return json({ ok: true, version: VERSION, mode: "friday", sent: results });
    }
    const mode: "weekly" | "hourly" = action === "hourly" || body.mode === "hourly" ? "hourly" : "weekly";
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
      if (!settings.enabled && !body.force) return json({ ok: true, skipped: "disabled — turn on notify_settings.enabled", would_send: digests.filter((d) => d.items.length).length });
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
      return json({ ok: true, version: VERSION, action, sent: results });
    }
    return json({ error: "unknown action" }, 400);
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
