// ============================================================================
//  reputation: review monitoring from the client's Google Business Profile.
// ----------------------------------------------------------------------------
//  Reads the listing through the Google Places API (New): rating, review
//  count and the latest reviews Google returns (up to five). Each check is a
//  reputation_snapshots row; each review ever seen is a reputation_reviews
//  row, so new reviews and low ratings can be flagged. Runs daily (pg_cron
//  seop-daily-reputation) and on demand from the console.
//
//  The listing is found by text search on the client's name + market and
//  pinned (clients.gbp_place_id) when its website is the client's domain;
//  otherwise staff pick it from the search results on the Reputation panel.
//
//  Local Incite (our review-management vendor, a white label of Online
//  Review Manager) is the second source: every review site it watches
//  (Google, Facebook, Yelp and more), lifetime rating and count, and response
//  backlog. Each client is linked to its Local Incite location
//  (clients.local_incite_location_id): automatically when the names match
//  exactly, otherwise picked on the Reputation panel.
//
//  Actions (POST { action, ... }):
//    overview                         any staff   every active client, latest numbers + alerts
//    get        { client_id }         any staff   latest snapshot, 30-day change, recent reviews
//    search     { client_id, query? } SA / AM     candidate listings to pin
//    set_place  { client_id, place_id|null }  SA / AM  pin (or unpin) the listing, then check it
//    collect    { client_id }         any staff   check now
//    collect_all                      SA/service  daily run over every active client (background)
//    li_locations { client_id? }      SA / AM     Local Incite locations (+ suggested match)
//    set_li_location { client_id, location_id|null }  SA / AM  link (or unlink), then check
//    li_backfill  { client_id?, months? }  SA/service  rebuild reputation_monthly for the
//                                     last N months (default 12) from review history
//
//  reputation_monthly (Looker: looker_reputation_monthly / _sites / _reviews)
//  holds the report's Reputation Monitoring pages per client per month:
//  lifetime total + rating, the month's reviews + rating, the same per review
//  site, and the 12-month star breakdown. The daily run writes the current
//  month and, during the first five days of a month, re-finalizes the last.
//  Keys: GOOGLE_PLACES_API_KEY, LOCAL_INCITE_API_KEY (Team & access → API keys).
// ============================================================================
import { createClient } from "npm:@supabase/supabase-js@2";

// ── Platform keys (Team & access → API keys). A key entered in the console is
// kept in Supabase Vault and wins; otherwise the function secret is used.
// Cached for a minute so a rotation reaches running workers quickly.
const _keys = new Map<string, { v: string; at: number }>();
async function platformKey(name: string): Promise<string> {
  const hit = _keys.get(name);
  if (hit && Date.now() - hit.at < 60_000) return hit.v;
  let v = "";
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const { data } = await admin.rpc("platform_key", { p_name: name });
    if (typeof data === "string") v = data;
  } catch { /* Vault lookup unavailable: fall back to the function secret */ }
  v = v || Deno.env.get(name) || "";
  _keys.set(name, { v, at: Date.now() });
  return v;
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

const VERSION = "1.4.0";
const PLACES = "https://places.googleapis.com/v1";
const DETAIL_FIELDS = "id,displayName,formattedAddress,rating,userRatingCount,reviews,googleMapsUri,websiteUri,businessStatus";
const SEARCH_FIELDS = "places.id,places.displayName,places.formattedAddress,places.rating,places.userRatingCount,places.websiteUri,places.googleMapsUri";

async function gateCaller(req: Request, roles?: string[]): Promise<{ userId: string | null; role: string } | Response> {
  const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!tok) return json({ error: "sign in required" }, 401);
  if (svc && tok === svc) return { userId: null, role: "service" };
  // pg_cron sends the Vault copy of the service key (a legacy JWT, which the
  // gateway's verify_jwt has already checked) — trust its role claim.
  try {
    const part = tok.split(".")[1] || "";
    const claims = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=")));
    if (claims?.role === "service_role") return { userId: null, role: "service" };
  } catch { /* not a JWT */ }
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, svc, { auth: { persistSession: false } });
  const { data } = await admin.auth.getUser(tok);
  if (!data?.user) return json({ error: "sign in required" }, 401);
  const { data: prof } = await admin.from("profiles").select("role").eq("id", data.user.id).maybeSingle();
  if (!prof) return json({ error: "staff only — this account has no staff profile" }, 403);
  if (roles && !roles.includes(String(prof.role))) return json({ error: "your role can't do this" }, 403);
  return { userId: data.user.id, role: String(prof.role) };
}

