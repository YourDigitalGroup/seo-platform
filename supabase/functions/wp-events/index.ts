// ============================================================================
//  wp-events — the WordPress connector telling the platform something happened
//  on a client site. Today: a scheduled piece the platform sent went LIVE.
// ----------------------------------------------------------------------------
//  The connector (1.12+) schedules approved content as WordPress "future"
//  posts; WordPress's own cron publishes them. On that transition the plugin
//  POSTs here, and we:
//    1. record it once (wp_publish_events, unique per client + piece),
//    2. mark the campaign deliverable delivered, with the live URL,
//    3. resubmit the site's sitemaps to Search Console (gsc-manage),
//    4. comment on the client's Trello card tagging the SOCIAL MEDIA
//       STRATEGIST on the account (app_settings "social_strategists": per
//       client override, else per partner group — Team & access), falling
//       back to the group's account manager; they're added to the card first
//       so the @mention actually notifies.
//
//  Auth: the site's connector API key (Authorization: Bearer <key>) must match
//  clients.wp_api_key — the same gate as wp-ai. Deploy with verify_jwt OFF:
//  WordPress can't send a Supabase JWT; the site key is the gate.
//
//  Input:  { event: "published", external_id, title, url, published_at,
//            post_type?, post_id?, site?, plugin_version? }
//      or  { event: "register", site, rest?, plugin_version? }   (connector 1.17+)
//
//  REGISTER (connector 1.17+): a site connects itself. The key isn't known to
//  the platform yet, so the gate is different: the site's address must match
//  a client, and the platform calls the SITE's own /status endpoint with the
//  offered key. Only the real site accepts its own key, so a forged request
//  can't attach a key to someone else's client. Then the key is saved
//  (wp_api_key, wp_connected) and Search Console setup runs in the background
//  (the verification tag goes back through the connector's /verification).
//  Output: { ok: true, trello: "posted" | "no_card" | "…" } | { error }
// ============================================================================
import { createClient } from "npm:@supabase/supabase-js@2";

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

