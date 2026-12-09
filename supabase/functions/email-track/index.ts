// ============================================================================
//  email-track: open pixel and click redirects for the strategist emails
//  (notify-strategists). Public (verify_jwt off): mail clients and people
//  hit it without a login. Every URL is signed by notify-strategists with a
//  key derived from the service role key, so this can't be used as an open
//  redirect and nobody can fake an open or click for another email.
//    GET ?m=<message id>&o=1&s=<sig>              → 1x1 gif, records an open
//    GET ?m=<message id>&i=<n>&u=<url>&s=<sig>    → 302 to url, records a click
// ============================================================================
import { createClient } from "npm:@supabase/supabase-js@2";

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SVC = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const GIF = Uint8Array.from(atob("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"), (ch) => ch.charCodeAt(0));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let _tk: CryptoKey | null = null;
async function sig(msg: string): Promise<string> {
  if (!_tk) _tk = await crypto.subtle.importKey("raw", new TextEncoder().encode(SVC + "|email-track"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const b = await crypto.subtle.sign("HMAC", _tk, new TextEncoder().encode(msg));
  return [...new Uint8Array(b)].slice(0, 16).map((x) => x.toString(16).padStart(2, "0")).join("");
}
function same(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
const pixel = () => new Response(GIF, { headers: { "Content-Type": "image/gif", "Cache-Control": "no-store, max-age=0" } });

Deno.serve(async (req) => {
  const q = new URL(req.url).searchParams;
  const m = q.get("m") || "", s = q.get("s") || "";
  const ua = (req.headers.get("user-agent") || "").slice(0, 300);
  const record = (row: Record<string, unknown>) =>
    createClient(SB_URL, SVC, { auth: { persistSession: false } }).from("notification_events").insert({ message_id: m, user_agent: ua, ...row }).then(() => {}, () => {});
  if (q.get("o")) {
    if (UUID.test(m) && same(s, await sig(`${m}|open`))) await record({ kind: "open" });
    return pixel();
  }
  const i = q.get("i") || "", u = q.get("u") || "";
  if (!UUID.test(m) || !/^\d{1,4}$/.test(i) || !/^https?:\/\//i.test(u) || !same(s, await sig(`${m}|${i}|${u}`))) {
    return new Response("This link is not valid.", { status: 400, headers: { "Content-Type": "text/plain" } });
  }
  await record({ kind: "click", link_index: Number(i), url: u.slice(0, 2000) });
  return new Response(null, { status: 302, headers: { Location: u, "Cache-Control": "no-store" } });
});
