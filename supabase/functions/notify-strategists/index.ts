// ============================================================================
//  notify-strategists: one email per strategist, every weekday morning,
//  listing the MANUAL work on their clients, with step-by-step instructions
//  and a link that opens the exact item in the console.
// ----------------------------------------------------------------------------
//  What counts as manual work:
//    gbp            Business Profile posts due in the next 7 days (there is
//                   no posting API: someone posts each one by hand)
//    place          website pieces due in the next 7 days on sites the
//                   connector plugin can't reach (not WordPress, or not
//                   connected): exactly what to paste and where
//    not_live       pieces on connected WordPress sites that should be live
//                   by now and aren't
//    approve        drafts waiting for approval that are due this month
//    contract       contracts ending within 21 days (or already ended)
//    setup          (Mondays) Search Console, reputation, website
//                   connection, Google Analytics, no strategist assigned
//  Dates use the same rules as the console (contract-month windows, posts
//  spread evenly, 2+ days apart, never in the past), so the email and the
//  screen agree. A piece marked "posted" in the console (deliverables.
//  delivered_at) drops off.
//
//  Actions (POST):
//    { action: "preview", to?: email }      digests as JSON (+ html for one)
//    { action: "send" }                     the daily run (pg_cron); does
//                                           nothing while notify_settings.
//                                           enabled is false; once a day
//    { action: "test", to, as?: email }     send one strategist's digest
//                                           (as) to one address (to)
//  Callers: the service role (pg_cron) or a Super Admin.
//  Email goes through Resend (RESEND_API_KEY, Team & access → API keys).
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

type Item = { key: string; client_id: string; client: string; kind: string; title: string; due?: number; html: string; link: string; cta: string; sort: number };

