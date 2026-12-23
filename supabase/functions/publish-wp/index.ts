// ============================================================================
//  publish-wp Edge Function
// ----------------------------------------------------------------------------
//  Pushes SEO-SAFE artifacts to a client's WordPress via the 44i SEO Platform
//  Connector plugin. Scope by design (matches "no visual changes"):
//    • content drafts        → created as a DRAFT post/page for human review
//    • title_tag / meta_description / canonical → SEO meta (invisible)
//    • *_schema / faq_schema → JSON-LD in <head> (invisible)
//  VISIBLE / TECHNICAL fixes (h1, heading, page_copy, internal_link, image_alt)
//  are intentionally REFUSED here and stay manual.
//
//  Input:  { "client_id": "<uuid>", "draft_id": "<uuid>" }   // push content
//      or  { "client_id": "<uuid>", "fix_id": "<uuid>" }     // push meta/schema
//      or  { "client_id": "<uuid>", "reschedule": { "topic_id", "at" } }   // V3:
//          the campaign calendar moved a piece: change ONLY its date on the
//          site (connector 1.19 /reschedule). Answers result: moved | live |
//          not_on_site | not_scheduled | old_connector | not_connected.
//      or  { "client_id": "<uuid>", "package": {deploy package} }   // V2: one-click
//          "Schedule posts": the console's deploy package (only APPROVED
//          content, each piece dated on the campaign calendar) goes to the
//          connector's /package route, the same code as WP Admin → Import &
//          apply. Approved pieces are scheduled as WordPress "future" posts
//          that publish themselves; nobody logs in to the site. Each push is
//          logged in site_pushes.
//
//  Staff with a role (super admin, account manager, strategist). The draft or fix must belong to the
//  client, and the client URL must be a public hostname (no IPs, no internal
//  hosts) — the request carries the site's write key. external_id is the
//  TOPIC id, the same id the console's deploy package uses, so a push and a
//  package import update one post instead of making two.
//
//  Fourge sites connect by themselves (the fourge-link function). For them the
//  words, dates and approvals in a package come from the database, not from the
//  browser that sent it: an open tab can be older than an edit made in Fourge.
// ============================================================================
import { createClient } from "npm:@supabase/supabase-js@2";
// @ts-ignore plain JS module, copied from the console (see review.js)
import { buildReviewItem } from "./review.js";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

// ── Caller gate (QA 2026-10-28). verify_jwt alone is not access control here:
// the public anon key shipped in the console is itself a valid JWT, and email
// sign-up is open. Every request must come from the service role (scheduler,
// function-to-function) or a staff member (a row in profiles), optionally
// holding one of `roles`.
async function gateCaller(req: Request, roles?: string[]): Promise<{ userId: string | null; role: string } | Response> {
  const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!tok) return json({ error: "sign in required" }, 401);
  if (svc && tok === svc) return { userId: null, role: "service" };
  // The gateway verifies the JWT signature (verify_jwt on), so a service_role
  // claim here is genuine (pg_cron / seop_invoke_function send that form).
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

const MANUAL_KINDS = new Set(["h1", "heading", "page_copy", "internal_link", "image_alt"]);
const SCHEMA_KINDS = new Set(["faq_schema", "local_business_schema", "org_schema", "person_schema", "breadcrumb_schema", "aggregate_rating_schema", "website_schema", "schema_jsonld"]);
// content kinds that map to a WordPress page vs a blog post
const PAGE_KINDS = new Set(["landing", "service", "pillar"]);

