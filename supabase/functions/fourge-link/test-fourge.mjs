// The two sides together: Fourge's own connection suite (tests/api/seo_link.php in FoundryCMS), which runs a real copy of a
// Fourge site, with this function answering instead of the suite's stand-in for it.
//   SL_PLATFORM=/path/to/this/file php tests/api/seo_link.php        (in FoundryCMS)
// The suite keeps the platform's state in a JSON file and changes it between requests; for each request that state is turned
// into database tables (testdb.mjs), core.js answers from them, and what it wrote goes back into the file.
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fromSite } from "./core.js";
import { splitDraft } from "./draft.js";
import { pgTime, testDb } from "./testdb.mjs";

const FILE = process.env.SP_STATE, PORT = +process.env.SP_PORT;
const read = () => existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8") || "{}") : {}, write = (s) => writeFileSync(FILE, JSON.stringify(s));
const uuid = (s) => { const h = createHash("sha1").update(s).digest("hex"); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`; };
const START = new Date(Date.now() - 40 * 864e5).toISOString().slice(0, 10), PAGE = ["landing", "service", "pillar"];
const header = (t) => [["SLUG", t.slug], ["TITLE TAG", t.seo_title], ["META DESCRIPTION", t.seo_description], ["H1", t.title]].filter((x) => x[1]).map((x) => x.join(": ")).join("\n") + "\n\n";

function tables(S, ids) {
  const db = { clients: [], packages: [], content_topics: [], content_drafts: [], deliverables: [], wp_publish_events: [], site_pushes: [], content_revisions: [], plan_changes: [], notify_settings: [] };
  const own = new Set([...Object.keys(S.clients || {}), ...Object.values(S.topics || {}).map((t) => t.client || "c1")]);
  for (const c of own) {
    const x = (S.clients || {})[c]; ids[uuid(c)] = c; db.packages.push({ id: uuid("p" + c), client_id: uuid(c) });
    if (x) db.clients.push({ id: uuid(c), name: x.name, url: x.url, status: "active", tier: "pro", intake: { site_platform: "fourge" }, setup: { tlp_mode: "drip" }, engagement_start_date: START, contract_length_months: 6, contract_is_evergreen: false, wp_api_key: x.key || null, wp_connected: !!x.key, created_at: START + "T00:00:00Z" });
  }
  for (const [k, t] of Object.entries(S.topics || {})) {
    const id = uuid(k), c = t.client || "c1", live = t.status === "live", ok = (live || t.status === "approved") && !t.pend; ids[id] = k; ids[uuid("d-" + k)] = "d-" + k;
    db.content_topics.push({ id, package_id: uuid("p" + c), title: t.title, target_keyword: t.keyword || "", kind: t.kind, status: ok ? "approved" : "drafted", link_target: null, location: null, created_at: START + "T00:00:00Z" });
    db.content_drafts.push({ id: uuid("dr" + k), package_id: uuid("p" + c), topic_id: id, title: t.title, body: header(t) + t.md + ((t.qa || []).length ? "\n\n" + t.qa.join("\n\n") : ""), revision: 1, approved: ok, generated_body: null, approval_type: null, updated_at: t.rev, created_at: START + "T00:00:00Z" });
    db.deliverables.push({ id: uuid("d-" + k), client_id: uuid(c), cycle_month: START, name: k + " — Month 1", engine: "content", kind: t.kind, state: live ? "delivered" : "ready", month_offset: t.month || 1, seq: 1, topic_id: id, due_at: t.due || null, extra: false });
    if (live) db.wp_publish_events.push({ id: uuid("e" + k), client_id: uuid(c), external_id: id, topic_id: id, url: t.url || null, published_at: new Date(Date.now() - 6e4).toISOString() });
    if (t.synced) db.site_pushes.push({ id: uuid("s" + k), client_id: uuid(c), ok: true, pushed_at: t.rev });
  }
  return db;
}
function back(S, db, ids) {
  for (const c of db.clients) { const x = S.clients[ids[c.id]]; if (c.wp_api_key) x.key = c.wp_api_key; }
  for (const t of db.content_topics) {
    const x = S.topics[ids[t.id]], dr = db.content_drafts.find((d) => d.topic_id === t.id), slot = db.deliverables.find((d) => d.topic_id === t.id), h = splitDraft(dr.body), was = pgTime(x.rev), ev = db.wp_publish_events.find((e) => e.topic_id === t.id);
    if (pgTime(dr.updated_at) !== was) { x.rev = pgTime(dr.updated_at); x.md = h.body; x.title = h.h1; for (const [k, v] of [["slug", h.slug], ["seo_title", h.seo_title], ["seo_description", h.seo_desc]]) if (v) x[k] = v; x.saves = (x.saves || 0) + 1; }
    if (slot.due_at) x.due = pgTime(slot.due_at);
    if (t.status === "approved") delete x.pend;
    x.status = ev || slot.state === "delivered" ? "live" : t.status;
  }
}
let turn = Promise.resolve();
createServer((req, res) => {
  let raw = ""; req.on("data", (x) => (raw += x)); req.on("end", () => {
    const fn = req.url.replace(/^\/|\?.*$/g, ""), b = JSON.parse(raw || "{}"), key = (req.headers.authorization || "").replace(/^Bearer\s+/i, ""), send = (code, x) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(x)); };
    const answer = async () => {
      let S = read(); (S.log = S.log || []).push({ fn, action: b.action || "", key: !!key, body: b }); write(S);
      if (S.down) return send(503, { error: "The platform is down for the test." });
      const mine = Object.keys(S.clients || {}).find((k) => S.clients[k].key === key);
      if (fn === "wp-events") { if (!mine) return send(401, { error: "unknown" }); (S.published = S.published || []).push(b); const t = S.topics[b.external_id]; if (t) { t.status = "live"; t.url = b.url; } write(S); return send(200, { ok: true, trello: "no_card" }); }
      const ids = {}, db = testDb(tables(S, ids)), names = Object.entries(ids).sort((x, y) => y[1].length - x[1].length);
      let body = JSON.stringify(b); for (const [u, n] of names) body = body.split(JSON.stringify(n)).join(JSON.stringify(u));
      const ctx = { db, now: () => Date.now(), later: () => {}, url: "", service: "", allowLocal: true, fetch: (u, o) => fetch(u, o) };
      let r; try { r = await fromSite(ctx, key, JSON.parse(body)); } catch (e) { console.error(e); r = { status: 500, body: { ok: false, error: String(e.message) } }; }
      S = read(); back(S, db.tables, ids);
      const t = S.topics && S.topics[b.topic_id];
      if (t && r.status === 200) { if (b.action === "save") t.by = b.by; if (b.action === "move") t.moved_by = b.by; if (b.action === "approve") t.approved_by = b.by; }
      write(S);
      let text = JSON.stringify(r.body); for (const [u, n] of names) text = text.split(u).join(n);
      send(r.status, JSON.parse(text));
    };
    // one at a time, except register: the site is called back while it waits, and may ask something itself
    if (b.action === "register") answer(); else turn = turn.then(answer, answer);
  });
}).listen(PORT, "127.0.0.1");
