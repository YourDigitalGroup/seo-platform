// ============================================================================
//  agent-api: API access for outside agents (console V5.79.0).
//
//  Each API key belongs to its own API user: an auth user with a super_admin
//  profile named "<name> (API)". The agent swaps its key for a normal
//  one-hour Supabase session for that user, then uses the same REST tables
//  and Edge Functions the console uses, under the same database rules (RLS).
//  Only a SHA-256 hash of each key is stored (public.api_keys); the key itself
//  is shown once, in the console, when it is created.
//
//  POST { action, ... }
//    token                      the agent's call. Send the key in the
//                               x-api-key header (or { api_key }). Returns
//                               { access_token, refresh_token, expires_at,
//                               supabase_url, anon_key, user }.
//    create  { name }           Super Admins: new API user + key (key shown once)
//    list                       Super Admins: every key, never the values
//    revoke  { id }             Super Admins: revoke a key; its API user is
//                               banned and its profile removed where possible
//  Deployed with verify_jwt off: "token" is called with only the API key.
//  The Super Admin actions check the caller's own session below.
// ============================================================================
import { createClient } from "npm:@supabase/supabase-js@2";

const VERSION = "1.0.0";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-api-key",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SVC = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const admin = () => createClient(SB_URL, SVC, { auth: { persistSession: false, autoRefreshToken: false } });
const EMAIL_DOMAIN = "mail.yourdigitalgroupresources.com";

async function sha256(s: string): Promise<string> {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
function randomToken(bytes: number): string {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...a)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function superAdmin(req: Request, a: any): Promise<{ id: string } | Response> {
  const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!tok) return json({ error: "sign in required" }, 401);
  const { data } = await a.auth.getUser(tok);
  if (!data?.user) return json({ error: "sign in required" }, 401);
  const { data: prof } = await a.from("profiles").select("role").eq("id", data.user.id).maybeSingle();
  if (prof?.role !== "super_admin") return json({ error: "Super Admins only" }, 403);
  return { id: data.user.id };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only", version: VERSION }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "token");
    const a = admin();

    // ── the agent's call: API key in, one-hour session out ─────────────────
    if (action === "token") {
      const key = String(req.headers.get("x-api-key") || body.api_key || "").trim();
      if (!/^seop_[A-Za-z0-9_-]{30,}$/.test(key)) return json({ error: "a valid API key is required (x-api-key header)" }, 401);
      const { data: row } = await a.from("api_keys").select("id, user_id, revoked_at, use_count").eq("key_hash", await sha256(key)).maybeSingle();
      if (!row || row.revoked_at) return json({ error: "this API key is not valid or was revoked" }, 401);
      const { data: u } = await a.auth.admin.getUserById(row.user_id);
      const email = u?.user?.email;
      if (!email) return json({ error: "the API user for this key no longer exists" }, 401);
      const { data: gl, error: gErr } = await a.auth.admin.generateLink({ type: "magiclink", email });
      const th = gl?.properties?.hashed_token;
      if (gErr || !th) return json({ error: "could not start a session: " + (gErr?.message || "no token") }, 500);
      const anon = createClient(SB_URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
      const { data: v, error: vErr } = await anon.auth.verifyOtp({ type: "magiclink", token_hash: th });
      if (vErr || !v?.session) return json({ error: "could not start a session: " + (vErr?.message || "no session") }, 500);
      await a.from("api_keys").update({ last_used_at: new Date().toISOString(), use_count: (row.use_count || 0) + 1 }).eq("id", row.id);
      const { data: prof } = await a.from("profiles").select("name, role").eq("id", row.user_id).maybeSingle();
      return json({
        access_token: v.session.access_token,
        refresh_token: v.session.refresh_token,
        expires_at: v.session.expires_at,
        expires_in: v.session.expires_in,
        token_type: "bearer",
        supabase_url: SB_URL,
        anon_key: ANON,
        user: { id: row.user_id, name: prof?.name || "", role: prof?.role || "" },
      });
    }

    // ── Super Admin actions (from the console) ─────────────────────────────
    const who = await superAdmin(req, a); if (who instanceof Response) return who;

    if (action === "list") {
      const { data, error } = await a.from("api_keys")
        .select("id, name, user_id, key_prefix, created_at, created_by, last_used_at, use_count, revoked_at")
        .order("created_at", { ascending: false });
      if (error) return json({ error: error.message }, 500);
      return json({ keys: data || [] });
    }

    if (action === "create") {
      const name = String(body.name || "").trim().slice(0, 60);
      if (!name) return json({ error: "give the key a name, like Dot" }, 400);
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "agent";
      const email = `api-${slug}-${randomToken(4).toLowerCase().replace(/[^a-z0-9]/g, "")}@${EMAIL_DOMAIN}`;
      const { data: cu, error: cErr } = await a.auth.admin.createUser({
        email, email_confirm: true, password: randomToken(36), user_metadata: { api_user: true, api_name: name },
      });
      if (cErr || !cu?.user) return json({ error: "could not create the API user: " + (cErr?.message || "unknown") }, 500);
      const uid = cu.user.id;
      const { error: pErr } = await a.from("profiles").upsert({ id: uid, name: `${name} (API)`, email, role: "super_admin", team: "admin" });
      if (pErr) { await a.auth.admin.deleteUser(uid); return json({ error: "could not create the API profile: " + pErr.message }, 500); }
      const key = "seop_" + randomToken(32);
      const { data: ins, error: kErr } = await a.from("api_keys")
        .insert({ name, user_id: uid, key_hash: await sha256(key), key_prefix: key.slice(0, 10), created_by: who.id })
        .select("id").single();
      if (kErr) { await a.from("profiles").delete().eq("id", uid); await a.auth.admin.deleteUser(uid); return json({ error: "could not save the key: " + kErr.message }, 500); }
      return json({ ok: true, id: ins.id, key, user_id: uid, note: "Copy this key now. It is not stored and can't be shown again." });
    }

    if (action === "revoke") {
      const id = String(body.id || "");
      const { data: row } = await a.from("api_keys").select("id, user_id, revoked_at").eq("id", id).maybeSingle();
      if (!row) return json({ error: "key not found" }, 404);
      if (!row.revoked_at) await a.from("api_keys").update({ revoked_at: new Date().toISOString(), revoked_by: who.id }).eq("id", id);
      // no new sessions for this API user; drop its staff profile so it loses
      // access straight away (kept only if other records still point at it)
      await a.auth.admin.updateUserById(row.user_id, { ban_duration: "876000h" });
      const { error: dErr } = await a.from("profiles").delete().eq("id", row.user_id);
      return json({ ok: true, profile_removed: !dErr });
    }

    return json({ error: "unknown action" }, 400);
  } catch (e) {
    console.error("agent-api", e);
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