// ── Why won't a WordPress site connect? ─────────────────────────────────────
// Looks at the site without a key: does it answer, does it redirect, is it
// WordPress, is the REST API open, is our connector there. keyStatus is what
// the site said to this client's key (401/403 = key rejected), if we have one.
async function wpProbe(host: string, keyStatus: number | null): Promise<{ code: string; reason: string; fix: string }> {
  const UA = { "User-Agent": "Mozilla/5.0 (compatible; 44i-seo-platform/1.0)" };
  const get = async (u: string) => {
    const r = await fetch(u, { headers: UA, redirect: "manual", signal: AbortSignal.timeout(12000) });
    const t = await r.text().catch(() => ""); let j: any = null; try { j = JSON.parse(t); } catch { /* html */ }
    return { status: r.status, loc: r.headers.get("location") || "", j, t };
  };
  let home;
  try { home = await get(`https://${host}/`); }
  catch (e) { return { code: "unreachable", reason: `${host} didn't answer (${String(e).slice(0, 80)}).`, fix: "Check that the site is up and the client URL is right. If the site is up, its host or firewall may be blocking our server." }; }
  if (home.status >= 300 && home.status < 400 && home.loc) {
    let to = home.loc; try { to = new URL(home.loc, `https://${host}/`).host; } catch { /* keep */ }
    if (to && to.replace(/^www\./, "") !== host.replace(/^www\./, "") || to !== host) {
      return { code: "redirect", reason: `${host} redirects to ${to}.`, fix: `Change the client URL to ${to} (Setup > Basics), then check again.` };
    }
  }
  const looksWp = /wp-content|wp-includes|wp-json/i.test(home.t || "");
  let api: any = null;
  for (const u of [`https://${host}/wp-json/`, `https://${host}/?rest_route=/`]) {
    try { const r = await get(u); if (r.j && (r.j.namespaces || r.j.routes)) { api = r; break; } if (r.status === 401 || r.status === 403) { api = r; break; } } catch { /* try next */ }
  }
  if (!api && !looksWp) return { code: "not_wordpress", reason: `${host} doesn't look like a WordPress site.`, fix: "If it's built on something else, set the platform on this card (Change platform). Fourge sites connect with their SEO package key." };
  if (!api) return { code: "rest_off", reason: `${host} is WordPress, but its REST API isn't answering.`, fix: "A security plugin (Wordfence, iThemes, Disable REST API) or the host is blocking /wp-json. Allow the seo-platform/v1 routes, or ask the host to." };
  if (api.status === 401 || api.status === 403) return { code: "rest_blocked", reason: `${host}'s REST API refuses outside requests (HTTP ${api.status}).`, fix: "A security plugin is blocking /wp-json for visitors. Allow the seo-platform/v1 routes in it." };
  const ns: string[] = Array.isArray(api.j?.namespaces) ? api.j.namespaces : [];
  if (!ns.includes("seo-platform/v1")) return { code: "no_connector", reason: `The SEO Platform Connector isn't installed or isn't active on ${host}.`, fix: "On our servers it installs itself through Fortified 44i (SiteVitals): make sure the site is in SiteVitals. Otherwise send the request to their web person (Copy request), or upload the plugin zip in WP Admin > Plugins." };
  if (keyStatus === 401 || keyStatus === 403) return { code: "key_rejected", reason: `The connector is on ${host}, but it doesn't accept the key saved for this client.`, fix: "The key changed on the site (reinstall or another copy). Open WP Admin > Settings > SEO Platform and re-save, which re-registers it, or paste the key shown there into this client." };
  return { code: "not_registered", reason: `The connector is on ${host}, but it hasn't sent its key to the platform yet.`, fix: "It registers itself the next time someone loads WP Admin on that site. If the site's own address (Settings > General) is a different domain from the client URL here, fix whichever is wrong." };
}

// www vs non-www: when the site sends every request to the other form of
// the SAME domain (example.com <-> www.example.com), use that form and fix
// the saved client URL, instead of failing every check and publish with
// "update the client URL". Redirects to any other domain are never followed
// (the key must only go to the client's own site).
const sameSite = (a: string, b: string) => a !== b && a.replace(/^www\./, "") === b.replace(/^www\./, "");
function redirectHost(loc: string, base: string): string {
  try { const u = new URL(loc, `https://${base}/`); return u.protocol === "https:" || u.protocol === "http:" ? u.hostname.toLowerCase() : ""; } catch { return ""; }
}
async function canonicalHost(host: string): Promise<string> {
  try {
    const r = await fetch(`https://${host}/`, { headers: { "User-Agent": "Mozilla/5.0 (compatible; 44i-seo-platform/1.0)" }, redirect: "manual", signal: AbortSignal.timeout(10000) });
    try { await r.body?.cancel(); } catch { /* ignore */ }
    if (r.status >= 300 && r.status < 400) { const to = redirectHost(r.headers.get("location") || "", host); if (to && sameSite(host, to)) return to; }
  } catch { /* unreachable: keep the saved host, the real call reports it */ }
  return host;
}

