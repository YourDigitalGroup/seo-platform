// ============================================================================
//  notify-handoff: the account-setup emails (console V5.54.0).
//    handoff  {client_id}        AM finished the client-call intake → email the
//                                client's strategist: who handed off, goals,
//                                searches to win, the AM's note, one button to
//                                the guided setup.
//    question {client_id, text}  strategist ↔ AM: a question about the intake
//                                goes to the other side (strategist → the AM
//                                who handed off; AM → the strategist).
//    contract {client_id, text, am_email?}  a contract change (renewed,
//                                made evergreen, set to end) → the account
//                                manager: the one who handed off, else the
//                                partner group's AM (must be a staff profile),
//                                else the fallback address.
//  Callers: any staff member. These are one-off emails a person triggers, so
//  they don't wait on notify_settings.enabled. Same look and open/click
//  tracking as notify-strategists (notification_log kinds handoff/question).
// ============================================================================
import { createClient } from "npm:@supabase/supabase-js@2";

const VERSION = "1.1.0";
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

async function platformKey(name: string): Promise<string> {
  let v = "";
  try { const { data } = await admin().rpc("platform_key", { p_name: name }); if (typeof data === "string") v = data; } catch { /* fall back */ }
  return v || Deno.env.get(name) || "";
}
async function gate(req: Request): Promise<{ id: string; name: string; email: string; role: string } | Response> {
  const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!tok) return json({ error: "sign in required" }, 401);
  const a = admin();
  const { data } = await a.auth.getUser(tok);
  if (!data?.user) return json({ error: "sign in required" }, 401);
  const { data: prof } = await a.from("profiles").select("name, email, role").eq("id", data.user.id).maybeSingle();
  if (!prof) return json({ error: "staff only" }, 403);
  return { id: data.user.id, name: String(prof.name || prof.email || "A teammate"), email: String(prof.email || ""), role: String(prof.role || "") };
}

const GOALS: Record<string, string> = {
  calls: "More phone calls", leads: "More form leads / quote requests", bookings: "More booked appointments",
  visits: "More store / office visits", awareness: "Be known as the go-to name locally", hiring: "Hire people", other: "Other",
};

function shell(title: string, sub: string, inner: string) {
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"></head><body style="margin:0;padding:0;background:#EEF1F4">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#EEF1F4"><tr><td align="center" style="padding:24px 10px">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#FFFFFF;border-radius:18px;overflow:hidden;border-collapse:separate;font-family:Manrope,Segoe UI,Helvetica,Arial,sans-serif">
    <tr><td style="background:#2C4863;padding:22px 24px 20px">
      <img src="${LOGO_URL}" width="112" height="42" alt="44i Digital" style="display:block;border:0;width:112px;height:42px">
      <div style="font-size:22px;font-weight:700;line-height:1.25;color:#FFFFFF;margin-top:16px">${esc(title)}</div>
      <div style="font-size:14px;line-height:1.4;color:#C3D4E5;margin-top:4px">${esc(sub)}</div>
    </td></tr>
    <tr><td style="padding:20px 24px 24px;font-size:14px;line-height:1.55;color:#1F2933">${inner}</td></tr>
  </table></td></tr></table>{{PIXEL}}</body></html>`;
}
const btn = (href: string, label: string) =>
  `<a href="${esc(href)}" style="display:inline-block;background:#629AD0;color:#FFFFFF;text-decoration:none;font-weight:700;font-size:14px;padding:11px 22px;border-radius:999px">${esc(label)}</a>`;
const fact = (label: string, value: string) => value
  ? `<tr><td style="padding:6px 0;font-size:12px;color:#6B7280;width:150px;vertical-align:top">${esc(label)}</td><td style="padding:6px 0;font-size:14px;color:#1F2933">${esc(value)}</td></tr>` : "";

// ── open / click tracking (email-track verifies the same signature) ────────
let _tk: CryptoKey | null = null;
async function sig(msg: string): Promise<string> {
  if (!_tk) _tk = await crypto.subtle.importKey("raw", new TextEncoder().encode(SVC + "|email-track"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const b = await crypto.subtle.sign("HMAC", _tk, new TextEncoder().encode(msg));
  return [...new Uint8Array(b)].slice(0, 16).map((x) => x.toString(16).padStart(2, "0")).join("");
}
async function track(html: string, mid: string): Promise<string> {
  const T = `${SB_URL}/functions/v1/email-track`;
  const hrefs: string[] = [];
  html.replace(/href="(https?:\/\/[^"]+)"/g, (_m, u) => { hrefs.push(u); return ""; });
  const map = new Map<string, string>();
  let i = 0;
  for (const raw of hrefs) {
    if (map.has(raw)) continue;
    const u = raw.replace(/&amp;/g, "&");
    const n = i++;
    map.set(raw, `${T}?m=${mid}&i=${n}&u=${encodeURIComponent(u)}&s=${await sig(`${mid}|${n}|${u}`)}`);
  }
  let out = html.replace(/href="(https?:\/\/[^"]+)"/g, (_m, u) => `href="${esc(map.get(u) || u)}"`);
  out = out.replace("{{PIXEL}}", `<img src="${T}?m=${mid}&o=1&s=${await sig(`${mid}|open`)}" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0">`);
  return out;
}

