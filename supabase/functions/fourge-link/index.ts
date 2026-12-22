// ============================================================================
//  fourge-link Edge Function: Fourge sites and the SEO platform, connected.
//  What it answers is described at the top of core.js. This file says who is
//  calling.
//
//  Deploy with verify_jwt OFF: a site can't send a Supabase login. The gate:
//    a site        its own key (clients.wp_api_key); register proves a new one
//    the console   a signed-in staff account (a row in profiles)
//    the server    the service role key, checked with the auth server, because
//                  with verify_jwt off nobody else has checked it
// ============================================================================
import { createClient } from "npm:@supabase/supabase-js@2";
// @ts-ignore plain JS module, tested in node (test.mjs)
import { fromSite, fromStaff, VERSION } from "./core.js";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SVC = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

// The cron job sends the service key kept in Vault, which can be another valid
// one than this function's. Only a real one can list users.
async function isService(tok: string): Promise<boolean> {
  if (tok === SVC) return true;
  if (!/^(eyJ|sb_secret_)/.test(tok)) return false;
  try {
    const r = await fetch(`${SB_URL}/auth/v1/admin/users?page=1&per_page=1`, { headers: { apikey: tok, Authorization: `Bearer ${tok}` }, signal: AbortSignal.timeout(8000) });
    await r.body?.cancel();
    return r.status === 200;
  } catch { return false; }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);
  const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!tok) return json({ ok: false, error: "sign in required" }, 401);
  const db = createClient(SB_URL, SVC, { auth: { persistSession: false } });
  const er = (globalThis as any).EdgeRuntime;
  const ctx = { db, fetch: (u: string, o?: RequestInit) => fetch(u, o), now: () => Date.now(), later: (p: Promise<unknown>) => { if (er?.waitUntil) er.waitUntil(p); }, url: SB_URL, service: SVC, allowLocal: false };
  try {
    const body = await req.json().catch(() => ({}));
    let r: { status: number; body: unknown };
    if (/^[A-Za-z0-9]{24,128}$/.test(tok)) r = await fromSite(ctx, tok, body);          // no dots or underscores: never a login or a service key
    else if (await isService(tok)) {
      // the hourly job asks many sites; the scheduler doesn't wait for them
      if (body.action === "connect_all" && !body.wait && er?.waitUntil) {
        er.waitUntil(fromStaff(ctx, body, true).then((x: any) => console.log("fourge-link connect_all", JSON.stringify(x.body).slice(0, 2000))).catch((e: unknown) => console.error("fourge-link connect_all", e)));
        return json({ ok: true, started: true });
      }
      r = await fromStaff(ctx, body, true);
    }
    else {
      const { data } = await db.auth.getUser(tok);
      if (!data?.user) return json({ ok: false, error: "sign in required" }, 401);
      const { data: staff } = await db.from("profiles").select("id").eq("id", data.user.id).maybeSingle();
      if (!staff) return json({ ok: false, error: "staff only: this account has no staff profile" }, 403);
      r = await fromStaff(ctx, body, false);
    }
    return json(r.body, r.status);
  } catch (e) {
    console.error("fourge-link", VERSION, e);
    return json({ ok: false, error: "The SEO platform had a problem with that. Try again in a minute." }, 500);
  }
});