// ── Fourge (FoundryCMS) sites ───────────────────────────────────────────────
// Fourge has the importer built in: POST the same deploy package to
// /api/seo-platform/package with the site's SEO package key (generated in the
// site's Fourge admin, saved on the client in the same field as a WordPress
// key). Same rules as the WordPress connector: approved copy for a live page
// updates it in place, drafts never replace live copy, scheduled pieces go
// live on their date (Fourge's /api/seo-platform/tick, which notify-strategists
// calls hourly). Its report is translated into the connector's wording so the
// console reads both the same way.
type FStep = { status: number; j: any };
async function fourgePost(host: string, key: string, payload: unknown, mode = "apply", timeoutMs = 140000): Promise<FStep> {
  const urls = [
    `https://${host}/api/seo-platform/package${mode !== "apply" ? `?mode=${mode}` : ""}`,
    `https://${host}/admin/api.php?action=seo_package${mode !== "apply" ? `&mode=${mode}` : ""}`,
  ];
  let last: FStep = { status: 0, j: null };
  for (const u of urls) {
    const r = await fetch(u, {
      method: "POST",
      headers: { "Authorization": `Bearer ${key}`, "X-SEO-PKG-TOKEN": key, "Content-Type": "application/json" },
      body: JSON.stringify(payload), redirect: "manual", signal: AbortSignal.timeout(timeoutMs),
    });
    if (r.status >= 300 && r.status < 400) {
      const loc = r.headers.get("location") || "", to = redirectHost(loc, host);
      if (to && sameSite(host, to)) return fourgePost(to, key, payload, mode, timeoutMs);
      throw new Error(`the site redirected to ${loc || "another URL"}, a different address from the client URL. Check the client URL is the site's real address`);
    }
    const t = await r.text(); let j: any = null; try { j = JSON.parse(t); } catch { /* html */ }
    last = { status: r.status, j };
    if (j && (r.status !== 404)) return last;      // the endpoint answered (ok or a real error)
  }
  return last;
}
// One of a Fourge site's other endpoints (admin/api.php?action=…), same key and
// the same rule for redirects.
async function fourgeAsk(host: string, key: string, action: string, payload: unknown, hop = 0): Promise<FStep> {
  const r = await fetch(`https://${host}/admin/api.php?action=${action}`, {
    method: "POST", headers: { "Authorization": `Bearer ${key}`, "X-SEO-PKG-TOKEN": key, "Content-Type": "application/json" },
    body: JSON.stringify(payload), redirect: "manual", signal: AbortSignal.timeout(20000),
  });
  if (r.status >= 300 && r.status < 400) {
    const to = redirectHost(r.headers.get("location") || "", host);
    if (hop === 0 && to && sameSite(host, to)) return fourgeAsk(to, key, action, payload, 1);
    throw new Error(`the site redirected to ${to || "another address"}`);
  }
  let j: any = null; try { j = JSON.parse(await r.text()); } catch { /* a web page */ }
  return { status: r.status, j };
}
// The function that keeps Fourge sites and this database in step. null when it
// isn't deployed or doesn't answer: everything here works without it, as before.
async function fourgeLink(payload: unknown): Promise<any> {
  try {
    const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/fourge-link`, {
      method: "POST", headers: { Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(75000),
    });
    const j = await r.json().catch(() => null);
    return r.ok && j?.ok ? j : null;
  } catch { return null; }
}
function fourgeLines(rep: any) {
  const applied: string[] = [], skipped: string[] = [], manual: string[] = [];
  let scheduled = 0, published = 0;
  for (const a of (rep?.applied || [])) {
    const type = String(a?.type || ""), item = String(a?.item || ""), note = String(a?.note || "");
    if (type === "content_post" || type === "content_page") {
      const m = note.match(/scheduled for ([0-9T:+\-Z]+)/);
      if (/already live/.test(note)) applied.push(`"${item}" is already live — updated in place`);
      else if (m) { scheduled++; applied.push(`Scheduled "${item}" → publishes ${m[1].replace("T", " ").slice(0, 16)}`); }
      else if (/draft/.test(note)) applied.push(`"${item}" saved as a draft for review (${note})`);
      else { published++; applied.push(`"${item}" published — live now`); }
    } else applied.push(`${type.replace(/_/g, " ")} → ${item}${note ? ` (${note})` : ""}`);
  }
  for (const k of (rep?.skipped || [])) skipped.push(`${String(k?.type || "").replace(/_/g, " ")} ${String(k?.item || "")} — ${String(k?.reason || "skipped")}`);
  for (const m of (rep?.manual || [])) manual.push(`${String(m?.item || m?.type || "")}${m?.action ? ": " + String(m.action) : ""}`);
  for (const p of (rep?.published_now || [])) { published++; applied.push(`"${String(p?.title || p?.item || p?.id || "a scheduled piece")}" published — live now`); }
  return { applied, skipped, manual, scheduled, published };
}
async function fourgeHandle(body: any, client: any, host: string, supa: any, who: { userId: string | null }, client_id: string) {
  const key = String(client.wp_api_key || "");
  const site = `https://${host}`;
  const fmt = (extra: Record<string, unknown>) => ({ format: "ydg-deploy-package", format_version: 1, site, generated_at: new Date().toISOString(), ...extra });
  const why = (r: FStep) => r.status === 401 || r.status === 403 ? "the site didn't accept this client's Fourge SEO package key"
    : r.status === 404 || !r.j ? "this Fourge site has no SEO package endpoint yet (update Fourge, or check the client URL)"
    : `the site answered HTTP ${r.status}${r.j?.error ? ": " + r.j.error : ""}`;

  // the calendar moved a piece: only its date changes on the site
  if (body.reschedule) {
    const at = new Date(String(body.reschedule.at || "")), topic = String(body.reschedule.topic_id || "");
    if (!topic || isNaN(at.getTime())) return json({ error: "topic_id and at are required" }, 400);
    try {
      const r = await fourgeAsk(host, key, "seo_pkg_reschedule", { external_id: topic, schedule: at.toISOString() });
      if (r.status === 200 && r.j?.ok && r.j.result) return json({ ok: true, result: r.j.result, platform: "fourge" });
      if (r.status === 401 || r.status === 403) return json({ ok: false, result: "failed", detail: why(r), platform: "fourge" });
      return json({ ok: true, result: "old_connector", platform: "fourge" });   // before Fourge 1.14.192: re-send the client's posts with the new date
    } catch (e) { return json({ ok: false, result: "failed", detail: `couldn't reach the site (${String((e as Error)?.message || e).slice(0, 120)})`, platform: "fourge" }); }
  }

  if (body.check) {
    if (!key) {
      // not connected yet: ask the site to connect, then look again
      const c = await fourgeLink({ action: "connect", client_id });
      if (c?.connected) { const { data: now } = await supa.from("clients").select("wp_api_key, wp_connected").eq("id", client_id).single(); if (now?.wp_api_key) return fourgeHandle(body, { ...client, ...now }, host, supa, who, client_id); }
      return json({ ok: true, connected: false, platform: "fourge", code: c?.reason || "no_key", reason: c?.message || "This site isn't connected yet.", fix: "" });
    }
    try {
      const r = await fourgePost(host, key, fmt({}), "preview", 20000);
      if (r.status >= 200 && r.status < 300 && r.j?.ok) {
        let version: string | null = null;
        // from the admin page: the site's version.json stays as it was when the site was built
        try { const v = await fetch(`${site}/admin/`, { signal: AbortSignal.timeout(15000) }); version = (/\bCMS_VERSION\s*=\s*["'](\d+\.\d+\.\d+)/.exec(await v.text()) || [])[1] || null; } catch { /* optional */ }
        if (!client.wp_connected) await supa.from("clients").update({ wp_connected: true }).eq("id", client_id);
        return json({ ok: true, connected: true, platform: "fourge", version, cms_version: version, seo_plugin: null });
      }
      return json({ ok: true, connected: false, platform: "fourge", reason: why(r), code: r.status === 401 || r.status === 403 ? "key_rejected" : "", fix: r.status === 401 || r.status === 403 ? "The site has a newer key. Press Connect on this card." : "Make sure the site is on a current Fourge version and the client URL is the site's real address." });
    } catch (e) {
      return json({ ok: true, connected: false, platform: "fourge", reason: `couldn't reach the site (${String(e).slice(0, 120)})` });
    }
  }

  if (body.package) {
    const pkg = body.package;
    if (!pkg || typeof pkg !== "object" || !["ydg-deploy-package", "44i-deploy-package"].includes(String(pkg.format || ""))) return json({ error: "not a deploy package" }, 400);
    if (Array.isArray(pkg.content)) pkg.content = pkg.content.filter((c: any) => c && c.approved !== false);
    // The pieces as the database has them now. What only the browser builds
    // (their schema) stays as it was sent.
    const fresh = await fourgeLink({ action: "items", client_id });
    if (Array.isArray(fresh?.items)) {
      const sent = new Map((pkg.content || []).map((c: any) => [String(c.external_id || ""), c]));
      pkg.content = fresh.items.map((c: any) => ({ ...(sent.get(c.external_id) as any || {}), ...c }));
    }
    pkg.format = "ydg-deploy-package"; pkg.format_version = 1;
    const log = { client_id, pushed_by: who.userId };
    try {
      const r = await fourgePost(host, key, pkg);
      if (!(r.status >= 200 && r.status < 300 && r.j?.ok)) throw new Error(why(r));
      const L = fourgeLines(r.j);
      await supa.from("site_pushes").insert({ ...log, ok: true, scheduled: L.scheduled, published: L.published, applied: L.applied.length, skipped: L.skipped.length,
        report: { platform: "fourge", applied: L.applied.slice(0, 300), skipped: L.skipped.slice(0, 300), manual: L.manual.slice(0, 100), imported_at: r.j?.imported_at || null } });
      if (!client.wp_connected) await supa.from("clients").update({ wp_connected: true }).eq("id", client_id);
      return json({ ok: true, kind: "package", platform: "fourge", scheduled: L.scheduled, published: L.published, applied: L.applied, skipped: L.skipped, manual: L.manual });
    } catch (e) {
      const msg = String((e as Error)?.message || e);
      await supa.from("site_pushes").insert({ ...log, ok: false, error: msg.slice(0, 500) });
      return json({ error: "push failed", detail: msg }, 502);
    }
  }

  if (body.fix_id) {
    const { data: f, error: fErr } = await supa.from("fixes")
      .select("id, kind, target_page, after_text, schema_jsonld, audits(client_id)").eq("id", body.fix_id).single();
    if (fErr || !f) return json({ error: "fix not found", detail: fErr?.message }, 404);
    const fixOwner: any = Array.isArray((f as any).audits) ? (f as any).audits[0] : (f as any).audits;
    if (fixOwner?.client_id !== client_id) return json({ error: "that fix belongs to a different client" }, 403);
    if (MANUAL_KINDS.has(f.kind)) return json({ error: `${f.kind} changes visible page content — apply this one manually`, manual: true }, 422);
    const target = f.target_page || site;
    let extra: Record<string, unknown> | null = null;
    if (f.kind === "title_tag") extra = { seo_meta: [{ target, seo_title: f.after_text || "" }] };
    else if (f.kind === "meta_description") extra = { seo_meta: [{ target, seo_description: f.after_text || "" }] };
    else if (f.kind === "canonical") {
      const raw = String(f.after_text || "").trim();
      const href = (raw.match(/href\s*=\s*["']([^"']+)["']/i) || [])[1] || raw;
      if (!/^https?:\/\//i.test(href)) return json({ error: "the canonical fix has no URL in it", manual: true }, 422);
      extra = { seo_meta: [{ target, canonical: href }] };
    } else if (SCHEMA_KINDS.has(f.kind)) {
      let ld: any = f.schema_jsonld;
      if (!ld && f.after_text) { try { ld = JSON.parse(String(f.after_text).replace(/^\s*<script[^>]*>/i, "").replace(/<\/script>\s*$/i, "")); } catch { /* not JSON */ } }
      if (!ld || typeof ld !== "object") return json({ error: "no JSON-LD on this fix" }, 400);
      extra = { schema: [{ target, jsonld: ld }] };
    }
    if (!extra) return json({ error: `kind '${f.kind}' is not auto-deployable — apply manually`, manual: true }, 422);
    try {
      const r = await fourgePost(host, key, fmt(extra), "apply", 30000);
      if (!(r.status >= 200 && r.status < 300 && r.j?.ok)) throw new Error(why(r));
      const sk = (r.j?.skipped || [])[0];
      if (sk && !(r.j?.applied || []).length) return json({ error: `the site skipped it: ${sk.reason || "no matching page"}`, manual: true }, 422);
      return json({ ok: true, kind: f.kind, platform: "fourge", site: fourgeLines(r.j).applied });
    } catch (e) {
      return json({ error: "publish failed", detail: String((e as Error)?.message || e) }, 502);
    }
  }

  if (body.review_item) return json({ error: "Preview links work on WordPress sites. For a Fourge site, download the draft as a Word document to share it.", manual: true }, 422);
  if (body.draft_id) return json({ error: "Fourge sites take content through Schedule posts (the whole approved package), not one draft at a time", manual: true }, 422);
  return json({ error: "provide package, fix_id, reschedule or check" }, 400);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const who = await gateCaller(req, ["super_admin", "account_manager", "strategist"]);
  if (who instanceof Response) return who;
  try {
    const body = await req.json().catch(() => ({}));
    const client_id: string | undefined = body.client_id;
    if (!client_id) return json({ error: "client_id required" }, 400);

    const supa = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: client, error: cErr } = await supa.from("clients")
      .select("id, url, wp_api_key, wp_connected, intake").eq("id", client_id).single();
    if (cErr || !client) return json({ error: "client not found", detail: cErr?.message }, 404);
    const isFourge = String((client as any).intake?.site_platform || "").toLowerCase() === "fourge";
    if (!client.wp_api_key && !body.check) {
      if (body.reschedule) return json({ ok: true, result: "not_connected" });
      return json({ error: isFourge
        ? "This Fourge site isn't connected yet: press Connect on the client's Set up tab"
        : "WordPress not connected — install the connector plugin on the site and save its API key on the client" }, 400);
    }

    let host = "";
    try { host = new URL("https://" + String(client.url || "").trim().replace(/^https?:\/\//i, "")).hostname.toLowerCase(); } catch { /* invalid */ }
    const internal = !host || !host.includes(".") || /^(localhost|.*\.local|.*\.internal)$/.test(host) ||
      /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith("[") || host.includes(":");
    if (internal) return json({ error: `client URL "${client.url}" is not a public website hostname` }, 400);
    {
      const fixed = await canonicalHost(host);
      if (fixed !== host) {
        host = fixed; (client as any).url = fixed;
        await supa.from("clients").update({ url: fixed }).eq("id", client_id);
      }
    }
    // Client preview from the server: builds the same item the console's
    // Client preview button sends, from the saved draft (the scheduler and
    // staff tools can refresh a preview without opening the editor).
    if (body.review_topic && !isFourge) {
      const tid = String(body.review_topic);
      const { data: tp } = await supa.from("content_topics")
        .select("id, title, target_keyword, kind, link_target, location, packages(client_id)").eq("id", tid).maybeSingle();
      const own: any = tp && (Array.isArray((tp as any).packages) ? (tp as any).packages[0] : (tp as any).packages);
      if (!tp || own?.client_id !== client_id) return json({ error: "that piece belongs to a different client" }, 403);
      const { data: dr } = await supa.from("content_drafts").select("body, image_url, image_alt, template_url")
        .eq("topic_id", tid).order("revision", { ascending: false }).limit(1).maybeSingle();
      if (!dr || !String(dr.body || "").trim()) return json({ error: "this piece isn't written yet" }, 422);
      const { data: cl } = await supa.from("clients").select("name, url, market, intake").eq("id", client_id).maybeSingle();
      const t: any = tp;
      body.review_item = buildReviewItem(
        { _id: t.id, title: t.title, keyword: t.target_keyword || "", kind: t.kind || "blog", body: dr.body,
          link: t.link_target || "", town: t.location || "", image: dr.image_url || "", image_alt: dr.image_alt || "",
          template: (dr as any).template_url || "" },
        { url: (cl as any)?.url || client.url, name: (cl as any)?.name || "", market: (cl as any)?.market || "", _intake: (cl as any)?.intake || {} });
    }
    if (isFourge) return await fourgeHandle(body, client, host, supa, who, client_id);
    // Check with no key yet: look at the site and say exactly what's missing.
    if (body.check && !client.wp_api_key) {
      const d = await wpProbe(host, null);
      return json({ ok: true, connected: false, platform: "wordpress", reason: d.reason, fix: d.fix, code: d.code });
    }
    // Two ways to reach the WP REST API: pretty permalinks serve /wp-json/…;
    // sites on "Plain" permalinks 404 there and only answer ?rest_route=….
    // Try pretty first, remember whichever works for the rest of this run.
    let restStyle: "pretty" | "plain" | null = null;
    const urlFor = (style: "pretty" | "plain", path: string) =>
      style === "pretty"
        ? `https://${host}/wp-json/seo-platform/v1${path}`
        : `https://${host}/?rest_route=${encodeURIComponent(`/seo-platform/v1${path}`)}`;
    const call = async (path: string, payload: unknown, timeoutMs = 20000) => {
      const styles: ("pretty" | "plain")[] = restStyle ? [restStyle] : ["pretty", "plain"];
      let lastErr = "";
      for (const style of styles) {
        const r = await fetch(urlFor(style, path), {
          method: "POST",
          headers: { "Authorization": `Bearer ${client.wp_api_key}`, "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          redirect: "manual",                    // a redirect would turn the POST into a GET (and could carry the key elsewhere)
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (r.status >= 300 && r.status < 400) {
          throw new Error(`WordPress redirected to ${r.headers.get("location") || "another URL"} — update the client URL to the site's final address (www vs non-www, https)`);
        }
        const txt = await r.text();
        let j: any; try { j = JSON.parse(txt); } catch { j = { raw: txt }; }
        // A 404 or an HTML page on the pretty route = plain permalinks; retry.
        const routeMiss = !restStyle && style === "pretty" &&
          (r.status === 404 || (!r.ok && typeof j?.raw === "string" && /<html/i.test(j.raw)) || j?.code === "rest_no_route");
        if (routeMiss) { lastErr = `pretty route ${r.status}`; continue; }
        if (!r.ok) throw new Error(`WordPress ${r.status}: ${(j && (j.message || j.error)) || txt.slice(0, 200)}`);
        restStyle = style;
        return j;
      }
      throw new Error(`WordPress REST unreachable (${lastErr}) — is the connector plugin active?`);
    };

    // ── Mode 0: one-click "Schedule posts" — the whole deploy package ──
    if (body.package) {
      const pkg = body.package;
      if (!pkg || typeof pkg !== "object" || !["ydg-deploy-package", "44i-deploy-package"].includes(String(pkg.format || ""))) {
        return json({ error: "not a deploy package" }, 400);
      }
      // the package must have been built for THIS client's site
      let pkgHost = "";
      try { pkgHost = new URL(String(pkg.site || "")).hostname.toLowerCase(); } catch { /* none */ }
      const bare = (h: string) => h.replace(/^www\./, "");
      if (pkgHost && bare(pkgHost) !== bare(host)) return json({ error: `this package was built for ${pkgHost}, not ${host}` }, 400);
      // only approved content ever travels (the console filters too)
      if (Array.isArray(pkg.content)) pkg.content = pkg.content.filter((c: any) => c && c.approved !== false);
      const log = { client_id, pushed_by: who.userId };
      try {
        const res = await call("/package", pkg, 140000);
        const applied: string[] = Array.isArray(res?.applied) ? res.applied : [];
        const skipped: string[] = Array.isArray(res?.skipped) ? res.skipped : [];
        const scheduled = applied.filter((x) => /^Scheduled "/.test(String(x))).length;
        const published = applied.filter((x) => /" published — live now$/.test(String(x))).length;
        await supa.from("site_pushes").insert({ ...log, ok: !!res?.ok, scheduled, published, applied: applied.length, skipped: skipped.length,
          report: { applied: applied.slice(0, 300), skipped: skipped.slice(0, 300), manual: (res?.manual || []).slice(0, 100), imported_at: res?.imported_at || null } });
        if (!client.wp_connected) await supa.from("clients").update({ wp_connected: true }).eq("id", client_id);
        return json({ ok: !!res?.ok, kind: "package", scheduled, published, applied, skipped, manual: res?.manual || [] });
      } catch (e) {
        let msg = String((e as Error)?.message || e);
        if (/WordPress 40[13]/.test(msg)) msg = "the site didn't accept this client's connector key: the SEO Platform Connector isn't installed or hasn't registered yet. It installs itself through Fortified 44i (SiteVitals); until then, download the deploy file and import it once in WP Admin → Settings → SEO Platform.";
        await supa.from("site_pushes").insert({ ...log, ok: false, error: msg.slice(0, 500) });
        return json({ error: "push failed", detail: msg }, 502);
      }
    }

    // ── Reschedule: the calendar moved a scheduled piece; change only its date ──
    if (body.reschedule) {
      const topic_id = String(body.reschedule.topic_id || ""), at = String(body.reschedule.at || "");
      if (!/^[0-9a-f-]{36}$/i.test(topic_id) || isNaN(Date.parse(at))) return json({ error: "topic_id and at required" }, 400);
      const { data: tp } = await supa.from("content_topics").select("id, packages(client_id)").eq("id", topic_id).maybeSingle();
      const tOwner: any = tp && (Array.isArray((tp as any).packages) ? (tp as any).packages[0] : (tp as any).packages);
      if (!tp || tOwner?.client_id !== client_id) return json({ error: "that piece belongs to a different client" }, 403);
      const send = async (style: "pretty" | "plain") => {
        const r = await fetch(urlFor(style, "/reschedule"), {
          method: "POST", headers: { "Authorization": `Bearer ${client.wp_api_key}`, "Content-Type": "application/json" },
          body: JSON.stringify({ external_id: topic_id, schedule: new Date(at).toISOString() }), redirect: "manual", signal: AbortSignal.timeout(20000),
        });
        const t = await r.text(); let j: any = null; try { j = JSON.parse(t); } catch { /* html */ }
        return { status: r.status, j };
      };
      try {
        let r = await send("pretty");
        if (!r.j || (r.status === 404 && r.j?.code !== "rest_no_route")) r = await send("plain");
        if (r.status >= 200 && r.status < 300 && r.j?.ok) return json({ ok: true, ...r.j });
        if (r.j?.code === "rest_no_route") {
          // the namespace answers but has no /reschedule: an older connector
          const st = await fetch(urlFor(restStyle || "pretty", "/status"), { headers: { "Authorization": `Bearer ${client.wp_api_key}` }, redirect: "manual", signal: AbortSignal.timeout(15000) }).catch(() => null);
          return json({ ok: true, result: st && st.ok ? "old_connector" : "not_connected" });
        }
        if (r.status === 401 || r.status === 403) return json({ ok: true, result: "not_connected", detail: "the site didn't accept this client's connector key" });
        return json({ ok: false, result: "failed", detail: `the site answered HTTP ${r.status}${r.j?.message ? ": " + r.j.message : ""}` });
      } catch (e) {
        return json({ ok: false, result: "failed", detail: `couldn't reach the site (${String(e).slice(0, 120)})` });
      }
    }

    // ── Check: does the site answer with this client's key? (GET /status) ──
    if (body.check) {
      const tryGet = async (style: "pretty" | "plain") => {
        const r = await fetch(urlFor(style, "/status"), {
          headers: { "Authorization": `Bearer ${client.wp_api_key}` }, redirect: "manual", signal: AbortSignal.timeout(15000),
        });
        const j = await r.json().catch(() => null);
        return { status: r.status, j };
      };
      try {
        let r = await tryGet("pretty");
        if (r.status === 404 || !r.j) r = await tryGet("plain");
        if (r.status >= 200 && r.status < 300 && r.j?.ok) {
          if (!client.wp_connected) await supa.from("clients").update({ wp_connected: true }).eq("id", client_id);
          return json({ ok: true, connected: true, version: r.j.connector_version || null, seo_plugin: r.j.seo_plugin || null });
        }
        const d = await wpProbe(host, r.status);
        return json({ ok: true, connected: false, platform: "wordpress", reason: d.reason, fix: d.fix, code: d.code });
      } catch (e) {
        const d = await wpProbe(host, null);
        return json({ ok: true, connected: false, platform: "wordpress", reason: d.reason, fix: d.fix, code: d.code });
      }
    }

    // ── Mode 1: push a written content draft (as a DRAFT post/page) ──
    // ── Client review: one piece as an unpublished WordPress draft, with a
    // shareable preview link (connector 1.21+). Never publishes, never marks
    // the deliverable delivered. A page that's already live keeps its live
    // copy (the connector never swaps live copy for an unapproved draft).
    // The text pieces of one of the site's pages, for writing a page on its
    // design (generate-content calls this; connector 1.23+).
    if (body.template_segments) {
      const res = await call("/template", { url: String(body.template_segments) }, 30000);
      if (!res || !Array.isArray(res.segments)) return json({ error: "the site's connector is older than 1.23 and can't read page templates yet", manual: true }, 422);
      return json({ ok: true, id: res.id, title: res.title, url: res.url, count: res.count, segments: res.segments });
    }
    if (body.review_item) {
      const it = body.review_item || {};
      const topicId = String(it.external_id || "");
      const { data: tp } = await supa.from("content_topics").select("id, kind, packages(client_id)").eq("id", topicId).maybeSingle();
      const tOwner: any = tp && (Array.isArray((tp as any).packages) ? (tp as any).packages[0] : (tp as any).packages);
      if (!tp || tOwner?.client_id !== client_id) return json({ error: "that piece belongs to a different client" }, 403);
      if ((tp as any).kind === "gbp_post") return json({ error: "Business Profile posts aren't web pages, so there's no preview link", manual: true }, 422);
      const res = await call("/content", {
        title: String(it.title || "Untitled"), content: String(it.body_html || ""), status: "draft",
        post_type: it.post_type === "page" ? "page" : "post", slug: it.slug || "",
        focus_keyword: it.focus_keyword || "", seo_title: it.seo_title || "", seo_description: it.seo_description || "",
        // the page's summary: themes and feeds show it, and it mirrors the meta description
        excerpt: it.seo_description || "",
        image_url: it.image_url || "", image_alt: it.image_alt || "", schema: Array.isArray(it.schema) ? it.schema : [],
        external_id: topicId,
        ...(it.template && it.template.url ? { template: { url: String(it.template.url), segments: Array.isArray(it.template.segments) ? it.template.segments.map(String) : [] } } : {}),
      }, 45000);
      const preview = (res && typeof res.preview_url === "string") ? res.preview_url : null;
      if (!preview) {
        const live = res && (res.status === "publish" || res.kept_live_copy);
        return json({ error: live ? "This page is already live, so it has no preview. Approved changes update the live page." : "The site's connector is older than 1.21 and can't make preview links yet. It updates itself within a day (Fortified 44i), or upload the latest connector.", manual: true }, 422);
      }
      await supa.from("content_drafts").update({ preview_url: preview, preview_sent_at: new Date().toISOString() }).eq("topic_id", topicId);
      return json({ ok: true, preview_url: preview, post_id: res.post_id || null });
    }

    if (body.draft_id) {
      const { data: d, error: dErr } = await supa.from("content_drafts")
        .select("id, title, body, topic_id, packages(client_id), content_topics(target_keyword, kind)").eq("id", body.draft_id).single();
      if (dErr || !d) return json({ error: "draft not found", detail: dErr?.message }, 404);
      const owner: any = Array.isArray((d as any).packages) ? (d as any).packages[0] : (d as any).packages;
      if (owner?.client_id !== client_id) return json({ error: "that draft belongs to a different client" }, 403);
      const topic: any = Array.isArray(d.content_topics) ? d.content_topics[0] : d.content_topics;
      const kind = topic?.kind || "blog";
      if (kind === "gbp_post") return json({ error: "GBP posts publish to Google Business Profile, not WordPress", manual: true }, 422);
      const res = await call("/content", {
        title: d.title || "Untitled",
        content: d.body || "",
        status: "draft",                       // never auto-publish — human reviews in WP
        post_type: PAGE_KINDS.has(kind) ? "page" : "post",
        focus_keyword: topic?.target_keyword || "",
        external_id: (d as any).topic_id || d.id,
      });
      await supa.from("deliverables").update({ state: "delivered", asset_url: res.edit_url || null }).eq("draft_id", d.id);
      return json({ ok: true, kind: "content", wp: res });
    }

    // ── Mode 2: push a fix (SEO meta or schema only) ──
    if (body.fix_id) {
      const { data: f, error: fErr } = await supa.from("fixes")
        .select("id, kind, target_page, after_text, schema_jsonld, audits(client_id)").eq("id", body.fix_id).single();
      if (fErr || !f) return json({ error: "fix not found", detail: fErr?.message }, 404);
      const fixOwner: any = Array.isArray((f as any).audits) ? (f as any).audits[0] : (f as any).audits;
      if (fixOwner?.client_id !== client_id) return json({ error: "that fix belongs to a different client" }, 403);
      if (MANUAL_KINDS.has(f.kind)) return json({ error: `${f.kind} changes visible page content — apply this one manually`, manual: true }, 422);
      const target = f.target_page || client.url;

      if (f.kind === "title_tag")        return json({ ok: true, kind: f.kind, wp: await call("/seo-meta", { target, seo_title: f.after_text || "" }) });
      if (f.kind === "meta_description") return json({ ok: true, kind: f.kind, wp: await call("/seo-meta", { target, seo_description: f.after_text || "" }) });
      if (f.kind === "canonical") {
        // the fix text is often a whole <link rel="canonical" href="..."> tag: send the URL
        const raw = String(f.after_text || "").trim();
        const href = (raw.match(/href\s*=\s*["']([^"']+)["']/i) || [])[1] || raw;
        if (!/^https?:\/\//i.test(href)) return json({ error: "the canonical fix has no URL in it", manual: true }, 422);
        return json({ ok: true, kind: f.kind, wp: await call("/seo-meta", { target, canonical: href }) });
      }
      if (SCHEMA_KINDS.has(f.kind)) {
        const jsonld = f.schema_jsonld || f.after_text;
        if (!jsonld) return json({ error: "no JSON-LD on this fix" }, 400);
        return json({ ok: true, kind: f.kind, wp: await call("/schema", { target, jsonld }) });
      }
      return json({ error: `kind '${f.kind}' is not auto-deployable — apply manually`, manual: true }, 422);
    }

    return json({ error: "provide package (schedule posts), draft_id (content) or fix_id (meta/schema)" }, 400);
  } catch (e) {
    console.error("publish-wp", e);
    return json({ error: "publish failed", detail: String(e) }, 502);
  }
});