// ── build every digest ──────────────────────────────────────────────────
async function buildDigests(now: number, includeSetup: boolean) {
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
    all("deliverables", "id,client_id,topic_id,month_offset,state,delivered_at", "client_id", ids),
    all("packages", "id,client_id", "client_id", ids),
    all("gsc_pull_health", "client_id,last_status,error_code", "client_id", ids),
    all("wp_publish_events", "topic_id,client_id,url", "client_id", ids),
  ]);
  const pkgClient = new Map(pkgs.map((p: any) => [p.id, p.client_id]));
  const topicsRaw = await all("content_topics", "id,package_id,title,target_keyword,kind,status,link_target", "package_id", pkgs.map((p: any) => p.id));
  const liveSet = new Set(live.filter((e: any) => e.topic_id).map((e: any) => e.topic_id));
  const healthOf = new Map(health.map((h: any) => [h.client_id, h]));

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
    const horizon = now + 7 * DAY;
    open.forEach((t) => {
      if (t.kind === "gbp_post" && gs[t.id] && gs[t.id].when <= horizon) draftsNeeded.add(t.id);
      if (t.kind !== "gbp_post" && t.status === "approved" && cs[t.id] !== undefined && cs[t.id] <= horizon && !c.wp_connected) draftsNeeded.add(t.id);
    });
  }
  const drafts = await all("content_drafts", "topic_id,body,revision,image_url,image_alt", "topic_id", [...draftsNeeded]);
  const draftOf = new Map<string, any>();
  drafts.forEach((d: any) => { const p = draftOf.get(d.topic_id); if (!p || (d.revision || 1) > (p.revision || 1)) draftOf.set(d.topic_id, d); });

  const horizon = now + 7 * DAY;
  const monday = new Date(now).toLocaleDateString("en-US", { weekday: "short", timeZone: "America/Chicago" }) === "Mon";
  for (const { c, topics, monthOfT, gs, cs } of perClient) {
    const cname = c.name || c.url;
    const url = siteUrl(c.url);
    const cyc = cycleOf(c, now);
    // Business Profile posts
    topics.filter((t) => t.kind === "gbp_post" && gs[t.id] && gs[t.id].when <= horizon).forEach((t) => {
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
        link: deep(c.id, "plan", t.id), cta: approved ? "Open the post" : "Open & approve",
        html: `<p style="margin:0 0 6px"><b>Post on ${fmtDay(s.when)}</b>${s.catchup ? ` <span style="color:#B45309">(catch-up from an earlier month)</span>` : ""}${approved ? "" : ` · <span style="color:#B91C1C">not approved yet</span>`}</p>
          <ol style="margin:6px 0 8px 18px;padding:0">${steps.map((x) => `<li style="margin:2px 0">${x}</li>`).join("")}</ol>
          ${text ? `<div style="background:#F6F7F9;border:1px solid #E3E6EA;border-radius:6px;padding:10px 12px;white-space:pre-wrap;font-size:13px;color:#1F2933">${esc(text.slice(0, 1500))}</div>` : `<p style="color:#B91C1C;margin:6px 0">No text written yet — open it and click Redraft.</p>`}
          ${d?.image_url ? `<p style="margin:6px 0 0;font-size:13px">Photo: <a href="${esc(d.image_url)}">${esc(d.image_alt || "download the photo")}</a></p>` : ""}` });
    });
    // Website pieces to place by hand (site not reachable by the plugin)
    if (!c.wp_connected) {
      topics.filter((t) => t.kind !== "gbp_post" && t.status === "approved" && cs[t.id] !== undefined && cs[t.id] <= horizon).forEach((t) => {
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
          link: deep(c.id, "plan", t.id), cta: "Open the piece",
          html: `<p style="margin:0 0 6px"><b>Publish on ${fmtDay(cs[t.id])}</b> · ${esc(KIND_LABEL[t.kind] || t.kind)} · placed by hand (the site isn't connected to the platform)</p>
            <ol style="margin:6px 0 0 18px;padding:0">${steps.map((x) => `<li style="margin:2px 0">${x}</li>`).join("")}</ol>` });
      });
    } else {
      // Connected WordPress site: anything that should be live by now and isn't
      topics.filter((t) => t.kind !== "gbp_post" && t.status === "approved" && !liveSet.has(t.id) && cs[t.id] !== undefined && cs[t.id] < now - 2 * DAY).forEach((t) => {
        items.push({ key: `notlive:${t.id}`, client_id: c.id, client: cname, kind: "not_live", title: t.title, due: cs[t.id], sort: cs[t.id],
          link: deep(c.id, "plan", t.id), cta: "Open the piece",
          html: `<p style="margin:0">Approved and due ${fmtDay(cs[t.id])}, but it isn't live on the site yet. Open the client, download the latest deploy file and import it in WordPress (Settings → SEO Platform → Import package). If it still doesn't appear, reply to Scott.</p>` });
      });
    }
    // Drafts waiting for approval, due this contract month or earlier
    const waiting = topics.filter((t) => t.status !== "approved" && t.status !== "queued" && t.status !== "drafting" && (monthOfT[t.id] || 0) > 0 && (monthOfT[t.id] || 0) <= cyc && !(t.kind === "gbp_post" && gs[t.id] && gs[t.id].when <= horizon));
    if (waiting.length) {
      const list = waiting.slice(0, 12);
      items.push({ key: `approve:${c.id}:${waiting.length}`, client_id: c.id, client: cname, kind: "approve", title: `${waiting.length} draft${waiting.length === 1 ? "" : "s"} to review and approve`, sort: now + 8 * DAY,
        link: deep(c.id, "plan"), cta: "Review drafts",
        html: `<p style="margin:0 0 6px">These are due this contract month (month ${cyc}) or earlier. Read each one, fix anything that's off (you can change the keyword and click Redraft), then Approve.</p>
          <ul style="margin:0 0 0 18px;padding:0">${list.map((t) => `<li style="margin:2px 0"><a href="${esc(deep(c.id, "plan", t.id))}">${esc(t.title)}</a> <span style="color:#6B7280">· ${esc(KIND_LABEL[t.kind] || t.kind)} · month ${monthOfT[t.id]}</span></li>`).join("")}</ul>
          ${waiting.length > list.length ? `<p style="margin:6px 0 0;color:#6B7280">…and ${waiting.length - list.length} more.</p>` : ""}` });
    }
    // Contract ending
    if (c.contract_end_date) {
      const end = Date.parse(c.contract_end_date + "T15:00:00Z"); const days = Math.round((end - now) / DAY);
      if (days <= 21) items.push({ key: `contract:${c.id}:${c.contract_end_date}`, client_id: c.id, client: cname, kind: "contract",
        title: days < 0 ? `Contract ended ${fmtDay(end)}` : `Contract ends ${fmtDay(end)}`, sort: now - DAY,
        link: deep(c.id, "setup"), cta: "Open the client",
        html: `<p style="margin:0">${days < 0 ? `The contract ended ${-days} day${days === -1 ? "" : "s"} ago and the client is still active.` : `${days} day${days === 1 ? "" : "s"} left.`} Ask ${esc(grp.get(c.partner_group_id) || "the partner")} whether it renews. If it does, open the client, click <b>Edit</b> and set the new contract length (the plan extends to the new end date). If not, tell Scott so the client can be paused.</p>` });
    }
    // Setup blockers (Mondays, or on request)
    if (includeSetup || monday) {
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
  if (unassigned.length && (includeSetup || monday)) {
    const fb = settings.fallback_email.toLowerCase();
    if (!byTo.has(fb)) byTo.set(fb, { to: fb, name: "there", strategist_id: null, items: [], unassigned: [] });
    byTo.get(fb)!.unassigned = unassigned;
  }
  const digests = [...byTo.values()].map((d) => ({ ...d, subject: subjectFor(d.items, now), html: renderEmail(d, now, base) }));
  return { settings, digests };
}