const rootOf = (u: string) => String(u || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[/?#].*$/, "");
const norm = (s: unknown) => String(s || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").replace(/\b(llc|inc|co|company|the)\b/g, " ").replace(/\s+/g, " ").trim();

async function places(path: string, mask: string, body?: unknown) {
  const key = await platformKey("GOOGLE_PLACES_API_KEY");
  if (!key) throw new Error("no Google Places key — add it in Team & access → API keys");
  const r = await fetch(`${PLACES}/${path}`, {
    method: body ? "POST" : "GET",
    headers: { "X-Goog-Api-Key": key, "X-Goog-FieldMask": mask, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const txt = await r.text();
  let j: any = null; try { j = JSON.parse(txt); } catch { /* non-JSON */ }
  if (!r.ok) {
    const msg = String(j?.error?.message || txt).slice(0, 200);
    throw new Error(`Google Places ${r.status}: ${msg}${r.status === 403 ? " (enable Places API (New) for this key)" : ""}`);
  }
  return j;
}

// ── GBP link → listing. The intake's Business Profile link already identifies
// the listing: Maps URLs carry the place id (ChIJ…) or the CID
// (…!1s0x…:0x<CID hex>, ?cid=, ludocid=), and short links (maps.app.goo.gl,
// g.page, goo.gl/maps, share.google) redirect to one. Places API (New) has no
// CID lookup, but every result's googleMapsUri is "…?cid=<CID>", so a text
// search near the link's coordinates plus an exact CID match pins the right
// listing with certainty — no guessing from the business name + market.
async function gbpPlaceFromLink(link: string, fallbackName: string, apiKey: string): Promise<{ placeId: string; how: string } | null> {
  let u = String(link || "").trim(); if (!u) return null;
  if (!/^https?:\/\//i.test(u)) u = "https://" + u;
  const dec = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
  const direct = (s: string) => (s.match(/(?:place_id[:=]|query_place_id=|placeid=|!1s|!19s)(ChIJ[0-9A-Za-z_-]{10,})/) || s.match(/\b(ChIJ[0-9A-Za-z_-]{20,})/) || [])[1] || "";
  let full = dec(u);
  let pid = direct(full); if (pid) return { placeId: pid, how: "place id in the GBP link" };
  // Follow only SHORT links (they redirect to the Maps URL). Never scrape a
  // Google search page: it lists other businesses' Maps links too.
  if (/^https?:\/\/(maps\.app\.goo\.gl|goo\.gl|g\.page|share\.google|g\.co)\//i.test(u)) {
    try {
      let cur = u;
      for (let i = 0; i < 6; i++) {
        const r = await fetch(cur, { redirect: "manual", headers: { "User-Agent": "Mozilla/5.0 (compatible; 44i-audit/1.0)" }, signal: AbortSignal.timeout(8000) });
        const loc = r.headers.get("location");
        if (r.status >= 300 && r.status < 400 && loc) { cur = new URL(loc, cur).toString(); continue; }
        if (r.ok) {   // some share pages redirect in HTML/JS — take the Maps URL out of the page
          const html = await r.text();
          const m = html.match(/https:\/\/(?:www\.)?google\.[a-z.]+\/maps[^"'\s<>\\]+/i) || html.match(/https:\/\/maps\.google\.[a-z.]+\/[^"'\s<>\\]*cid=\d+[^"'\s<>\\]*/i);
          if (m) cur = m[0].replace(/&amp;/g, "&");
        }
        break;
      }
      full = dec(cur);
    } catch { /* link unreachable — fall through */ }
    pid = direct(full); if (pid) return { placeId: pid, how: "place id in the GBP link" };
  }
  // Google SEARCH links to a Business Profile (google.com/search?q=…&stick=…)
  // carry the listing in `stick`: base64url → gzip → a small protobuf whose
  // text includes "0x<feature>:0x<CID hex>" and the business name.
  let stickHex = "";
  const stick = (full.match(/[?&]stick=([A-Za-z0-9_-]+)/) || [])[1];
  if (stick) {
    try {
      const b64 = stick.replace(/-/g, "+").replace(/_/g, "/");
      const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
      const gz = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      const raw = new Uint8Array(await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
      stickHex = (new TextDecoder("latin1").decode(raw).match(/0x[0-9a-f]+:0x([0-9a-f]+)/i) || [])[1] || "";
    } catch { /* not a listing stick */ }
  }
  const hex = (full.match(/!1s0x[0-9a-f]+:0x([0-9a-f]+)/i) || full.match(/[?&]ftid=0x[0-9a-f]+:0x([0-9a-f]+)/i) || [])[1] || stickHex;
  const cid = hex ? BigInt("0x" + hex).toString() : ((full.match(/[?&](?:cid|ludocid)=(\d{6,})/) || [])[1] || "");
  if (!cid) return null;
  const name = dec(((full.match(/\/maps\/place\/([^/@?]+)/) || full.match(/\/search\?(?:[^#]*&)?q=([^&#]+)/) || [])[1] || "").replace(/\+/g, " ")).trim() || fallbackName;
  if (!name) return null;
  const ll = full.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || full.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  const body: any = { textQuery: name, pageSize: 10 };
  if (ll) body.locationBias = { circle: { center: { latitude: Number(ll[1]), longitude: Number(ll[2]) }, radius: 5000 } };
  const r = await fetch("https://places.googleapis.com/v1/places:searchText", { method: "POST",
    headers: { "X-Goog-Api-Key": apiKey, "X-Goog-FieldMask": "places.id,places.googleMapsUri", "Content-Type": "application/json" },
    body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  if (!r.ok) return null;
  const cands: any[] = (await r.json())?.places || [];
  const hit = cands.find((p: any) => (String(p.googleMapsUri || "").match(/[?&]cid=(\d+)/) || [])[1] === cid);
  return hit?.id ? { placeId: String(hit.id), how: "listing ID (CID) in the GBP link" } : null;
}
// A market can be a list of cities ("Nashville / Murfreesboro / Chicago …");
// a Places text search wants one place.
const firstMarket = (m: unknown) => String(m || "").split(/\s*(?:\/|;|\||·)\s*/)[0].trim();

async function searchListings(query: string) {
  const res = await places("places:searchText", SEARCH_FIELDS, { textQuery: query, pageSize: 8 });
  return (res?.places || []).map((p: any) => ({
    place_id: p.id, name: p.displayName?.text || "", address: p.formattedAddress || "",
    rating: p.rating ?? null, review_count: p.userRatingCount ?? null, website: p.websiteUri || null, maps_url: p.googleMapsUri || null,
  }));
}

// ── Local Incite (Online Review Manager API v1; the agency key is a query or
// form parameter). getreviews must send mark_review_retrieve=N, or the API
// marks the reviews as retrieved and stops returning them.
const LI = "https://api.online-review-manager.com/v1";
async function li(path: string, params: Record<string, string> = {}, form = false) {
  const key = await platformKey("LOCAL_INCITE_API_KEY");
  if (!key) throw new Error("no Local Incite key — add it in Team & access → API keys");
  let r!: Response;
  // The API rate-limits per key (429 "Too Many Attempts"): wait and retry.
  for (let attempt = 0; attempt < 5; attempt++) {
    if (form) {
      const fd = new FormData(); fd.set("api_key", key);
      for (const [k, v] of Object.entries(params)) fd.set(k, v);
      r = await fetch(`${LI}/${path}`, { method: "POST", body: fd, headers: { Accept: "application/json" }, signal: AbortSignal.timeout(30_000) });
    } else {
      const u = new URL(`${LI}/${path}`); u.searchParams.set("api_key", key);
      for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
      r = await fetch(u, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(30_000) });
    }
    if (r.status !== 429 || attempt === 4) break;
    await r.body?.cancel();
    const wait = Number(r.headers.get("retry-after")) || 5 * 2 ** attempt;
    await new Promise((res) => setTimeout(res, Math.min(60, wait) * 1000));
  }
  const txt = await r.text();
  let j: any = null; try { j = JSON.parse(txt); } catch { /* non-JSON */ }
  if (!r.ok || j?.status === "error") throw new Error(`Local Incite ${r.status}: ${String(j?.message || txt).slice(0, 200)}`);
  return j;
}
async function liLocations() {
  const j = await li("getlocations");
  return (j?.message?.locations || []).map((l: any) => {
    const full = String(l.location_name || ""), city = String(l.city || "");
    return { location_id: String(l.location_id || ""), store_id: String(l.store_id || ""), full_name: full,
      name: city && full.endsWith(` - ${city}`) ? full.slice(0, -(city.length + 3)) : full,
      address: [l.address, city].map((x: unknown) => String(x || "").trim()).filter(Boolean).join(", "),
      city, state: String(l.state || ""), url: String(l.location_url || ""), enabled: l.locationStatus !== "disable" };
  }).filter((l: any) => l.location_id);
}
// Lifetime stats for every location (or one), keyed by store_id.
async function liStats(locationId?: string) {
  const j = await li("reports/reviews/stats", locationId ? { location_id: locationId } : {}, true);
  const m = new Map<string, any>();
  for (const st of j?.stores || []) m.set(String(st?.details?.store_id ?? ""), st);
  return m;
}
const siteName = (s: unknown) => {
  const t = String(s || "").toLowerCase();
  return t.includes("google") ? "Google" : t.includes("facebook") ? "Facebook" : t.includes("yelp") ? "Yelp"
    : t.includes("bbb") || t.includes("better business") ? "BBB" : t ? String(s).replace(/^www\./i, "") : "Other";
};
// Exact name (or website) match only; anything looser is offered, not linked.
function liMatch(c: any, locs: any[]) {
  const n = norm(c.name), root = rootOf(c.url);
  const exact = locs.filter((l) => (root && l.url && rootOf(l.url) === root) || (n && norm(l.name) === n));
  if (exact.length === 1) return { loc: exact[0], sure: true };
  const loose = locs.filter((l) => { const m = norm(l.name); return n.length >= 5 && m.length >= 5 && (m.includes(n) || n.includes(m)); });
  return loose.length === 1 ? { loc: loose[0], sure: false } : null;
}
const num = (v: unknown) => v === "" || v == null || isNaN(Number(v)) ? null : Number(v);
const avgRating = (rs: any[]) => { const r = rs.filter((x) => x.rating != null); return r.length ? Math.round(r.reduce((a, x) => a + x.rating, 0) / r.length * 100) / 100 : null; };
const monthStart = (d: Date, add = 0) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + add, 1));
const ymd = (d: Date) => d.toISOString().slice(0, 10);

// Every review for a location since `since` (pages of 100, newest first).
async function liReviews(locationId: string, since: Date) {
  const out: any[] = [];
  for (let page = 1; page <= 30; page++) {
    const rv = await li("getreviews", { location_id: locationId, start_date: ymd(since), end_date: ymd(new Date(Date.now() + 86400000)),
      review_count: "100", page: String(page), sequence: "desc", mark_review_retrieve: "N" });
    const m = rv?.message || {};
    for (const r of m.reviews || []) {
      const link = String(r.link || ""), dir = String(r.directory_url || "");
      out.push({ review_id: String(r.review_id ?? ""), site: siteName(r.review_site),
        rating: r.rating === "" || r.rating == null ? null : Number(r.rating),
        author: r.reviewer || null, text: r.message || "",
        published_at: r.review_date ? new Date(String(r.review_date).replace(" ", "T") + "Z").toISOString() : null,
        review_url: /^https?:/i.test(link) ? link : dir || (link ? `https://${link}` : null) });
    }
    if (!m.last_page || page >= Number(m.last_page)) break;
  }
  return out.filter((r) => r.review_id);
}
// Lifetime / last-N-days review statistics, overall and by site.
async function liReviewStats(locationId: string, days: number) {
  const j = await li("kpis/review_statistics", { location_id: locationId, days: String(days) });
  return j?.statistics?.ReviewResponseStatistics || {};
}

// 12-month star breakdown counted from stored reviews: Local Incite's own
// reviews when this client has any, else the ones pulled from Google.
async function starsFromStored(supa: any, clientId: string, from: Date, end: Date) {
  const { count: li } = await supa.from("reputation_reviews").select("review_id", { count: "exact", head: true })
    .eq("client_id", clientId).eq("source", "local_incite");
  const { data } = await supa.from("reputation_reviews").select("rating").eq("client_id", clientId)
    .eq("source", (li || 0) > 0 ? "local_incite" : "google")
    .gte("published_at", from.toISOString()).lt("published_at", end.toISOString()).limit(5000);
  const rows = data || [];
  return Object.fromEntries([1, 2, 3, 4, 5].map((n) => [String(n), rows.filter((r: any) => Number(r.rating) === n).length]));
}

// reputation_monthly rows for `months` (first days), from the lifetime
// statistics (as of now) minus the reviews published after each month ended.
// `reviews` must cover every month asked for, through today.
async function saveMonthly(supa: any, clientId: string, loc: any, reviews: any[], since: Date, life: any, year: any, months: Date[]) {
  const now = new Date();
  const lifeTotal = num(life.reviewStatistics?.total_reviews) ?? 0, lifeAvg = num(life.reviewStatistics?.avgReviewRating);
  const lifeSites = (Object.values(life.reviewResponseBySite || {}) as any[]).map((x) => ({ site: siteName(x.name), total: num(x.review_count) ?? 0, avg: num(x.avgRating) }));
  // Lifetime star breakdown (every review, not just the last 12 months):
  // Local Incite's lifetime figure as of now, minus the reviews published
  // after each report month ended. Null when Local Incite doesn't give one.
  const lifeStars = life.allReviewStats && typeof life.allReviewStats === "object" ? life.allReviewStats : null;
  const starsAllAsOf = (later: any[]) => {
    if (!lifeStars) return null;
    return Object.fromEntries([1, 2, 3, 4, 5].map((n) => [String(n),
      Math.max(0, (num(lifeStars[String(n)]) ?? 0) - later.filter((r) => r.rating === n).length)]));
  };
  const asOf = (total: number, avg: number | null, later: any[]) => {
    const rated = later.filter((r) => r.rating != null);
    const t = Math.max(0, total - later.length), tr = total - rated.length;
    const rating = avg == null || tr <= 0 ? null : Math.round(((avg * total - rated.reduce((a, r) => a + r.rating, 0)) / tr) * 100) / 100;
    return { total: t, rating: rating == null ? null : Math.min(5, Math.max(0, rating)) };
  };
  const rows = await Promise.all(months.map(async (m) => {
    const end = monthStart(m, 1), isCurrent = end > now;
    const inMonth = reviews.filter((r) => r.published_at && new Date(r.published_at) >= m && new Date(r.published_at) < end);
    const later = isCurrent ? [] : reviews.filter((r) => r.published_at && new Date(r.published_at) >= end);
    const overall = asOf(lifeTotal, lifeAvg, later);
    const names = [...new Set([...lifeSites.map((x) => x.site), ...inMonth.map((r) => r.site)])];
    const sites = names.map((name) => {
      const L = lifeSites.find((x) => x.site === name), P = inMonth.filter((r) => r.site === name);
      const a = asOf(L?.total ?? 0, L?.avg ?? null, later.filter((r) => r.site === name));
      return { site: name, total_reviews: a.total, rating: a.rating, period_reviews: P.length, period_rating: avgRating(P) };
    }).filter((x) => x.total_reviews || x.period_reviews).sort((a, b) => b.total_reviews - a.total_reviews);
    // Star breakdown for the 12 months to the month's end: the API's own figure
    // for the current / just-closed month, otherwise counted from the reviews.
    let stars: any = null;
    const from = monthStart(m, -11);
    if (isCurrent || monthStart(now, -1).getTime() === m.getTime()) stars = year.allReviewStats || null;
    else if (since <= from) {
      const win = reviews.filter((r) => r.published_at && new Date(r.published_at) >= from && new Date(r.published_at) < end);
      stars = Object.fromEntries([1, 2, 3, 4, 5].map((n) => [String(n), win.filter((r) => r.rating === n).length]));
    }
    // Local Incite leaves the breakdown out when the location had no reviews
    // in the window, and a daily run only fetches the last month or two of
    // reviews. Count from the stored review history instead of leaving it
    // null (Looker showed star_count as null).
    if (!stars) stars = await starsFromStored(supa, clientId, from, end);
    return { client_id: clientId, month: ymd(m), source: "local_incite", location_name: loc.full_name, location_address: loc.address || null,
      total_reviews: overall.total, overall_rating: overall.rating, period_reviews: inMonth.length, period_rating: avgRating(inMonth),
      sites, stars_12m: stars, stars_all: starsAllAsOf(later), captured_at: now.toISOString() };
  }));
  if (rows.length) {
    const { error } = await supa.from("reputation_monthly").upsert(rows, { onConflict: "client_id,month,source" });
    if (error) throw new Error(`saving monthly reputation: ${error.message}`);
  }
  return rows.length;
}

type LiCtx = { locs?: any[]; stats?: Map<string, any>; backfillMonths?: number };
async function collectLocalIncite(supa: any, c: any, ctx: LiCtx = {}) {
  const row: any = { client_id: c.id, source: "local_incite", place_id: c.local_incite_location_id };
  try {
    const locs = ctx.locs || await liLocations();
    const loc = locs.find((l: any) => l.location_id === c.local_incite_location_id);
    if (!loc) throw new Error("the linked Local Incite location wasn't found — pick it again on the Reputation panel");
    const st = ctx.stats?.get(loc.store_id) || [...(await liStats(loc.location_id)).values()][0];
    // Reviews from the start of last month (the report month while it's being
    // finalized, plus the current month), and the 45-day site counts.
    const now = new Date(), backfill = Math.max(1, Math.min(24, ctx.backfillMonths || 0));
    const since = monthStart(now, ctx.backfillMonths ? -(backfill + 11) : -1);
    const reviews = await liReviews(loc.location_id, since);
    const ag = st?.aggregate || {}, av = st?.average || {}, rt = st?.rating || {};
    const sites: Record<string, number> = {};
    for (const r of reviews) if (r.published_at && Date.now() - new Date(r.published_at).getTime() < 45 * 86400000) sites[r.site] = (sites[r.site] || 0) + 1;
    Object.assign(row, { listing_name: loc.full_name, rating: num(av.avg_rating) == null ? null : Math.round(num(av.avg_rating)! * 100) / 100,
      review_count: num(ag.total_reviews), reviews: reviews.slice(0, 10).map(({ text, ...r }: any) => ({ ...r, text: String(text).slice(0, 600) })),
      stats: { awaiting_response: num(ag.reviews_no_responses), negative_unanswered: num(ag.negative_reviews_no_responses),
        responses: num(ag.total_responses), avg_response_days: num(av.avg_response_time_in_days), flagged: num(ag.total_flagged_reviews),
        stars: [1, 2, 3, 4, 5].map((n) => num(rt[`total_rating_${n}`]) ?? 0), sites_45d: sites } });
    if (!st) row.error = "Local Incite has no review stats for this location yet";
    if (reviews.length) {
      for (let i = 0; i < reviews.length; i += 500) {
        await supa.from("reputation_reviews").upsert(reviews.slice(i, i + 500).map((r: any) => ({
          client_id: c.id, source: "local_incite", review_id: r.review_id, site: r.site, rating: r.rating, author: r.author,
          text: r.text, published_at: r.published_at, review_url: r.review_url, location_name: loc.full_name, location_address: loc.address || null,
        })), { onConflict: "client_id,source,review_id" });
      }
    }
    // Report months: the current month, the last one while it settles (first
    // five days), or the last N months on a backfill.
    const months = ctx.backfillMonths ? Array.from({ length: backfill + 1 }, (_, i) => monthStart(now, -i))
      : now.getUTCDate() <= 5 ? [monthStart(now), monthStart(now, -1)] : [monthStart(now)];
    const life = await liReviewStats(loc.location_id, 36500), year = await liReviewStats(loc.location_id, 365);
    await saveMonthly(supa, c.id, loc, reviews, since, life, year, months);
  } catch (e) {
    row.error = String((e as any)?.message || e).slice(0, 400);
  }
  const { data, error } = await supa.from("reputation_snapshots").insert(row).select("id, captured_at").single();
  if (error) throw new Error(`saving snapshot: ${error.message}`);
  return { ...row, id: data.id, captured_at: data.captured_at };
}

async function collectClient(supa: any, clientId: string) {
  const { data: c } = await supa.from("clients").select("id, name, url, market, gbp_place_id, intake").eq("id", clientId).maybeSingle();
  if (!c) throw new Error("client not found");
  const root = rootOf(c.url);
  const row: any = { client_id: clientId, source: "google" };
  try {
    let placeId = String(c.gbp_place_id || "");
    // The intake's GBP link identifies the listing exactly — pin from it first.
    if (!placeId && c.intake?.gbp) {
      const key = await platformKey("GOOGLE_PLACES_API_KEY");
      const viaLink = key ? await gbpPlaceFromLink(String(c.intake.gbp), c.name || "", key).catch(() => null) : null;
      if (viaLink) { placeId = viaLink.placeId; await supa.from("clients").update({ gbp_place_id: placeId }).eq("id", clientId); }
    }
    if (!placeId) {
      const cands = await searchListings(`${c.name || root} ${firstMarket(c.market)}`.trim());
      const bySite = cands.find((p: any) => root && rootOf(p.website || "") === root);
      const byName = cands.find((p: any) => norm(p.name) && (norm(p.name) === norm(c.name) || norm(p.name).includes(norm(c.name)) || norm(c.name).includes(norm(p.name))));
      const pick = bySite || byName;
      if (!pick) throw new Error("no Google listing matched this client — pin it on the Reputation panel");
      placeId = pick.place_id;
      if (bySite) await supa.from("clients").update({ gbp_place_id: placeId }).eq("id", clientId);
    }
    const p = await places(`places/${encodeURIComponent(placeId)}?languageCode=en`, DETAIL_FIELDS);
    const reviews = (p.reviews || []).map((r: any) => ({
      review_id: String(r.name || ""), rating: r.rating ?? null,
      author: r.authorAttribution?.displayName || null, text: r.text?.text || r.originalText?.text || "",
      published_at: r.publishTime || null, relative: r.relativePublishTimeDescription || null,
      review_url: r.googleMapsUri || null,
    })).filter((r: any) => r.review_id);
    Object.assign(row, { place_id: p.id || placeId, listing_name: p.displayName?.text || null, listing_url: p.googleMapsUri || null,
      rating: p.rating ?? null, review_count: p.userRatingCount ?? 0, reviews });
    if (p.businessStatus && p.businessStatus !== "OPERATIONAL") row.error = `Listing status on Google: ${p.businessStatus}`;
    if (reviews.length) {
      await supa.from("reputation_reviews").upsert(reviews.map((r: any) => ({
        client_id: clientId, source: "google", review_id: r.review_id, rating: r.rating, author: r.author,
        text: r.text, published_at: r.published_at, review_url: r.review_url,
      })), { onConflict: "client_id,source,review_id", ignoreDuplicates: true });
    }
  } catch (e) {
    row.error = String((e as any)?.message || e).slice(0, 400);
  }
  const { data, error } = await supa.from("reputation_snapshots").insert(row).select("id, captured_at").single();
  if (error) throw new Error(`saving snapshot: ${error.message}`);
  return { ...row, id: data.id, captured_at: data.captured_at };
}

// Latest usable snapshot + the one closest to 30 days earlier, for the change,
// per source. New / low reviews come from Local Incite when the client is
// linked (it covers Google too), otherwise from Google.
function sourceSummary(mine: any[]) {
  const good = mine.filter((x: any) => x.rating != null || x.review_count != null);
  const latest = good[0] || null;
  const target = Date.now() - 30 * 86400000;
  const base = good.length ? good.reduce((b: any, x: any) => Math.abs(new Date(x.captured_at).getTime() - target) < Math.abs(new Date(b.captured_at).getTime() - target) ? x : b) : null;
  return {
    latest, last_error: mine[0]?.error || null, last_checked: mine[0]?.captured_at || null,
    rating_change_30d: latest && base && base !== latest && latest.rating != null && base.rating != null ? Math.round((latest.rating - base.rating) * 10) / 10 : null,
    reviews_change_30d: latest && base && base !== latest ? (latest.review_count ?? 0) - (base.review_count ?? 0) : null,
  };
}
async function summaryFor(supa: any, clientIds: string[], liLinked: Set<string> = new Set()) {
  const since = new Date(Date.now() - 45 * 86400000).toISOString();
  const { data: snaps } = await supa.from("reputation_snapshots")
    .select("client_id, source, captured_at, rating, review_count, listing_name, listing_url, error, stats")
    .in("client_id", clientIds).gte("captured_at", since).order("captured_at", { ascending: false }).limit(10000);
  const week = new Date(Date.now() - 7 * 86400000).toISOString();
  // "New" = published in the last 7 days (the first check sees a listing's
  // existing reviews for the first time; they aren't new).
  const { data: fresh } = await supa.from("reputation_reviews").select("client_id, source, rating, published_at")
    .in("client_id", clientIds).gte("published_at", week).limit(10000);
  const out: Record<string, any> = {};
  for (const id of clientIds) {
    const mine = (snaps || []).filter((x: any) => x.client_id === id);
    const src = liLinked.has(id) ? "local_incite" : "google";
    const newOnes = (fresh || []).filter((r: any) => r.client_id === id && r.source === src);
    out[id] = {
      ...sourceSummary(mine.filter((x: any) => x.source === "google")),
      li: liLinked.has(id) ? sourceSummary(mine.filter((x: any) => x.source === "local_incite")) : null,
      new_reviews_7d: newOnes.length, low_reviews_7d: newOnes.filter((r: any) => (r.rating ?? 5) <= 2).length,
    };
  }
  return out;
}

async function eachClient(ids: string[], fn: (id: string) => Promise<unknown>, conc = 4) {
  const stats = { ok: 0, failed: 0, errors: [] as string[] };
  let i = 0;
  await Promise.all(Array.from({ length: conc }, async () => {
    while (i < ids.length) {
      const id = ids[i++];
      try { const r: any = await fn(id); if (r?.error) stats.errors.push(`${id}: ${r.error}`); stats.ok++; }
      catch (e) { stats.failed++; stats.errors.push(`${id}: ${String((e as any)?.message || e).slice(0, 160)}`); }
    }
  }));
  return stats;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const body = await req.json().catch(() => ({}));
  const action = String(body.action || "");
  const roles: Record<string, string[] | undefined> = {
    overview: undefined, get: undefined, collect: undefined,
    search: ["super_admin", "account_manager"], set_place: ["super_admin", "account_manager"],
    collect_all: ["super_admin"],
    li_locations: ["super_admin", "account_manager"], set_li_location: ["super_admin", "account_manager"],
    li_backfill: ["super_admin"],
  };
  if (!(action in roles)) return json({ error: `unknown action "${action}"` }, 400);
  const who = await gateCaller(req, roles[action]);
  if (who instanceof Response) return who;
  const supa = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  try {
    if (action === "overview") {
      const { data: cl } = await supa.from("clients").select("id, name, url, partner_group_id, gbp_place_id, local_incite_location_id").eq("status", "active").order("name");
      const ids = (cl || []).map((c: any) => c.id);
      const linked = new Set<string>((cl || []).filter((c: any) => c.local_incite_location_id).map((c: any) => c.id));
      const sum = ids.length ? await summaryFor(supa, ids, linked) : {};
      return json({ ok: true, version: VERSION, google_key_set: !!(await platformKey("GOOGLE_PLACES_API_KEY")), local_incite_key_set: !!(await platformKey("LOCAL_INCITE_API_KEY")),
        clients: (cl || []).map((c: any) => ({ id: c.id, name: c.name, url: c.url, group_id: c.partner_group_id, pinned: !!c.gbp_place_id, li_linked: !!c.local_incite_location_id, ...sum[c.id] })) });
    }
    if (action === "collect_all") {
      const { data: cl } = await supa.from("clients").select("id, name, url, local_incite_location_id").eq("status", "active");
      const ids = (cl || []).map((c: any) => c.id);
      const hasGoogle = !!(await platformKey("GOOGLE_PLACES_API_KEY")), hasLi = !!(await platformKey("LOCAL_INCITE_API_KEY"));
      if (!hasGoogle && !hasLi) return json({ ok: true, skipped: "no Google Places or Local Incite key yet", clients: ids.length });
      const work = (async () => {
        // Local Incite: one locations call + one stats call for the whole run,
        // link exact name matches, then one review call per linked client.
        const ctx: LiCtx = {};
        if (hasLi) {
          try { ctx.locs = await liLocations(); ctx.stats = await liStats(); } catch (e) { console.error("reputation li prefetch", e); }
          for (const c of cl || []) {
            if (c.local_incite_location_id || !ctx.locs) continue;
            const m = liMatch(c, ctx.locs);
            if (m?.sure && !(cl || []).some((o: any) => o.local_incite_location_id === m.loc.location_id)) {
              c.local_incite_location_id = m.loc.location_id;
              await supa.from("clients").update({ local_incite_location_id: m.loc.location_id }).eq("id", c.id);
            }
          }
        }
        const byId = new Map((cl || []).map((c: any) => [c.id, c]));
        return eachClient(ids, async (id) => {
          const c: any = byId.get(id);
          const g = hasGoogle ? await collectClient(supa, id) : null;
          const l = hasLi && ctx.locs && c.local_incite_location_id ? await collectLocalIncite(supa, c, ctx) : null;
          return { error: g?.error || l?.error || null };
        });
      })().then((r) => console.log("reputation collect_all", JSON.stringify(r).slice(0, 2000)))
        .catch((e) => console.error("reputation collect_all", e));
      const er = (globalThis as any).EdgeRuntime;
      if (er?.waitUntil) er.waitUntil(work); else await work;
      return json({ ok: true, background: true, clients: ids.length }, 202);
    }

    if (action === "li_backfill") {
      let q = supa.from("clients").select("id, name, url, local_incite_location_id").eq("status", "active").not("local_incite_location_id", "is", null);
      if (body.client_id) q = q.eq("id", String(body.client_id));
      const { data: cl } = await q;
      const months = Math.max(1, Math.min(24, Number(body.months) || 12));
      const work = (async () => {
        const ctx: LiCtx = { locs: await liLocations(), backfillMonths: months };
        const byId = new Map((cl || []).map((c: any) => [c.id, c]));
        return eachClient([...byId.keys()], (id) => collectLocalIncite(supa, byId.get(id), ctx), 2);
      })().then((r) => console.log("reputation li_backfill", JSON.stringify(r).slice(0, 2000)))
        .catch((e) => console.error("reputation li_backfill", e));
      const er = (globalThis as any).EdgeRuntime;
      if (er?.waitUntil) er.waitUntil(work); else await work;
      return json({ ok: true, background: true, clients: (cl || []).length, months }, 202);
    }

    const clientId = String(body.client_id || "");
    if (!clientId) return json({ error: "client_id required" }, 400);

    if (action === "get") {
      const { data: c } = await supa.from("clients").select("id, name, url, market, gbp_place_id, local_incite_location_id").eq("id", clientId).maybeSingle();
      if (!c) return json({ error: "client not found" }, 404);
      const linked = new Set<string>(c.local_incite_location_id ? [clientId] : []);
      const sum = (await summaryFor(supa, [clientId], linked))[clientId];
      const { data: recent } = await supa.from("reputation_reviews").select("site, rating, author, text, published_at, review_url, first_seen_at")
        .eq("client_id", clientId).eq("source", c.local_incite_location_id ? "local_incite" : "google")
        .order("published_at", { ascending: false, nullsFirst: false }).limit(10);
      const { data: hist } = await supa.from("reputation_snapshots").select("captured_at, rating, review_count")
        .eq("client_id", clientId).eq("source", "google").not("rating", "is", null).order("captured_at", { ascending: false }).limit(90);
      return json({ ok: true, client: { name: c.name, market: c.market, place_id: c.gbp_place_id, li_location_id: c.local_incite_location_id },
        google_key_set: !!(await platformKey("GOOGLE_PLACES_API_KEY")), local_incite_key_set: !!(await platformKey("LOCAL_INCITE_API_KEY")),
        summary: sum, recent_reviews: recent || [], history: (hist || []).reverse() });
    }
    if (action === "li_locations") {
      const { data: c } = await supa.from("clients").select("name, url, local_incite_location_id").eq("id", clientId).maybeSingle();
      if (!c) return json({ error: "client not found" }, 404);
      const locs = await liLocations();
      const { data: taken } = await supa.from("clients").select("id, name, local_incite_location_id").not("local_incite_location_id", "is", null);
      const owner = new Map((taken || []).filter((t: any) => t.id !== clientId).map((t: any) => [t.local_incite_location_id, t.name]));
      const m = liMatch(c, locs);
      return json({ ok: true, current: c.local_incite_location_id, suggested: m?.loc.location_id || null,
        locations: locs.map((l: any) => ({ ...l, linked_to: owner.get(l.location_id) || null })).sort((a: any, b: any) => a.name.localeCompare(b.name)) });
    }
    if (action === "set_li_location") {
      const lid = body.location_id ? String(body.location_id).trim() : null;
      if (lid && !/^[A-Za-z0-9_-]{3,64}$/.test(lid)) return json({ error: "that doesn't look like a Local Incite location id" }, 400);
      const { data: c, error } = await supa.from("clients").update({ local_incite_location_id: lid }).eq("id", clientId).select("id, name, url, local_incite_location_id").single();
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true, snapshot: lid ? await collectLocalIncite(supa, c) : null });
    }
    if (action === "search") {
      const { data: c } = await supa.from("clients").select("name, url, market").eq("id", clientId).maybeSingle();
      if (!c) return json({ error: "client not found" }, 404);
      const q = String(body.query || "").trim() || `${c.name || rootOf(c.url)} ${firstMarket(c.market)}`.trim();
      const root = rootOf(c.url);
      const cands = (await searchListings(q)).map((p: any) => ({ ...p, website_matches: !!root && rootOf(p.website || "") === root }));
      return json({ ok: true, query: q, candidates: cands });
    }
    if (action === "set_place") {
      const pid = body.place_id ? String(body.place_id).trim() : null;
      if (pid && !/^[A-Za-z0-9_-]{10,300}$/.test(pid)) return json({ error: "that doesn't look like a Google place id" }, 400);
      const { error } = await supa.from("clients").update({ gbp_place_id: pid }).eq("id", clientId);
      if (error) return json({ error: error.message }, 500);
      const snap = pid ? await collectClient(supa, clientId) : null;
      return json({ ok: true, snapshot: snap });
    }
    if (action === "collect") {
      const { data: c } = await supa.from("clients").select("id, name, url, local_incite_location_id").eq("id", clientId).maybeSingle();
      if (!c) return json({ error: "client not found" }, 404);
      const snapshot = await collectClient(supa, clientId);
      const li_snapshot = c.local_incite_location_id ? await collectLocalIncite(supa, c) : null;
      return json({ ok: true, snapshot, li_snapshot });
    }
    return json({ error: "unhandled action" }, 400);
  } catch (e) {
    console.error("reputation", action, e);
    return json({ error: String((e as any)?.message || e).slice(0, 400) }, 500);
  }
});
