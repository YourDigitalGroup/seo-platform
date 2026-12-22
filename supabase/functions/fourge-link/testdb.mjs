// An in-memory stand-in for the database client (the part of supabase-js that core.js uses), for test.mjs. It knows the
// live tables' columns and unique rules, so a query for a column that doesn't exist fails here too. Times come back the way
// PostgREST writes them: +00:00, without the fraction's trailing zeros.
import { randomUUID } from "node:crypto";
const COLS = {
  clients: "id partner_group_id name url market tier status intake setup suspended_at engagement_start_date contract_length_months contract_is_evergreen contract_end_date contract_end_on trello_card_id wp_connected wp_api_key created_at",
  packages: "id client_id created_at",
  deliverables: "id client_id cycle_month name engine cadence status asset_url month_offset kind seq state auto topic_id draft_id service_template_id cadence_type delivered_at delivered_by due_at site_sync extra gbp_scheduled_at",
  content_topics: "id package_id content_gap_id title target_keyword kind model status source created_at location link_target topic_approved_at topic_approved_by template_url",
  content_drafts: "id package_id topic_id deliverable_id kind title body model revision last_instruction edited_by approved created_at updated_at image_url image_alt generated_body approval_type approved_at preview_url preview_sent_at template_url",
  content_revisions: "id draft_id revision source instruction model body created_by created_at",
  plan_changes: "id client_id deliverable_id title changed_by changed_at from_due to_due from_month to_month site_result undone_at",
  site_pushes: "id client_id pushed_by pushed_at ok scheduled published applied skipped report error",
  wp_publish_events: "id client_id external_id topic_id title url post_type plugin_version published_at trello_status trello_detail created_at",
  notify_settings: "id enabled fallback_email console_url from_address",
  profiles: "id name email role trello_username",
};
const UNIQUE = { wp_publish_events: ["client_id", "external_id"], deliverables: ["client_id", "cycle_month", "name"] };
const TIME = /_at$/;
export const pgTime = (v) => {
  if (typeof v !== "string" || !/^\d{4}-\d\d-\d\dT/.test(v)) return v;
  const m = v.match(/^(.*?)(?:\.(\d+))?(Z|\+00:00)$/); if (!m) return v;
  const f = (m[2] || "").replace(/0+$/, ""); return m[1] + (f ? "." + f : "") + "+00:00";
};
const copy = (x) => x === undefined ? undefined : JSON.parse(JSON.stringify(x));
class Query {
  constructor(db, table) { this.db = db; this.t = table; this.w = []; this.op = "select"; this.cols = null; this.ord = []; this.max = 1000; if (!COLS[table]) throw new Error("no such table: " + table); }
  known(names) { const all = new Set(COLS[this.t].split(" ")); for (const n of names) if (!all.has(n.trim())) throw new Error(`column ${this.t}.${n.trim()} does not exist`); }
  select(c) { this.cols = c === "*" ? null : c.split(","); if (this.cols) this.known(this.cols); return this; }
  where(c, f) { this.known([c]); this.w.push(f); return this; }
  eq(c, v) { return this.where(c, (r) => r[c] != null && String(TIME.test(c) ? pgTime(r[c]) : r[c]) === String(TIME.test(c) ? pgTime(v) : v)); }
  neq(c, v) { return this.where(c, (r) => r[c] != null && String(r[c]) !== String(v)); }
  in(c, l) { return this.where(c, (r) => l.includes(r[c])); }
  is(c, v) { return this.where(c, (r) => (r[c] ?? null) === v); }
  not(c, _is, v) { return this.where(c, (r) => (r[c] ?? null) !== v); }
  order(c, o) { this.known([c]); this.ord.push([c, !o || o.ascending !== false]); return this; }
  limit(n) { this.max = n; return this; }
  maybeSingle() { this.one = "maybe"; return this; }
  single() { this.one = "must"; return this; }
  insert(row) { this.op = "insert"; this.known(Object.keys(row)); this.row = row; return this; }
  update(p) { this.op = "update"; this.known(Object.keys(p)); this.row = p; return this; }
  run() {
    const rows = (this.db.tables[this.t] = this.db.tables[this.t] || []); let hit;
    this.db.log.push([this.op, this.t]);
    if (this.op === "insert") {
      const u = UNIQUE[this.t], r = { id: randomUUID(), ...copy(this.row) };
      if (u && rows.some((x) => u.every((k) => (x[k] ?? null) === (r[k] ?? null)))) return { data: null, error: { message: `duplicate key value violates unique constraint "${this.t}_${u.join("_")}_key"` } };
      rows.push(r); hit = [r];
    } else {
      hit = rows.filter((r) => this.w.every((f) => f(r)));
      if (this.op === "update") hit.forEach((r) => Object.assign(r, copy(this.row)));
    }
    if (this.op !== "select" && !this.cols) return { data: null, error: null };
    let o = hit.slice(); for (const [c, up] of this.ord.slice().reverse()) o.sort((a, b) => (a[c] < b[c] ? -1 : a[c] > b[c] ? 1 : 0) * (up ? 1 : -1));
    const all = COLS[this.t].split(" ");
    o = o.slice(0, Math.min(this.max, 1000)).map((r) => Object.fromEntries((this.cols || all).map((c) => { c = c.trim(); const v = r[c] ?? null; return [c, TIME.test(c) ? pgTime(v) : copy(v)]; })));
    if (this.one) return o.length === 1 ? { data: o[0], error: null } : { data: null, error: o.length || this.one === "must" ? { message: `${o.length} rows` } : null };
    return { data: o, error: null };
  }
  then(ok, no) { let r; try { r = this.run(); } catch (e) { r = { data: null, error: { message: e.message } }; } return Promise.resolve(r).then(ok, no); }
}
export function testDb(tables = {}) { const db = { tables, log: [], from: (t) => new Query(db, t) }; return db; }