async function sendEmail(from: string, to: string, subject: string, html: string, replyTo = "scott@44interactive.com"): Promise<{ ok: boolean; error?: string }> {
  const key = await platformKey("RESEND_API_KEY");
  if (!key) return { ok: false, error: "RESEND_API_KEY is not set (Team & access → API keys)" };
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [to], subject, html, reply_to: replyTo }),
  });
  if (r.ok) return { ok: true };
  return { ok: false, error: `Resend ${r.status}: ${(await r.text()).slice(0, 300)}` };
}
async function sendTracked(from: string, to: string, subject: string, html: string, log: { strategist_id: string | null; kind: string; keys: string[]; replyTo?: string }) {
  const mid = crypto.randomUUID();
  const r = await sendEmail(from, to, subject, await track(html, mid), log.replyTo || undefined);
  await admin().from("notification_log").insert({ recipient: to, strategist_id: log.strategist_id, kind: log.kind, item_count: log.keys.length, item_keys: log.keys, ok: r.ok, error: r.error || null, message_id: mid, subject });
  return r;
}


Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const who = await gate(req); if (who instanceof Response) return who;
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "");
    const client_id = String(body.client_id || "");
    if (!client_id) return json({ error: "client_id required" }, 400);
    const a = admin();
    const { data: c } = await a.from("clients").select("id, name, url, market, strategist_id, intake, setup").eq("id", client_id).maybeSingle();
    if (!c) return json({ error: "client not found" }, 404);
    const { data: st } = await a.from("notify_settings").select("console_url, from_address, fallback_email").eq("id", 1).maybeSingle();
    const base = String(st?.console_url || "https://seo.yourdigitalgroupresources.com/").replace(/\/?$/, "/");
    const from = st?.from_address || FROM_DEFAULT;
    const iv: any = c.intake || {}, setup: any = c.setup || {};
    const name = c.name || c.url;

    if (action === "handoff") {
      if (!c.strategist_id) return json({ error: "pick the strategist first" }, 400);
      const { data: sp } = await a.from("profiles").select("name, email").eq("id", c.strategist_id).maybeSingle();
      const to = String(sp?.email || st?.fallback_email || "");
      if (!/@/.test(to)) return json({ error: "the strategist has no email on file" }, 400);
      const kws: string[] = [];
      for (let n = 1; n <= 40; n++) { const k = String(iv["kw" + n] || "").trim(); if (k) kws.push(k + (iv["kwl" + n] ? ` (${iv["kwl" + n]})` : "")); }
      const goal = [GOALS[String(iv.goal_primary || "")] || "", iv.goal_detail || ""].filter(Boolean).join(": ");
      const note = String(setup?.am?.note || body.note || "").trim();
      const link = `${base}?client=${encodeURIComponent(client_id)}&go=guide`;
      const inner = `<p style="margin:0 0 14px"><b>${esc(who.name)}</b> finished the client call for <b>${esc(name)}</b> and handed the account to you.</p>
        ${note ? `<div style="background:#F6F6F8;border-radius:12px;padding:12px 14px;margin:0 0 16px"><div style="font-size:11px;color:#6B7280;text-transform:uppercase;letter-spacing:.04em">Note from ${esc(who.name)}</div><div style="margin-top:4px;white-space:pre-wrap">${esc(note)}</div></div>` : ""}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px">
          ${fact("Website", String(c.url || ""))}${fact("Market", String(c.market || ""))}${fact("Main goal", goal)}
          ${fact("Success in 90 days", String(iv.success_90d || ""))}${fact("Searches to win", kws.slice(0, 8).join(", ") + (kws.length > 8 ? ` +${kws.length - 8} more` : ""))}
          ${fact("Competitors", String(iv.competitors || "").split(/\n+/).filter(Boolean).slice(0, 5).join(", "))}
        </table>
        <p style="margin:0 0 18px">The guided setup walks you through each step: check the facts, connect the site, run the audit, approve month-1 content, then schedule the posts on the site.</p>
        ${btn(link, "Start guided setup")}`;
      const html = shell(`New account: ${name}`, `Handed off by ${who.name}`, inner);
      const r = await sendTracked(from, to, `New account handed to you: ${name}`, html, { strategist_id: c.strategist_id, kind: "handoff", keys: [`handoff:${client_id}`], replyTo: who.email || undefined });
      return json({ ok: r.ok, to, error: r.error, version: VERSION });
    }

    if (action === "question") {
      const text = String(body.text || "").trim().slice(0, 2000);
      if (!text) return json({ error: "write the question first" }, 400);
      // strategist asking → the AM who handed off (else the fallback); anyone else → the strategist
      let to = "", toId: string | null = null;
      if (who.role === "strategist") {
        const amId = setup?.am?.done_by || setup?.am?.started_by || null;
        if (amId) { const { data: p } = await a.from("profiles").select("email").eq("id", amId).maybeSingle(); to = String(p?.email || ""); }
        if (!to) to = String(st?.fallback_email || "");
      } else {
        toId = c.strategist_id || null;
        if (toId) { const { data: p } = await a.from("profiles").select("email").eq("id", toId).maybeSingle(); to = String(p?.email || ""); }
      }
      if (!/@/.test(to)) return json({ error: "nobody to send it to: the client needs a strategist and an account manager on the handoff" }, 400);
      const link = `${base}?client=${encodeURIComponent(client_id)}&go=${who.role === "strategist" ? "intake" : "guide"}`;
      const inner = `<p style="margin:0 0 12px"><b>${esc(who.name)}</b> has a question about <b>${esc(name)}</b>:</p>
        <div style="background:#F6F6F8;border-radius:12px;padding:12px 14px;margin:0 0 18px;white-space:pre-wrap">${esc(text)}</div>
        <p style="margin:0 0 18px">Answer it in the platform so it stays with the account (or reply to this email).</p>${btn(link, "Open the account")}`;
      const html = shell(`Question about ${name}`, `From ${who.name}`, inner);
      const r = await sendTracked(from, to, `Question about ${name}`, html, { strategist_id: toId, kind: "question", keys: [`question:${client_id}`], replyTo: who.email || undefined });
      return json({ ok: r.ok, to, error: r.error, version: VERSION });
    }
    if (action === "contract") {
      const text = String(body.text || "").trim().slice(0, 1000);
      if (!text) return json({ error: "nothing to report" }, 400);
      let to = "";
      const amId = setup?.am?.done_by || setup?.am?.started_by || null;
      if (amId) { const { data: p } = await a.from("profiles").select("email").eq("id", amId).maybeSingle(); to = String(p?.email || ""); }
      const amEmail = String(body.am_email || "").trim().toLowerCase();
      if (!to && /@/.test(amEmail)) { const { data: p } = await a.from("profiles").select("email").ilike("email", amEmail).maybeSingle(); to = String(p?.email || ""); }
      if (!to) to = String(st?.fallback_email || "");
      if (!/@/.test(to)) return json({ error: "no account manager on file for this client" }, 400);
      const link = `${base}?client=${encodeURIComponent(client_id)}`;
      const inner = `<p style="margin:0 0 12px"><b>${esc(who.name)}</b> changed the contract for <b>${esc(name)}</b>:</p>
        <div style="background:#F6F6F8;border-radius:12px;padding:12px 14px;margin:0 0 18px;white-space:pre-wrap">${esc(text)}</div>
        <p style="margin:0 0 18px">If this isn't right, it can be undone from the client's Report and renew step.</p>${btn(link, "Open the account")}`;
      const html = shell(`Contract change: ${name}`, `By ${who.name}`, inner);
      const r = await sendTracked(from, to, `Contract change: ${name}`, html, { strategist_id: null, kind: "contract", keys: [`contract:${client_id}`], replyTo: who.email || undefined });
      return json({ ok: r.ok, to, error: r.error, version: VERSION });
    }
    return json({ error: "unknown action" }, 400);
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