const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hostOf = (u: string) => { try { return new URL(/^https?:\/\//i.test(u) ? u : "https://" + u).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; } };

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const siteKey = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!/^[A-Za-z0-9]{24,128}$/.test(siteKey)) return json({ error: "missing or malformed site key" }, 401);
  const supa = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const body = await req.json().catch(() => ({}));

  if (String(body.event || "") === "register") return register(supa, siteKey, body);

  const { data: rows } = await supa.from("clients")
    .select("id, name, url, partner_group_id, trello_card_id").eq("wp_api_key", siteKey).limit(2);
  const client = (rows || [])[0];
  if (!client) return json({ error: "this site isn't connected to the SEO Platform" }, 401);

  if (String(body.event || "") !== "published") return json({ error: "unsupported event" }, 400);
  const external = String(body.external_id || "").trim().slice(0, 64);
  if (!external) return json({ error: "external_id required" }, 400);
  const title = String(body.title || "").replace(/\s+/g, " ").trim().slice(0, 300) || "Untitled";
  // Only a link on the client's own site goes into Trello / the deliverable.
  let url = String(body.url || "").trim().slice(0, 1000);
  if (!/^https?:\/\//i.test(url) || hostOf(url) !== hostOf(String(client.url || ""))) url = "";
  const at = new Date(String(body.published_at || ""));
  const publishedAt = isNaN(at.getTime()) ? new Date().toISOString() : at.toISOString();

  // The piece: external_id is the content topic id the deploy file used.
  // Trust it only when that topic belongs to this client.
  let topicId: string | null = null, kind = "";
  if (UUID.test(external)) {
    const { data: t } = await supa.from("content_topics").select("id, kind, packages!inner(client_id)").eq("id", external).maybeSingle();
    const owner: any = t && (Array.isArray((t as any).packages) ? (t as any).packages[0] : (t as any).packages);
    if (t && owner?.client_id === client.id) { topicId = t.id; kind = String(t.kind || ""); }
  }

  // Once per piece: a republish (unpublish → publish) doesn't ping again.
  const { data: ev, error: evErr } = await supa.from("wp_publish_events").insert({
    client_id: client.id, external_id: external, topic_id: topicId, title, url: url || null,
    published_at: publishedAt, post_type: String(body.post_type || "").slice(0, 20) || null,
    plugin_version: String(body.plugin_version || "").slice(0, 20) || null,
  }).select("id").maybeSingle();
  if (evErr) {
    if (/duplicate key|unique/i.test(evErr.message || "")) return json({ ok: true, duplicate: true });
    console.error("wp-events insert", evErr);
    return json({ error: "could not record the event" }, 500);
  }

  if (topicId) {
    await supa.from("deliverables").update({ state: "delivered", ...(url ? { asset_url: url } : {}) })
      .eq("client_id", client.id).eq("topic_id", topicId);
  }

  // New page live → resubmit the site's sitemaps to Search Console
  // (gsc-manage throttles to once an hour per client; best effort).
  {
    const ping = fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/gsc-manage`, {
      method: "POST",
      headers: { Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "submit_sitemaps", client_id: client.id }),
      signal: AbortSignal.timeout(60_000),
    }).then((r) => r.body?.cancel()).catch(() => { /* Search Console not set up: fine */ });
    const er = (globalThis as any).EdgeRuntime;
    if (er?.waitUntil) er.waitUntil(ping);
  }

  // ── Trello: tag the account manager on the client's card ──
  const finish = async (status: string, detail = "") => {
    await supa.from("wp_publish_events").update({ trello_status: status, trello_detail: detail.slice(0, 400) || null }).eq("id", ev!.id);
    return json({ ok: true, trello: status, ...(detail ? { detail } : {}) });
  };
  const cardId = String(client.trello_card_id || "").trim();
  if (!/^[A-Za-z0-9]{6,32}$/.test(cardId)) return finish("no_card", "client has no Trello card — submit it to a specialist first");
  const KEY = await platformKey("TRELLO_KEY"), TOKEN = await platformKey("TRELLO_TOKEN");
  if (!KEY || !TOKEN) return finish("not_configured", "TRELLO_KEY / TRELLO_TOKEN not set");
  const auth = `key=${KEY}&token=${TOKEN}`;
  const trello = async (method: string, path: string, params: Record<string, string> = {}) => {
    const qs = new URLSearchParams(params).toString();
    const r = await fetch(`https://api.trello.com/1${path}?${auth}${qs ? "&" + qs : ""}`, { method, signal: AbortSignal.timeout(15_000) });
    const txt = await r.text();
    if (!r.ok) throw new Error(`Trello ${method} ${path.replace(/\/[A-Za-z0-9]{6,32}(\/|$)/, "/…$1")} → HTTP ${r.status}: ${txt.slice(0, 160)}`);
    try { return JSON.parse(txt); } catch { return txt; }
  };

  let amName = "", amEmail = "", handle = "";
  // Social media strategist for this client / partner group (Team & access).
  try {
    const { data: ss } = await supa.from("app_settings").select("value").eq("key", "social_strategists").maybeSingle();
    const v: any = ss?.value || {};
    const h = String((v.clients || {})[client.id] || (v.groups || {})[client.partner_group_id] || "").replace(/^@/, "").trim();
    if (h) { handle = h; amName = String(((v.people || []).find((x: any) => String(x?.trello || "").replace(/^@/, "") === h) || {}).name || ""); }
  } catch { /* settings missing: fall back to the account manager */ }
  if (!handle && client.partner_group_id) {
    const { data: g } = await supa.from("partner_groups").select("am_name, am_email").eq("id", client.partner_group_id).maybeSingle();
    amName = String(g?.am_name || ""); amEmail = String(g?.am_email || "").trim();
  }
  if (!handle && amEmail) {
    const { data: p } = await supa.from("profiles").select("name, trello_username").ilike("email", amEmail).maybeSingle();
    handle = String(p?.trello_username || "").replace(/^@/, "").trim();
    amName = amName || String(p?.name || "");
  }
  const warnings: string[] = [];
  if (handle) {
    // An @mention only notifies people on the card — add the AM first.
    try {
      const m = await trello("GET", `/members/${encodeURIComponent(handle)}`, { fields: "id" });
      if (m?.id) await trello("POST", `/cards/${cardId}/idMembers`, { value: m.id }).catch(() => { /* already on the card */ });
    } catch { warnings.push(`Trello user @${handle} not found`); }
  } else {
    warnings.push(amName ? `no Trello @username on ${amName}'s profile (Team & access)` : "no social media strategist or account manager set for this client/group");
  }

  const what = kind === "landing" || kind === "service" ? "page" : kind === "pillar" ? "pillar page" : kind === "blog" ? "blog post" : "post";
  const who = handle ? `@${handle}` : (amName ? `${amName}:` : "");
  const text = `${who} The scheduled ${what} for ${client.name || client.url} is now live: “${title}”${url ? `\n${url}` : ""}`.trim();
  try {
    await trello("POST", `/cards/${cardId}/actions/comments`, { text: text.slice(0, 1000) });
  } catch (e) {
    return finish("failed", String((e as any)?.message || e).replace(/\b(key|token)=[^&\s"']+/gi, "$1=***"));
  }
  return finish(handle && !warnings.length ? "posted" : "posted_untagged", warnings.join("; "));
});

// ── REGISTER ────────────────────────────────────────────────────────────────
async function register(supa: any, siteKey: string, body: any) {
  const site = String(body.site || "").trim().slice(0, 300);
  const host = hostOf(site);
  if (!/^https?:\/\//i.test(site) || !host) return json({ error: "site address required" }, 400);
  let origin = "";
  try { origin = new URL(site).origin; } catch { return json({ error: "bad site address" }, 400); }

  // Every client on this domain (www-insensitive). Duplicate client rows for
  // one site all get the key.
  const { data: all } = await supa.from("clients").select("id, name, url, status, wp_api_key").not("url", "is", null).limit(2000);
  const matches = (all || []).filter((c: any) => hostOf(String(c.url || "")) === host);
  if (!matches.length) return json({ error: `no SEO Platform client uses ${host}` }, 404);
  // Already on file (e.g. a reinstall that kept its key): nothing to prove or
  // save, but Search Console setup still runs below (idempotent; it's what
  // gets the site verified when the earlier connector couldn't place a tag).
  const already = matches.every((c: any) => c.wp_api_key === siteKey);
  const ids = matches.map((c: any) => c.id);

  // Prove the key belongs to this site: call its own /status with it.
  if (!already) {
  let rest = String(body.rest || "").trim();
  if (!/^https?:\/\//i.test(rest) || hostOf(rest) !== host) rest = origin + "/wp-json/seo-platform/v1/status";
  const probes = [rest, origin + "/?rest_route=/seo-platform/v1/status"];
  let proven = false, why = "";
  for (const u of probes) {
    try {
      const r = await fetch(u, { headers: { Authorization: `Bearer ${siteKey}`, "User-Agent": "Mozilla/5.0 (compatible; 44i-seo-platform/1.0)" }, signal: AbortSignal.timeout(20_000) });
      const j = await r.json().catch(() => null);
      if (r.ok && j && j.ok === true) { proven = true; break; }
      why = `the site answered HTTP ${r.status}`;
    } catch (e) { why = `couldn't reach the site (${String(e).slice(0, 120)})`; }
  }
  if (!proven) return json({ error: `couldn't confirm the key with the site: ${why}` }, 403);

  const { error: uErr } = await supa.from("clients").update({ wp_api_key: siteKey, wp_connected: true }).in("id", ids);
  if (uErr) { console.error("wp-events register", uErr); return json({ error: "could not save the connection" }, 500); }
  console.log("wp-events register", host, ids.length, String(body.plugin_version || ""));
  }

  // Search Console: property + verification tag (through this connector) +
  // sitemaps. Retries on Google's per-minute limit, which a fleet-wide
  // plugin update can hit.
  const setup = (async () => {
    for (const id of ids) {
      for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt) await new Promise((res) => setTimeout(res, 20_000 * attempt + Math.floor(Math.random() * 10_000)));
        try {
          const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/gsc-manage`, {
            method: "POST",
            headers: { Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`, "Content-Type": "application/json" },
            body: JSON.stringify({ action: "setup", client_id: id }),
            signal: AbortSignal.timeout(90_000),
          });
          const j: any = await r.json().catch(() => ({}));
          if (/429|quota|rate/i.test(String(j.code || "") + String(j.error || ""))) continue;
          break;
        } catch { /* try again */ }
      }
    }
  })();
  const er = (globalThis as any).EdgeRuntime;
  if (er?.waitUntil) er.waitUntil(setup);
  return json({ ok: true, clients: ids.length, ...(already ? { already: true } : {}) });
}