function subjectFor(items: Item[], now: number) {
  const today = chicagoDay(now);
  const dueToday = items.filter((i) => i.due && chicagoDay(i.due) <= today && (i.kind === "gbp" || i.kind === "place")).length;
  const n = items.length;
  return dueToday ? `${dueToday} to post today · ${n} item${n === 1 ? "" : "s"} on your SEO list` : `Your SEO to-do list: ${n} item${n === 1 ? "" : "s"}`;
}

function renderEmail(d: { name: string; items: Item[]; unassigned: string[] }, now: number, base: string) {
  const SECTION: Record<string, string> = { gbp: "Post to Google Business Profile", place: "Put on the website (by hand)", not_live: "Should be live, isn't", approve: "Review and approve", contract: "Contracts ending", setup: "Setup to finish" };
  const order = ["contract", "gbp", "place", "not_live", "approve", "setup"];
  const byClient = new Map<string, Item[]>();
  d.items.slice().sort((a, b) => a.sort - b.sort).forEach((i) => { if (!byClient.has(i.client)) byClient.set(i.client, []); byClient.get(i.client)!.push(i); });
  const clientsHtml = [...byClient.entries()].map(([client, its]) => {
    const blocks = order.flatMap((k) => its.filter((i) => i.kind === k).map((i) => `
      <tr><td style="padding:12px 16px;border-top:1px solid #EEF0F3">
        <div style="font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:#6B7280;margin-bottom:2px">${esc(SECTION[i.kind] || i.kind)}</div>
        <div style="font-size:15px;font-weight:600;color:#0F172A;margin-bottom:6px">${esc(i.title)}</div>
        <div style="font-size:14px;color:#1F2933;line-height:1.5">${i.html}</div>
        <div style="margin-top:10px"><a href="${esc(i.link)}" style="display:inline-block;background:#0F3D5E;color:#FFFFFF;text-decoration:none;font-size:13px;font-weight:600;padding:8px 14px;border-radius:6px">${esc(i.cta)} →</a></div>
      </td></tr>`)).join("");
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FFFFFF;border:1px solid #E3E6EA;border-radius:10px;margin:0 0 16px;border-collapse:separate">
      <tr><td style="padding:12px 16px;background:#F6F7F9;border-radius:10px 10px 0 0;font-size:16px;font-weight:700;color:#0F172A">${esc(client)} <span style="font-weight:400;color:#6B7280;font-size:13px">· ${its.length} item${its.length === 1 ? "" : "s"}</span></td></tr>${blocks}</table>`;
  }).join("");
  const unassigned = d.unassigned.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FFF7ED;border:1px solid #FED7AA;border-radius:10px;margin:0 0 16px"><tr><td style="padding:12px 16px;font-size:14px;color:#7C2D12">
      <b>${d.unassigned.length} active client${d.unassigned.length === 1 ? " has" : "s have"} no strategist</b>, so their items come to you: ${d.unassigned.map(esc).join(", ")}. Assign one in the console (client → Edit → Strategist).</td></tr></table>` : "";
  return `<!doctype html><html><body style="margin:0;padding:0;background:#EEF1F4">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#EEF1F4"><tr><td align="center" style="padding:24px 12px">
  <table role="presentation" width="640" cellpadding="0" cellspacing="0" style="max-width:640px;width:100%;font-family:Arial,Helvetica,sans-serif">
    <tr><td style="padding:0 0 16px">
      <div style="font-size:13px;color:#6B7280">${esc(fmtDay(now))}</div>
      <div style="font-size:22px;font-weight:700;color:#0F172A;margin-top:2px">Good morning ${esc(d.name.split(" ")[0])} — here's what needs your hands today.</div>
      <div style="font-size:14px;color:#374151;margin-top:6px">Everything below is work the platform can't do by itself. Each item says what to do, where it goes, and has a button that opens it. When you've done one, click <b>Mark as posted</b> (or Approve) in the platform and it drops off tomorrow's list.</div>
    </td></tr>
    <tr><td>${unassigned}${clientsHtml || `<p style="font-size:14px;color:#374151">Nothing needs you today.</p>`}</td></tr>
    <tr><td style="padding:8px 0 0;font-size:12px;color:#6B7280">Sent by the 44i SEO Platform · <a href="${esc(base)}" style="color:#6B7280">open the platform</a> · Questions: reply to Scott.</td></tr>
  </table></td></tr></table></body></html>`;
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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const g = await gate(req); if (g instanceof Response) return g;
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "preview");
    const now = Date.now();
    const { settings, digests } = await buildDigests(now, !!body.include_setup || action === "test");
    if (action === "preview") {
      const one = body.to ? digests.find((d) => d.to === String(body.to).toLowerCase()) : digests[0];
      return json({ ok: true, version: VERSION, enabled: settings.enabled,
        digests: digests.map((d) => ({ to: d.to, name: d.name, subject: d.subject, items: d.items.length,
          by_kind: d.items.reduce((m: Record<string, number>, i) => { m[i.kind] = (m[i.kind] || 0) + 1; return m; }, {}), unassigned: d.unassigned.length })),
        html: one ? one.html : null, html_for: one ? one.to : null });
    }
    const a = admin();
    if (action === "test") {
      const to = String(body.to || "").trim(); if (!/@/.test(to)) return json({ error: "to (an email address) is required" }, 400);
      const d = body.as ? digests.find((x) => x.to === String(body.as).toLowerCase()) : digests.sort((x, y) => y.items.length - x.items.length)[0];
      if (!d) return json({ error: "no digest for that strategist today" }, 404);
      const r = await sendEmail(settings.from_address, to, `[TEST for ${d.to}] ${d.subject}`, d.html);
      await a.from("notification_log").insert({ recipient: to, strategist_id: d.strategist_id, kind: "test", item_count: d.items.length, item_keys: d.items.map((i) => i.key), ok: r.ok, error: r.error || null });
      return json({ ok: r.ok, error: r.error, sent_to: to, digest_of: d.to, items: d.items.length });
    }
    if (action === "send") {
      if (!settings.enabled && !body.force) return json({ ok: true, skipped: "disabled — turn on notify_settings.enabled after reviewing a preview", would_send: digests.length });
      const since = new Date(now - 20 * 3600e3).toISOString();
      const { data: sent } = await a.from("notification_log").select("recipient").eq("kind", "daily_digest").eq("ok", true).gte("sent_at", since);
      const done = new Set((sent || []).map((s: any) => s.recipient));
      const results: any[] = [];
      for (const d of digests) {
        if (!d.items.length && !d.unassigned.length) continue;
        if (done.has(d.to)) { results.push({ to: d.to, skipped: "already sent today" }); continue; }
        const r = await sendEmail(settings.from_address, d.to, d.subject, d.html);
        await a.from("notification_log").insert({ recipient: d.to, strategist_id: d.strategist_id, kind: "daily_digest", item_count: d.items.length, item_keys: d.items.map((i) => i.key), ok: r.ok, error: r.error || null });
        results.push({ to: d.to, items: d.items.length, ok: r.ok, error: r.error });
      }
      return json({ ok: true, version: VERSION, sent: results });
    }
    return json({ error: "unknown action" }, 400);
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
