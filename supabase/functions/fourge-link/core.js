// ============================================================================
//  fourge-link: a Fourge site and its client here, kept in step.
// ----------------------------------------------------------------------------
//  Everything the function does, with the database client, fetch and the clock
//  handed in, so test.mjs runs it in node. index.ts is the Edge Function
//  around it (who is calling, CORS).
//
//  A SITE calls with its own key (Authorization: Bearer <clients.wp_api_key>):
//    register { site, version? }              connect: → { client:{ id, name } }
//    plan     { pieces:[{id,state,at,url}] }  → { client, console, package, items }
//    pieces   { topic_ids, approved?, edit? } → { items } (as the deploy package
//                                               sends them, plus rev and synced)
//    save     { topic_id, rev, fields, by, force? } → { item, warnings }
//                                             | 409 { error, item }
//    move     { id, topic_id, date | at, by } → { due_at }
//    approve  { topic_id, by }                → { item } | 422 { error, blocking }
//  STAFF, signed in to the console:
//    connect     { client_id }  ask the client's site to connect now
//  The service role (cron, publish-wp):
//    connect_all                every Fourge client that isn't connected yet
//    items       { client_id }  the approved pieces as the database has them
//
//  REGISTER. Nobody copies a key: the site makes one and offers it. The key is
//  only taken when the site's address belongs to a client AND the site itself,
//  called back at that address, recognizes the key (its /admin/api.php
//  ?action=seo_link_proof). So a forged request can't attach a key to someone
//  else's client. Same idea as wp-events' register for WordPress.
//
//  REV is content_drafts.updated_at as the database writes it. A save has to
//  name the version it was made from; anything else is answered 409 with the
//  version here, and nothing is overwritten.
// ============================================================================
import { GBP_MAX, md2html, qaScan, splitDraft } from "./draft.js";

export const VERSION = "1.0.1";
const CONNECTS = "1.14.192";                                         // the first Fourge that connects by itself
const DAY = 864e5;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY = /^[A-Za-z0-9]{24,128}$/;
const PAGE = ["landing", "service", "pillar"];
const SITE = ["blog", "pillar", "landing", "service", "faq"];        // written for the website
const PLAN_NAME = { starter: "SEO Starter", builder: "SEO Pro", pro: "AEO Pro" };
const KIND = { gbp_post: "GBP post", blog: "Blog", pillar: "Pillar page", landing: "Landing page", service: "Service page", faq: "FAQ" };
const CLIENT = "id,name,url,status,suspended_at,tier,intake,setup,engagement_start_date,contract_length_months,contract_is_evergreen,trello_card_id,wp_connected,created_at";

const out = (status, body) => ({ status, body: { ok: status < 300, ...body } });
const q = async (p) => { const { data, error } = await p; if (error) throw new Error(error.message || String(error)); return data || []; };
const iso = (ms) => new Date(ms).toISOString();
const oneLine = (s, max) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const who = (s) => oneLine(s, 60) || "Fourge";
const platformOf = (c) => String((c.intake && c.intake.site_platform) || "").toLowerCase();
const paused = (c) => !!c.suspended_at || c.status === "paused" || c.status === "suspended";

