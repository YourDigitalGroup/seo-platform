// ============================================================================
//  password-reset: "Forgot your password?" on the console sign-in screen
//  (console V5.76.0).
//    request {email}  If the address belongs to a staff profile, email a
//                     one-hour reset link (sent through Resend, like the other
//                     platform emails). The link is
//                     <console>/?reset=<token_hash>; the console exchanges it
//                     with verifyOtp(type 'recovery') and then sets the new
//                     password, so no Supabase redirect-URL setup is needed.
//  Always answers {ok:true} so the form never reveals whether an address has
//  an account. Limits: 3 links per address per hour, 30 per hour overall.
//  Called before sign-in, so it is deployed with verify_jwt off.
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
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]!));
const LOGO_URL = "https://seo.yourdigitalgroupresources.com/assets/email-logo.png";
const FROM_DEFAULT = "44i SEO Platform <noreply@mail.yourdigitalgroupresources.com>";
const KIND = "password_reset";

async function platformKey(name: string): Promise<string> {
  let v = "";
  try { const { data } = await admin().rpc("platform_key", { p_name: name }); if (typeof data === "string") v = data; } catch { /* fall back */ }
  return v || Deno.env.get(name) || "";
}

function emailHtml(name: string, link: string) {
  const btn = `<a href="${esc(link)}" style="display:inline-block;background:#629AD0;color:#FFFFFF;text-decoration:none;font-weight:700;font-size:14px;padding:12px 24px;border-radius:999px">Set a new password</a>`;
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"></head><body style="margin:0;padding:0;background:#EEF1F4">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#EEF1F4"><tr><td align="center" style="padding:24px 10px">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#FFFFFF;border-radius:18px;overflow:hidden;border-collapse:separate;font-family:Manrope,Segoe UI,Helvetica,Arial,sans-serif">
    <tr><td style="background:#2C4863;padding:22px 24px 20px">
      <img src="${LOGO_URL}" width="112" height="42" alt="44i Digital" style="display:block;border:0;width:112px;height:42px">
      <div style="font-size:22px;font-weight:700;line-height:1.25;color:#FFFFFF;margin-top:16px">Reset your password</div>
      <div style="font-size:14px;line-height:1.4;color:#C3D4E5;margin-top:4px">44i SEO Platform</div>
    </td></tr>
    <tr><td style="padding:22px 24px 26px;font-size:14px;line-height:1.6;color:#1F2933">
      <p style="margin:0 0 14px">Hi ${esc(name)},</p>
      <p style="margin:0 0 20px">Someone asked to reset the password for your console account. Click below to choose a new one. The link works once, for the next hour.</p>
      <p style="margin:0 0 22px">${btn}</p>
      <p style="margin:0;color:#6B7280;font-size:13px">Didn't ask for this? You can ignore this email. Your password stays the same.</p>
    </td></tr>
  </table></td></tr></table></body></html>`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only", version: VERSION }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    if (String(body.action || "request") !== "request") return json({ error: "unknown action" }, 400);
    const email = String(body.email || "").trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200) return json({ error: "Enter a valid email address." }, 400);
    const ok = json({ ok: true });
    const a = admin();

    // staff only: the address has to belong to a console profile
    const { data: prof } = await a.from("profiles").select("id, name, email").ilike("email", email.replace(/[\\%_]/g, (m) => "\\" + m)).limit(1).maybeSingle();
    if (!prof) return ok;

    // limits
    const hourAgo = new Date(Date.now() - 3600e3).toISOString();
    const { count: mine } = await a.from("notification_log").select("id", { count: "exact", head: true })
      .eq("kind", KIND).eq("recipient", email).gte("sent_at", hourAgo);
    if ((mine || 0) >= 3) return ok;
    const { count: all } = await a.from("notification_log").select("id", { count: "exact", head: true })
      .eq("kind", KIND).gte("sent_at", hourAgo);
    if ((all || 0) >= 30) return ok;

    const { data: st } = await a.from("notify_settings").select("console_url, from_address").eq("id", 1).maybeSingle();
    const base = String(st?.console_url || "https://seo.yourdigitalgroupresources.com/").replace(/\/?$/, "/");
    const from = st?.from_address || FROM_DEFAULT;

    const { data: gl, error: gErr } = await a.auth.admin.generateLink({ type: "recovery", email: String(prof.email || email) });
    const hashed = gl?.properties?.hashed_token;
    const log = async (sent: boolean, err: string | null) => {
      await a.from("notification_log").insert({ recipient: email, strategist_id: prof.id, kind: KIND, item_count: 1, item_keys: [], ok: sent, error: err, message_id: crypto.randomUUID(), subject: "Reset your password" });
    };
    if (gErr || !hashed) { await log(false, `generateLink: ${gErr?.message || "no token"}`); return ok; }

    const link = `${base}?reset=${encodeURIComponent(hashed)}`;
    const key = await platformKey("RESEND_API_KEY");
    if (!key) { await log(false, "RESEND_API_KEY is not set"); return ok; }
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [String(prof.email || email)], subject: "Reset your password", html: emailHtml(String(prof.name || "there").split(" ")[0], link) }),
    });
    await log(r.ok, r.ok ? null : `Resend ${r.status}: ${(await r.text()).slice(0, 300)}`);
    return ok;
  } catch (e) {
    console.error("password-reset", e);
    return json({ ok: true });
  }
});