// ── addresses ───────────────────────────────────────────────────────────────
export function hostOf(u) {
  u = String(u || "").trim();
  try { return new URL(/^https?:\/\//i.test(u) ? u : "https://" + u).host.toLowerCase().replace(/^www\./, ""); } catch { return ""; }
}
function publicHost(ctx, h) {
  if (ctx.allowLocal) return !!h;
  return h.includes(".") && !h.includes(":") && !h.startsWith("[") && !/^\d{1,3}(\.\d{1,3}){3}$/.test(h) && !/\.(local|localhost|internal|test|example|invalid)$/.test(h);
}
// One request to a Fourge site's own API. Only a redirect between www and
// non-www of the same site is followed: the key goes nowhere else.
async function askSite(ctx, origin, action, { key = "", timeout = 20000 } = {}) {
  let at = origin;
  for (let hop = 0; hop < 2; hop++) {
    const r = await ctx.fetch(`${at}/admin/api.php?action=${action}`, {
      method: "POST", redirect: "manual", body: "{}", signal: AbortSignal.timeout(timeout),
      headers: { "Content-Type": "application/json", "User-Agent": "Mozilla/5.0 (compatible; 44i-seo-platform/1.0)", ...(key ? { "Authorization": `Bearer ${key}`, "X-SEO-PKG-TOKEN": key } : {}) },
    });
    if (r.status >= 300 && r.status < 400) {
      let to = null; try { to = new URL(r.headers.get("location") || "", at + "/"); } catch { /* not an address */ }
      if (hop === 0 && to && to.origin !== at && hostOf(to.origin) === hostOf(at) && (to.protocol === "https:" || ctx.allowLocal)) { at = to.origin; continue; }
      return { status: r.status, j: null, to: to ? to.host : "" };
    }
    let j = null; try { j = JSON.parse(await r.text()); } catch { /* a web page */ }
    return { status: r.status, j };
  }
  return { status: 0, j: null };
}

// ── connecting ──────────────────────────────────────────────────────────────
// Two client rows can use one address (an old one, and the one that renewed).
// The active one is the site's; then one already marked as Fourge; then the newest.
const best = (rows) => rows.slice().sort((a, b) => (b.status === "active") - (a.status === "active") || (platformOf(b) === "fourge") - (platformOf(a) === "fourge") || String(b.created_at || "").localeCompare(String(a.created_at || "")))[0] || null;

async function register(ctx, key, b) {
  let origin = "";
  try { const u = new URL(String(b.site || "")); if (u.protocol === "https:" || (ctx.allowLocal && u.protocol === "http:")) origin = u.origin; } catch { /* not an address */ }
  const host = hostOf(origin);
  if (!publicHost(ctx, host)) return out(400, { reason: "address", error: "A site connects from its own public https address." });
  const rows = await q(ctx.db.from("clients").select(CLIENT + ",wp_api_key").not("url", "is", null).limit(1000));
  const c = best(rows.filter((x) => hostOf(x.url) === host));
  if (!c) return out(404, { reason: "no_client", error: `No client in the SEO platform uses ${host}.` });
  if (c.wp_api_key !== key) {
    let r = null, why = "";
    try { r = await askSite(ctx, origin, "seo_link_proof", { key }); } catch (e) { why = String((e && e.message) || e).slice(0, 120); }
    if (!r || !r.j || r.j.ok !== true || r.j.fourge !== true) return out(403, { reason: "unproven", error: `The SEO platform couldn't confirm this site at ${host}: ${why || (r && r.to ? `it redirects to ${r.to}` : `it answered HTTP ${r ? r.status : 0}`)}.` });
  }
  if (c.wp_api_key !== key || !c.wp_connected || platformOf(c) !== "fourge") {
    await q(ctx.db.from("clients").update({ wp_api_key: key, wp_connected: true, ...(platformOf(c) === "fourge" ? {} : { intake: { ...(c.intake || {}), site_platform: "fourge" } }) }).eq("id", c.id).select("id"));
  }
  return out(200, { client: { id: c.id, name: c.name } });
}

// The version a site's admin runs. Its version.json only says it is a Fourge
// site: updates leave that file as it was when the site was built.
async function runs(ctx, origin) {
  try { return (/\bCMS_VERSION\s*=\s*["'](\d+\.\d+\.\d+)/.exec(await (await ctx.fetch(`${origin}/admin/`, { signal: AbortSignal.timeout(15000) })).text()) || [])[1] || ""; } catch { return ""; }
}
const older = (a, b) => { const x = a.split(".").map(Number), y = b.split(".").map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0); return false; };

// Ask a client's site to connect. It does the asking back (register), so all
// this learns is whether it is connected now, and if not, what to do about it.
// person: someone waits for the answer, so it is worth a closer look.
async function connectOne(ctx, c, person) {
  const host = hostOf(c.url), no = (reason, message) => ({ connected: false, reason, message });
  if (!publicHost(ctx, host)) return no("address", "This client has no public website address yet.");
  const full = String(c.url || "").trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "").toLowerCase();
  const origin = (ctx.allowLocal ? "http://" : "https://") + full;
  let r = null;
  try { r = await askSite(ctx, origin, "seo_link_poke", { timeout: 60000 }); } catch (e) { return no("down", `${full} didn't answer (${String((e && e.message) || e).slice(0, 80)}).`); }
  const j = r.j;
  if (r.to) return no("moved", `${full} redirects to ${r.to}. Make that the client's website address, then connect again.`);
  if (!j || j.fourge !== true) {
    let v = "";
    try { const x = await ctx.fetch(`${origin}/admin/version.json`, { signal: AbortSignal.timeout(10000) }); v = String((await x.json()).version || ""); } catch { /* not a Fourge site, or an old one */ }
    if (!v) return no("not_fourge", `${full} didn't answer as a Fourge site.`);
    if (person) v = await runs(ctx, origin);
    if (person && v && !older(v, CONNECTS)) return no("server", `${full} runs Fourge ${v}, but its server part didn't answer. Sign in to its admin and click the version number, which updates that part too. If it still doesn't connect, its host may be blocking the SEO platform.`);
    return no("old", `${full} runs ${person && v ? `Fourge ${v}` : "an older Fourge"}. It connects by itself from ${CONNECTS} on: update the site by clicking its version number.`);
  }
  if (j.connected) return { connected: true, reason: "", message: "", version: String(j.version || "") };
  const say = {
    off: "Someone disconnected this site on purpose. In its Fourge admin, open SEO, then SEO Package, and press Connect.",
    wait: "It was asked a moment ago. Give it ten minutes, then connect again.",
    no_client: `The site calls itself by another address than ${full}. Make the two match, then connect again.`,
  };
  return no(String(j.reason || "refused"), say[j.reason] || `${full} answered, but the connection didn't go through. Try again in a few minutes.`);
}

// ── a client's plan, as the database has it ─────────────────────────────────
const contractLen = (c) => c.contract_is_evergreen ? null : (c.contract_length_months || 6);
// Contract month m, start to end (the console's contractMonthWindow).
export function monthWindow(c, m) {
  const s = new Date((c.engagement_start_date || new Date().toISOString().slice(0, 10)) + "T00:00:00Z");
  const y = s.getUTCFullYear(), mo = s.getUTCMonth(), d = s.getUTCDate();
  const at = (k) => { const last = new Date(Date.UTC(y, mo + k + 1, 0)).getUTCDate(); return Date.UTC(y, mo + k, Math.min(d, last), 15, 0, 0); };
  let end = at(m) - DAY;
  const len = contractLen(c);
  if (len && m >= len) { const e = new Date(end); end = Date.UTC(e.getUTCFullYear(), e.getUTCMonth() + 1, 0, 15, 0, 0); }
  return { start: at(m - 1), end };
}
export function monthOf(c, ms) {
  for (let m = 1; m <= 120; m++) { const w = monthWindow(c, m); if (ms <= w.end + DAY - 1) return m; }
  return 120;
}
const slotTitle = (d) => String(d.name || "").replace(/\s+—\s+Month\s+\d+\s*$/i, "").replace(/\s*\(#\d+ of \d+\)/, "").trim();

async function load(ctx, c) {
  const pk = (await q(ctx.db.from("packages").select("id").eq("client_id", c.id))).map((x) => x.id);
  const [slots, topics, drafts, events] = await Promise.all([
    q(ctx.db.from("deliverables").select("id,name,kind,engine,state,due_at,month_offset,seq,topic_id,delivered_at,asset_url,extra,cycle_month,gbp_scheduled_at,site_sync").eq("client_id", c.id).limit(1000)),
    pk.length ? q(ctx.db.from("content_topics").select("id,title,target_keyword,kind,status,location,link_target,created_at").in("package_id", pk).neq("status", "retired").limit(1000)) : [],
    pk.length ? q(ctx.db.from("content_drafts").select("id,topic_id,revision,approved,updated_at").in("package_id", pk).neq("body", "").limit(1000)) : [],
    q(ctx.db.from("wp_publish_events").select("external_id,topic_id,url,published_at").eq("client_id", c.id).limit(1000)),
  ]);
  const now = ctx.now(), L = { slots, topics, topic: new Map(), draft: new Map(), slot: new Map(), event: new Map() };
  topics.sort((a, b) => String(a.created_at || "").localeCompare(String(b.created_at || "")) || String(a.id).localeCompare(String(b.id)));
  topics.forEach((t) => L.topic.set(t.id, t));
  drafts.forEach((d) => { const p = L.draft.get(d.topic_id); if (!p || (d.revision || 1) > (p.revision || 1) || ((d.revision || 1) === (p.revision || 1) && d.updated_at > p.updated_at)) L.draft.set(d.topic_id, d); });
  slots.sort((a, b) => (a.month_offset || 1) - (b.month_offset || 1) || (a.seq || 0) - (b.seq || 0) || String(a.id).localeCompare(String(b.id)));
  slots.forEach((d) => { if (d.topic_id && L.topic.has(d.topic_id) && d.state !== "tray" && d.state !== "skipped" && !L.slot.has(d.topic_id)) L.slot.set(d.topic_id, d); });
  events.forEach((e) => { const id = e.topic_id || e.external_id; if (id && Date.parse(e.published_at || 0) <= now) L.event.set(id, e); });
  return L;
}
const posted = (d) => !!d && (d.state === "delivered" || !!d.delivered_at);
const isLive = (L, t) => L.event.has(t.id) || posted(L.slot.get(t.id));
const drips = (c) => String((c.setup && c.setup.tlp_mode) || "") === "drip";
// A landing page with no date ahead of it goes live as soon as it reaches the
// site, unless the client drips them (the console's publishesNow).
const rightAway = (c, t, d, now) => t.kind === "landing" && !drips(c) && !(d && d.due_at && Date.parse(d.due_at) > now);

// When each approved piece goes out: on its own date when it has one, else
// spread over its month like the console's contentSchedule. 0 = right away.
function dates(c, L, now) {
  const when = new Map(), by = new Map();
  for (const t of L.topics) {
    if (t.status !== "approved" || !SITE.includes(t.kind) || !L.draft.has(t.id) || isLive(L, t)) continue;
    const d = L.slot.get(t.id);
    if (rightAway(c, t, d, now)) { when.set(t.id, 0); continue; }
    if (d && d.due_at) when.set(t.id, Date.parse(d.due_at));
    if (t.kind === "landing" && !drips(c)) continue;
    const m = d ? (d.month_offset || 1) : 0; if (!by.has(m)) by.set(m, []); by.get(m).push(t.id);
  }
  for (const [m, list] of by) {
    const w = m > 0 ? monthWindow(c, m) : null, s0 = Math.max(w ? w.start + DAY : 0, now + DAY), e0 = Math.max(w ? w.end : now + 28 * DAY, s0 + 2 * DAY);
    const step = list.length > 1 ? Math.max(2 * DAY, Math.floor((e0 - s0) / (list.length - 1))) : 0;
    list.forEach((id, i) => { if (!when.has(id)) when.set(id, Math.min(s0 + i * step, e0)); });
  }
  return when;
}

// ── plan ────────────────────────────────────────────────────────────────────
// What the site says about its own copies, taken in quietly: what is live there
// is delivered here (no Trello comment: that is for something that just went
// live, which the site reports to wp-events), and a piece with no date here,
// or one that has passed, takes the one it waits for there.
async function hear(ctx, c, L, list, version) {
  const now = ctx.now(), jobs = [];
  for (const p of (Array.isArray(list) ? list : []).slice(0, 500)) {
    const t = L.topic.get(String((p && p.id) || "")); if (!t || !SITE.includes(t.kind)) continue;
    const d = L.slot.get(t.id), url = hostOf(p.url) === hostOf(c.url) ? String(p.url).slice(0, 1000) : "";
    if (p.state === "live") {
      if (!L.event.has(t.id)) {
        const due = d && d.due_at ? Date.parse(d.due_at) : NaN, e = { client_id: c.id, external_id: t.id, topic_id: t.id, title: oneLine(t.title, 300) || "Untitled", url: url || null, published_at: iso(due < now ? due : now), post_type: PAGE.includes(t.kind) ? "page" : "post", plugin_version: oneLine("fourge " + (version || ""), 20), trello_status: "quiet" };
        L.event.set(t.id, e); jobs.push(ctx.db.from("wp_publish_events").insert(e).select("id"));
      }
      if (d && d.state !== "delivered") { const x = { state: "delivered", ...(url ? { asset_url: url } : {}) }; Object.assign(d, x); jobs.push(ctx.db.from("deliverables").update(x).eq("id", d.id).select("id")); }
    } else if (p.state === "scheduled" && d) {
      const x = {};
      if (Date.parse(p.at || "") > now && (!d.due_at || Date.parse(d.due_at) < now - DAY)) x.due_at = iso(Date.parse(p.at));
      if (!d.site_sync || d.site_sync.on !== "scheduled") x.site_sync = { state: "ok", at: iso(now), msg: "On the site, waiting for its date.", on: "scheduled" };   // the console shows it as on the site
      if (Object.keys(x).length) { Object.assign(d, x); jobs.push(ctx.db.from("deliverables").update(x).eq("id", d.id).select("id")); }
    }
  }
  await Promise.all(jobs);   // an event already there answers "duplicate": fine
}
function itemsOf(c, L, now) {
  const when = dates(c, L, now), used = new Set(), items = [], stop = paused(c);
  const one = (d, t) => {
    const dr = t && L.draft.get(t.id), kind = t ? t.kind : (KIND[d.kind] ? d.kind : ({ audit: "audit", fix: "fix", reporting: "reporting" }[d.engine] || "other"));
    const words = !!KIND[kind], ev = t && L.event.get(t.id), google = !!d && !!d.gbp_scheduled_at && Date.parse(d.delivered_at || 0) > now;
    let status;
    if (d && d.state === "skipped") status = "skipped";
    else if (!words) status = posted(d) ? "done" : "service";                 // reports, audits, ads: part of the package, not written here
    else if (google) status = "approved";                                      // waiting inside Google Business Profile
    else if (ev || posted(d)) status = "live";
    else if (!dr) status = "planned";
    else status = t.status === "approved" ? "approved" : "draft";
    const due = status === "live" ? (ev && ev.published_at) || (d && (d.delivered_at || d.due_at)) || null
      : google ? d.delivered_at : (d && d.due_at) || (status === "approved" && when.get(t.id) ? iso(when.get(t.id)) : null);
    return { id: d ? d.id : "topic:" + t.id, topic: t ? t.id : null, engine: d ? d.engine : "content", kind, title: t ? t.title : slotTitle(d),
      keyword: t && t.target_keyword && t.target_keyword !== "(manual)" ? t.target_keyword : "", month: d ? (d.month_offset || 1) : null, status, due,
      set: !!(d && d.due_at),                                                  // a date on the calendar, not one still being spread out
      movable: words && !google && !stop && ["planned", "draft", "approved"].includes(status),
      pending: status === "live" && !!dr && t.status !== "approved" && SITE.includes(kind),
      now: ["draft", "approved"].includes(status) && !!t && rightAway(c, t, d, now),
      rev: dr ? dr.updated_at : "", url: (ev && ev.url) || (d && d.asset_url) || "" };
  };
  for (const d of L.slots) {
    if (d.state === "tray") continue;                                          // taken off the calendar
    const t = d.topic_id && L.topic.get(d.topic_id), mine = t && !used.has(t.id) ? t : null;
    if (mine) used.add(mine.id);
    items.push(one(d, mine));
  }
  // written, but with no place on the calendar. An idea nobody wrote yet isn't in the package.
  for (const t of L.topics) if (!used.has(t.id) && (L.draft.has(t.id) || L.event.has(t.id)) && KIND[t.kind]) items.push(one(null, t));
  return items;
}
async function plan(ctx, c, b) {
  const L = await load(ctx, c), now = ctx.now(); await hear(ctx, c, L, b.pieces, b.version);
  let base = ""; try { base = String(((await q(ctx.db.from("notify_settings").select("console_url").eq("id", 1).limit(1)))[0] || {}).console_url || ""); } catch { /* the default below */ }
  base = (/^https:\/\//.test(base) ? base : "https://seo.yourdigitalgroupresources.com/").replace(/\/?$/, "/");
  const items = itemsOf(c, L, now), len = contractLen(c), start = c.engagement_start_date || null, day = (ms) => iso(ms).slice(0, 10);
  const last = Math.min(120, Math.max(len || 0, ...items.map((i) => i.month || 0))), windows = [];
  if (start) for (let m = 1; m <= last; m++) { const w = monthWindow(c, m); windows.push({ n: m, start: day(w.start), end: day(w.end) }); }
  const over = start && len && now > monthWindow(c, len).end + DAY;
  return out(200, {
    client: { id: c.id, name: c.name }, console: `${base}?client=${c.id}`,
    package: { name: PLAN_NAME[c.tier] || "", months: len, month: !start ? null : over ? len + 1 : monthOf(c, now), start, end: start && len ? day(monthWindow(c, len).end) : null, windows, paused: paused(c) },
    items,
  });
}

// ── pieces ──────────────────────────────────────────────────────────────────
// The first mention of the focus keyword links to the page it supports, as in
// the deploy file.
function linkify(html, kw, href) {
  if (!href || !kw || kw === "(manual)" || html.includes('href="' + href)) return html;
  const re = new RegExp("(>[^<]*?)(" + String(kw).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "i");
  return html.replace(re, (_m, pre, k) => pre + '<a href="' + href + '">' + k + "</a>");
}
// Pieces as the deploy package sends them (the console's buildDeployPackage),
// with rev, and synced: this very version already reached the site. approved:
// only what may go on the site; the date each is given is then its date here too.
async function build(ctx, c, L, ids, approved) {
  const pick = ids.map((id) => L.topic.get(id)).filter((t) => t && L.draft.has(t.id) && (!approved || (t.status === "approved" && SITE.includes(t.kind)))); if (!pick.length) return [];
  const when = dates(c, L, ctx.now());
  const [full, last] = await Promise.all([
    q(ctx.db.from("content_drafts").select("id,body,updated_at,image_url,image_alt").in("id", pick.map((t) => L.draft.get(t.id).id))),
    q(ctx.db.from("site_pushes").select("pushed_at").eq("client_id", c.id).eq("ok", true).order("pushed_at", { ascending: false }).limit(1)),
  ]);
  const body = new Map(full.map((d) => [d.id, d])), sent = last[0] ? Date.parse(last[0].pushed_at) : 0;
  if (approved) await Promise.all(pick.map((t) => { const d = L.slot.get(t.id), w = when.get(t.id); if (!d || d.due_at || !w) return null; d.due_at = iso(w); return ctx.db.from("deliverables").update({ due_at: d.due_at }).eq("id", d.id).is("due_at", null).select("id"); }));
  return pick.map((t) => {
    const dr = body.get(L.draft.get(t.id).id); if (!dr) return null;
    const x = splitDraft(dr.body), kw = t.target_keyword && t.target_keyword !== "(manual)" ? t.target_keyword : "", ok = t.status === "approved", live = isLive(L, t), w = when.get(t.id);
    const md = String(x.body || "").replace(/^\s*#\s+[^\n]*\n+/, "");          // the page prints its title itself
    return { external_id: t.id, title: x.h1 || t.title, body_html: linkify(md2html(md), kw, t.link_target), slug: x.slug, seo_title: x.seo_title, seo_description: x.seo_desc,
      post_type: PAGE.includes(t.kind) ? "page" : "post", kind: t.kind, focus_keyword: kw, location: t.location || null, link_target: t.link_target || null, image_url: dr.image_url || null, image_alt: dr.image_alt || null,
      approved: ok, status: !ok ? "draft" : live || !w ? "publish" : "schedule", schedule: ok && !live && w ? iso(w) : null,
      qa: qaScan(dr.body).blocking, rev: dr.updated_at, synced: Date.parse(dr.updated_at) <= sent, ...(t.kind === "gbp_post" ? { text: String(x.body || "").trim() } : {}) };
  }).filter(Boolean);
}
const uuids = (l) => [...new Set((Array.isArray(l) ? l : []).map(String).filter((x) => UUID.test(x)))].slice(0, 60);

// ── save ────────────────────────────────────────────────────────────────────
// A draft's header, one field per line, then its text.
const joinDraft = (h, body) => { const l = [["SLUG", h.slug], ["TITLE TAG", h.seo_title], ["META DESCRIPTION", h.seo_desc], ["H1", h.h1]].filter((a) => a[1]).map((a) => a[0] + ": " + a[1]); return (l.length ? l.join("\n") + "\n\n" : "") + String(body || "").trim(); };

async function save(ctx, c, b) {
  const L = await load(ctx, c), t = L.topic.get(String(b.topic_id || "")), id = t && L.draft.get(t.id) && L.draft.get(t.id).id;
  if (!id) return out(404, { error: "That piece isn't in this client's plan." });
  const item = async () => (await build(ctx, c, await load(ctx, c), [t.id], false))[0];
  const changed = async () => out(409, { reason: "changed", error: "It was changed in the SEO platform since.", item: await item() });
  const cur = (await q(ctx.db.from("content_drafts").select("id,title,body,revision,approved,updated_at").eq("id", id)))[0];
  if (!cur || (!b.force && String(b.rev || "") !== cur.updated_at)) return changed();
  const f = b.fields && typeof b.fields === "object" ? b.fields : {}, gbp = t.kind === "gbp_post", x = splitDraft(cur.body), head = !!(x.slug || x.seo_title || x.seo_desc || x.h1);
  const title = f.title != null ? oneLine(f.title, 300) : "", text = f.body_md != null ? String(f.body_md).replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, 200000) : null;
  if (f.title != null && !title) return out(400, { error: "It needs a heading." });
  if (text === "") return out(400, { error: "It has no text." });
  const h = gbp ? {} : { slug: f.slug != null ? "/" + oneLine(f.slug, 200).replace(/^\/+|\s/g, "") : x.slug, seo_title: f.seo_title != null ? oneLine(f.seo_title, 300) : x.seo_title, seo_desc: f.seo_description != null ? oneLine(f.seo_description, 600) : x.seo_desc, h1: title && (head || f.slug != null || f.seo_title != null || f.seo_description != null) ? title : x.h1 };
  let body = gbp ? (text ?? cur.body) : joinDraft(h, text ?? x.body); if (!gbp && body === joinDraft(x, x.body)) body = cur.body;   // nothing changed: not a new version
  const rename = !!title && title !== t.title, by = who(b.by), warnings = qaScan(body);
  if (body !== cur.body || rename) {
    const at = iso(Math.max(ctx.now(), Date.parse(cur.updated_at) + 1));
    const done = await q(ctx.db.from("content_drafts").update({ body, updated_at: at, ...(rename ? { title } : {}), ...(cur.approved && body !== cur.body ? { approval_type: "modified" } : {}) }).eq("id", cur.id).eq("updated_at", cur.updated_at).select("id,updated_at"));
    if (!done.length) return changed();                                        // saved over there in the same moment
    if (rename) await q(ctx.db.from("content_topics").update({ title }).eq("id", t.id).select("id"));
    // The text as it was goes to its history. Its created_at is the new version's
    // time: that is how the console knows this version came from the site.
    const h0 = (await q(ctx.db.from("content_revisions").select("id,source,instruction,created_at").eq("draft_id", cur.id).order("created_at", { ascending: false }).limit(1)))[0];
    if (h0 && h0.source === "fourge" && h0.instruction === by && Date.parse(h0.created_at) === Date.parse(cur.updated_at) && ctx.now() - Date.parse(h0.created_at) < 36e5) await q(ctx.db.from("content_revisions").update({ created_at: done[0].updated_at }).eq("id", h0.id).select("id"));   // one sitting: keep the text from before it
    else await q(ctx.db.from("content_revisions").insert({ draft_id: cur.id, revision: cur.revision || 1, source: "fourge", instruction: by, body: cur.body, created_at: done[0].updated_at }).select("id"));
  }
  return out(200, { item: await item(), warnings: [...(t.status === "approved" ? warnings.blocking : []), ...warnings.warnings].slice(0, 3) });
}

// ── move ────────────────────────────────────────────────────────────────────
async function move(ctx, c, b) {
  if (paused(c)) return out(409, { error: "This campaign is paused, so its dates can't be changed." });
  const L = await load(ctx, c), now = ctx.now(), by = who(b.by), tid = String(b.topic_id || String(b.id || "").replace(/^topic:/, ""));
  let d = L.slots.find((x) => x.id === b.id) || L.slot.get(tid) || null;
  const t = d ? L.topic.get(d.topic_id) : L.topic.get(tid);
  if (!d && !t) return out(404, { error: "That piece isn't in this client's plan." });
  if (d && d.gbp_scheduled_at && Date.parse(d.delivered_at || 0) > now) return out(409, { error: "It's already scheduled in Google. Change its date there." });
  if (t ? isLive(L, t) : posted(d)) return out(409, { error: "It's already live, so its date can't move." });
  // a day keeps the time of day it had (15:00 UTC, morning in the US, when it had none)
  let at = b.at ? Date.parse(b.at) : NaN;
  if (!b.at && /^\d{4}-\d{2}-\d{2}$/.test(String(b.date || ""))) { const o = d && d.due_at ? new Date(d.due_at) : null; at = Date.parse(b.date + "T00:00:00Z") + (o ? o.getUTCHours() * 36e5 + o.getUTCMinutes() * 6e4 : 15 * 36e5); }
  if (isNaN(at)) return out(400, { error: "Which day?" });
  if (at < now - DAY) return out(400, { error: "Pick today or a later day." });
  const due = iso(at), from = d ? { due: d.due_at || null, month: d.month_offset || 1 } : { due: null, month: null };
  if (d) await q(ctx.db.from("deliverables").update({ due_at: due, ...(d.state === "tray" ? { state: "planned", month_offset: monthOf(c, at) } : {}), site_sync: { ...(d.site_sync || {}), state: "ok", at: iso(now), msg: `Moved in Fourge by ${by}.` } }).eq("id", d.id).select("id"));
  else {
    // written, but never on the calendar: it goes there as an extra (extras don't count toward the contract)
    const m = c.engagement_start_date ? monthOf(c, at) : 1, s = new Date((c.engagement_start_date || due.slice(0, 10)) + "T00:00:00Z"), cycle = iso(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + m - 1, 1)).slice(0, 10);
    const taken = new Set(L.slots.filter((x) => !x.cycle_month || x.cycle_month === cycle).map((x) => x.name)), label = `${KIND[t.kind] || "Content"} (extra)`; let name = `${label} — Month ${m}`;
    for (let k = 2; taken.has(name); k++) name = `${label} #${k} — Month ${m}`;
    d = (await q(ctx.db.from("deliverables").insert({ client_id: c.id, cycle_month: cycle, month_offset: m, seq: Math.max(0, ...L.slots.filter((x) => (x.month_offset || 1) === m).map((x) => x.seq || 1)) + 1, engine: "content", kind: t.kind, name, cadence: "Extra", cadence_type: "one_time", auto: false, extra: true, state: "ready", topic_id: t.id, due_at: due }).select("id")))[0];
  }
  await q(ctx.db.from("plan_changes").insert({ client_id: c.id, deliverable_id: d ? d.id : null, title: t ? oneLine(t.title, 300) : slotTitle(d), changed_by: null, from_due: from.due, to_due: due, from_month: from.month, to_month: from.month, site_result: `Moved in Fourge by ${by}` }).select("id"));
  return out(200, { due_at: due });
}

// ── approve ─────────────────────────────────────────────────────────────────
async function approve(ctx, c, b) {
  const L = await load(ctx, c), t = L.topic.get(String(b.topic_id || "")), dr = t && L.draft.get(t.id), by = who(b.by);
  if (!dr) return out(404, { error: "That piece isn't in this client's plan." });
  if (t.status !== "approved") {
    const cur = (await q(ctx.db.from("content_drafts").select("id,body,generated_body").eq("id", dr.id)))[0], text = String(cur.body || ""), gbp = t.kind === "gbp_post";
    const blocking = qaScan(text).blocking, n = splitDraft(text).body.trim().length;
    if (gbp && n > GBP_MAX) blocking.push(`A Google post holds ${GBP_MAX} characters. This one has ${n}.`);
    if (blocking.length) return out(422, { error: "It still has open questions.", blocking });
    const flat = (md) => md2html(md).replace(/\s+/g, " ").trim(), type = cur.generated_body != null && flat(cur.generated_body) !== flat(text) ? "modified" : "as_is";
    await q(ctx.db.from("content_drafts").update({ approved: true, approval_type: type }).eq("id", cur.id).select("id"));
    await q(ctx.db.from("content_topics").update({ status: "approved" }).eq("id", t.id).select("id"));
    t.status = "approved";
    if (c.trello_card_id) ctx.later(trello(ctx, c, `${type === "modified" ? "Modified & Approved" : "Approved As Is"} by ${by} in Fourge: “${t.title}” (${t.kind}).`));
  }
  return out(200, { item: t.kind === "gbp_post" ? null : (await build(ctx, c, L, [t.id], true))[0] || null });   // a Google post doesn't go on the website
}
const trello = (ctx, c, text) => ctx.fetch(`${ctx.url}/functions/v1/trello`, { method: "POST", headers: { "Authorization": `Bearer ${ctx.service}`, "Content-Type": "application/json" }, body: JSON.stringify({ action: "comment", client_id: c.id, text }), signal: AbortSignal.timeout(15000) }).then((r) => r.body && r.body.cancel()).catch(() => { /* best effort, as in the console */ });

// ── requests ────────────────────────────────────────────────────────────────
// From a site, with its key.
export async function fromSite(ctx, key, b) {
  if (!KEY.test(key)) return out(401, { error: "Missing or malformed site key." });
  const act = String(b.action || "");
  if (act === "register") return register(ctx, key, b);
  const c = best(await q(ctx.db.from("clients").select(CLIENT).eq("wp_api_key", key).limit(5)));
  if (!c || platformOf(c) !== "fourge") return out(401, { reason: "unknown_key", error: "This site isn't connected to the SEO platform." });
  if (act === "plan") return plan(ctx, c, b);
  if (act === "pieces") return out(200, { items: await build(ctx, c, await load(ctx, c), uuids(b.topic_ids), !!b.approved) });
  if (act === "save") return save(ctx, c, b);
  if (act === "move") return move(ctx, c, b);
  if (act === "approve") return approve(ctx, c, b);
  return out(400, { error: "Unknown action." });
}
// From the console (staff) or the server (service).
export async function fromStaff(ctx, b, service) {
  const act = String(b.action || "");
  if (act === "connect_all" && service) {
    // A client nobody has given a platform may be a Fourge site too: new ones are asked for three days, the rest once a day.
    const now = ctx.now(), first = new Date(now).getUTCHours() === 9;
    const rows = (await q(ctx.db.from("clients").select(CLIENT + ",wp_api_key").not("url", "is", null).limit(1000))).filter((c) => !paused(c) && (!c.wp_api_key || !c.wp_connected) && (platformOf(c) === "fourge" || (!platformOf(c) && !c.wp_api_key && (first || now - Date.parse(c.created_at || 0) < 3 * DAY))));
    const done = [];
    for (let i = 0; i < rows.length; i += 10) done.push(...await Promise.all(rows.slice(i, i + 10).map(async (c) => { const r = await connectOne(ctx, c).catch((e) => ({ connected: false, reason: String((e && e.message) || e).slice(0, 80) })); return { client: c.name, connected: r.connected, reason: r.reason }; })));
    return out(200, { asked: rows.length, connected: done.filter((x) => x.connected).length, results: done });
  }
  const c = UUID.test(String(b.client_id || "")) ? (await q(ctx.db.from("clients").select(CLIENT).eq("id", b.client_id).limit(1)))[0] : null;
  if (!c) return out(404, { error: "client not found" });
  if (act === "connect") return out(200, await connectOne(ctx, c, true));
  if (act === "items" && service) {
    // Pieces someone placed on the site by hand stay as they are: only what the
    // site itself reported live, and what hasn't gone out yet.
    const L = await load(ctx, c);
    return out(200, { items: await build(ctx, c, L, L.topics.filter((t) => L.event.has(t.id) || !isLive(L, t)).map((t) => t.id), true) });
  }
  return out(400, { error: "Unknown action." });
}
