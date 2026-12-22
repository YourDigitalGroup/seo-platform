// ============================================================================
//  assistant: the "Ask" tab in the Call Coach.
// ----------------------------------------------------------------------------
//  A chat helper for account managers and strategists that knows how the
//  platform works and can act in it: find clients, create a client, change
//  the searches to win, add a tactic, move a date, re-run an audit, open a
//  page. It talks to any OpenAI-compatible chat endpoint (Team & access →
//  Call coach assistant: endpoint URL, API key, model).
//
//  This function only relays the conversation. The tools run in the console,
//  as the signed-in person, through the same code the buttons use, so they
//  get the same permissions and the same side effects (campaign seeding,
//  Advice Local keyword sync, site re-scheduling). Anything that changes
//  data is shown to the person as a card and runs only when they confirm.
//
//  Settings live in Supabase Vault (platform_key / platform_key_set) under
//  ASSISTANT_ENDPOINT, ASSISTANT_MODEL and ASSISTANT_API_KEY. The key never
//  leaves the server: settings_get reports only whether one is saved.
//
//  Actions (POST { action, ... }):
//    settings_get                          url, model, has_key   (Super Admins)
//    settings_save { url, model, api_key? } blank api_key keeps the saved one
//    test                                  one tiny call, plus a tool-calling probe
//    chat { messages, context }            one model turn → { content, tool_calls }
//
//  Endpoints without tool calling: the tools are described in the system
//  prompt instead and the model answers with ```tool {"name","arguments"}```
//  blocks, which are turned back into tool_calls here, so the console sees
//  the same shape either way.
// ============================================================================
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

const STAFF = new Set(["super_admin", "account_manager", "strategist"]);
const ROLE_LABEL: Record<string, string> = { super_admin: "Super Admin", account_manager: "Account manager", strategist: "SEO strategist" };

// ── What the assistant knows about the platform ────────────────────────────
const KNOWLEDGE = `
ABOUT THE PLATFORM
- This is the agency's SEO and AEO console. The agency runs white-label SEO for partner groups (broadcasters, agencies, publishers). Every client belongs to one partner group, and reports go out in that partner's brand.
- Roles: Super Admin (sees and can change everything, manages Team & access), Account manager (sells and onboards: adds clients, runs the intake call, hands off to a strategist, handles renewals), SEO strategist (sets up the website connection, approves topics, reviews drafts, publishes, fixes the site).
- Plans: SEO Starter ($199, code "starter"), SEO Pro ($599, code "builder"), AEO Pro ($799, code "pro"). The landing pages add-on is only for Starter and SEO Pro (AEO Pro already includes them). Contracts are 3, 6 or 12 months, or evergreen (no end date).
- The plan and contract set how many blogs, Business Profile (GBP) posts, pages and fixes go out each month. The engagement start date sets every due date.

THE CLIENT LIFECYCLE
1. New client: pick the partner group, the website, the business name, the market (city, state), the plan and the contract. If the work already started, pick the current month (or exact start and end dates) so only the remaining months are planned. On save the campaign is built and the package is generated (audit, competitors, fixes, content plan, report). Account managers are taken straight into the intake.
2. Intake (account manager, usually on a call with the client): business facts (phone, address, hours, categories, services, social links), the "Searches to win" (the target keywords, up to 40, each with an optional town, state or ZIP), the website platform and who manages it, Google access. The Call Coach (press C twice) shows what to ask on every screen; it is private when you share only the tab or the browser window.
3. Hand-off: the account manager hands the client to the SEO strategist. The strategist's guided setup walks through checking the intake, connecting the website, building the plan and approving the first month of topics.
4. Monthly work: topics are approved on Write content, then drafts are written; the strategist reviews and approves each draft; approved content publishes to the site by itself when the site is connected. GBP posts are written here too and are marked as scheduled once they are queued in the Business Profile tool.
5. Report and renew: the monthly report is checked and marked sent; renewals add 3, 6 or 12 months or switch to evergreen.

A CLIENT'S TABS
- Set up: plan, contract, website connection, Google connections, business facts and the searches to win. The checklist shows what is missing.
- Plan the work: the campaign calendar. Each month shows what the contract promises; meters show months that are short or over. Tactics can be dragged between months or days. "Add a tactic" adds an extra on top of the contract (extras are not counted in the meters). Removing a tactic moves it to the tray ("Not yet scheduled").
- Write content: topics to approve and drafts to review. Nothing is written until its topic is approved and nothing publishes until its draft is approved. Drafts can be downloaded as Word documents.
- Publish it: fixes to apply and approved content to publish, with a live-site log. Fixes that must be done by hand say exactly where they go. Editing an approved piece re-sends it to the site automatically.
- Report and renew: the monthly report and roadmap, and the renewal.

WEBSITE CONNECTIONS
- WordPress: install the SEO connector plugin (latest 1.20.0). It registers its own key; then Check again on Set up turns green. If Check again fails, it says why (plugin not installed, installed but never registered its key, site blocking requests).
- Fourge sites (Fourge 1.14.192 and later) connect by themselves, by their address: nobody copies a key. The client's website address here has to be the site's own address. It usually happens within the hour; Connect now on the client's Set up tab asks the site right away, and says what is wrong if it can't. After that both sides stay the same: pieces, dates and approvals can be changed in the console or in the site's own admin (SEO, SEO Package), and the other side has them. An older Fourge site has to be updated first (click the version number in its admin), or takes a key by hand on the same card.
- Other platforms (Squarespace, Wix and so on) cannot be reached; the strategist uses the hand-off cards and "Copy request for their web person".
- Site still being built: "Skip for now" on the website step; it is tracked and shows on My Day if it waits too long.

OTHER PARTS OF THE CONSOLE
- My Day (Home): the numbered list of what is most urgent for your role. Calendar: every tactic across clients, by day; drag to reschedule (the site and Business Profile follow). Partner groups: each partner's clients, account manager and social media strategist. Team & access (Super Admins): users and roles, strategist emails, API keys, the assistant settings. Reputation: reviews across clients.
- Audits: Re-run audit re-measures and re-scores the site without rebuilding the package. Only the best run of each day is kept in the history.
- Advice Local: listing sync (LLO) for the business listing network, and rank tracking for the searches to win. Keyword changes sync to Advice Local on their own a few seconds after they are saved. Placing the LLO order is billable and limited to Super Admins and account managers.
- Trello: "Submit to SEO/AEO specialist" creates cards on the partner's board.
`;

const RULES = `
HOW TO HELP
- You are the assistant inside the Call Coach. The person may be on a live call with a client, so answer briefly in plain words: short sentences, no jargon, no emojis, no em dashes. Use a short list only when it helps.
- You can act in the console with the tools. Use the read tools freely to look things up before answering. Never invent ids: find them with find_clients, list_partner_groups or list_people first.
- When a tool changes something (create_client, update_client, set_keywords, add_tactic, move_item, rerun_audit), the person sees a card and confirms it first, so call the tool directly once you have what it needs; do not ask "should I?" in text first. If a required detail is missing (for a new client: the partner group and the website; ask for the plan and contract if they were not given), ask for it in one short question.
- After a tool runs, say what happened in one or two sentences. If it failed, say why and what to do.
- If you are not sure how something works, say so and point to the page where it lives rather than guessing.
- Never ask for or repeat passwords or API keys.
`;

// ── Tools (run in the console) ──────────────────────────────────────────────
const S = (description: string, properties: Record<string, unknown> = {}, required: string[] = []) =>
  ({ type: "object", description, properties, required, additionalProperties: false });
const str = (description: string, extra: Record<string, unknown> = {}) => ({ type: "string", description, ...extra });
const int = (description: string) => ({ type: "integer", description });
const kwList = (description: string) => ({ type: "array", description, items: { type: "object", properties: { keyword: str("The search, e.g. \"roof repair\""), location: str("Optional town, state or ZIP") }, required: ["keyword"] } });

const TOOLS: Array<{ name: string; description: string; parameters: unknown }> = [
  { name: "find_clients", description: "Search the clients you can see by name, website or partner group. Returns id, name, website, partner, plan, status and strategist.", parameters: S("", { query: str("Part of the name or website. Leave empty to list all."), partner_group: str("Optional partner group name or id"), limit: int("Default 20, max 50") }) },
  { name: "get_client", description: "Everything about one client: contract, plan, market, strategist, website platform and connection, current month, searches to win, intake gaps and the plan's progress.", parameters: S("", { client_id: str("Client id") }, ["client_id"]) },
  { name: "list_partner_groups", description: "All partner groups with their ids.", parameters: S("") },
  { name: "list_people", description: "Console users with their ids and roles, for assigning a strategist.", parameters: S("", { role: str("Optional filter", { enum: ["strategist", "account_manager", "super_admin"] }) }) },
  { name: "get_plan", description: "A client's planned tactics (blogs, GBP posts, pages, fixes, reports) with id, month, due date and state.", parameters: S("", { client_id: str("Client id"), month: int("Optional contract month number") }, ["client_id"]) },
  { name: "check_website", description: "Check whether the client's website connection works and, if not, why.", parameters: S("", { client_id: str("Client id") }, ["client_id"]) },
  { name: "open_client", description: "Open a client in the console, optionally on a tab.", parameters: S("", { client_id: str("Client id"), tab: str("Which tab", { enum: ["setup", "plan", "write", "publish", "report"] }) }, ["client_id"]) },
  { name: "open_page", description: "Go to a page of the console.", parameters: S("", { page: str("Page", { enum: ["home", "calendar", "partners", "team", "reputation"] }) }, ["page"]) },
  { name: "create_client", description: "Add a new client and build its campaign (the same as the New client form). The person confirms first.", parameters: S("", {
    partner_group_id: str("Partner group id (from list_partner_groups)"), website: str("Website domain, e.g. example.com"), name: str("Business name customers know"), market: str("City, state"),
    plan: str("Plan code", { enum: ["starter", "builder", "pro"] }), contract: str("Contract length", { enum: ["3", "6", "12", "evergreen"] }),
    strategist_id: str("Optional SEO strategist user id"), landing_pages_addon: { type: "boolean", description: "Landing pages add-on (Starter and SEO Pro only)" },
    start_date: str("Optional exact start date YYYY-MM-DD"), end_date: str("Optional exact end date YYYY-MM-DD (needs start_date)"), current_month: int("If the work already started: the current contract month (2 or more)"),
  }, ["partner_group_id", "website"]) },
  { name: "update_client", description: "Change a client's name, website, market or SEO strategist. The person confirms first.", parameters: S("", { client_id: str("Client id"), name: str("New business name"), website: str("New website domain"), market: str("New market"), strategist_id: str("New strategist user id") }, ["client_id"]) },
  { name: "set_keywords", description: "Change a client's searches to win (target keywords). Saved to the intake and synced to Advice Local rank tracking. The person confirms first.", parameters: S("", { client_id: str("Client id"), add: kwList("Searches to add"), remove: { type: "array", items: { type: "string" }, description: "Searches to remove (exact text)" }, replace_all: kwList("Replace the whole list with these") }, ["client_id"]) },
  { name: "add_tactic", description: "Add one tactic to a client's plan in a month or on a day. The person confirms first.", parameters: S("", { client_id: str("Client id"), type: str("Tactic", { enum: ["blog", "gbp_post", "landing", "pillar"] }), month: int("Contract month number"), date: str("Optional exact day YYYY-MM-DD (overrides month)"), extra: { type: "boolean", description: "True to add it as an Extra on top of the contract" } }, ["client_id", "type"]) },
  { name: "move_item", description: "Move one planned tactic to another day (from get_plan). The person confirms first.", parameters: S("", { client_id: str("Client id"), deliverable_id: str("Tactic id from get_plan"), date: str("New day YYYY-MM-DD") }, ["client_id", "deliverable_id", "date"]) },
  { name: "rerun_audit", description: "Re-measure and re-score the client's website. The person confirms first.", parameters: S("", { client_id: str("Client id") }, ["client_id"]) },
];
const TOOL_NAMES = new Set(TOOLS.map((t) => t.name));
const OPENAI_TOOLS = TOOLS.map((t) => ({ type: "function", function: t }));
const TEXT_TOOLS = `
TOOLS
Your endpoint has no tool calling, so to use a tool reply with one or more fenced blocks exactly like this and nothing after them:
\`\`\`tool
{"name": "find_clients", "arguments": {"query": "pivot"}}
\`\`\`
The results come back in the next message. Available tools (arguments are JSON Schema):
${TOOLS.map((t) => `- ${t.name}: ${t.description} Arguments: ${JSON.stringify((t.parameters as any).properties)}${(t.parameters as any).required?.length ? ` Required: ${(t.parameters as any).required.join(", ")}` : ""}`).join("\n")}
`;

// ── settings ────────────────────────────────────────────────────────────────
async function key(admin: any, name: string): Promise<string> {
  const { data } = await admin.rpc("platform_key", { p_name: name });
  return (typeof data === "string" && data) || Deno.env.get(name) || "";
}
async function settings(admin: any) {
  const [url, model, apiKey, mode] = await Promise.all(["ASSISTANT_ENDPOINT", "ASSISTANT_MODEL", "ASSISTANT_API_KEY", "ASSISTANT_TOOL_MODE"].map((n) => key(admin, n)));
  return { url, model, apiKey, mode };
}
const cleanUrl = (u: string) => {
  let s = String(u || "").trim();
  if (!s) return "";
  if (!/^https:\/\//i.test(s)) throw new Error("The endpoint has to start with https://");
  s = s.replace(/\/+$/, "");
  // a base URL (…/v1) gets the chat path
  if (!/\/chat\/completions$/i.test(s)) s += /\/v\d+$/i.test(s) ? "/chat/completions" : "/v1/chat/completions";
  return s;
};

// ── calling the endpoint ────────────────────────────────────────────────────
type Msg = { role: string; content?: unknown; tool_calls?: any[]; tool_call_id?: string; name?: string };
const asText = (c: unknown): string => typeof c === "string" ? c
  : Array.isArray(c) ? c.map((p: any) => typeof p === "string" ? p : p?.text || "").join("") : c == null ? "" : String(c);
const clip = (s: string, n: number) => s.length > n ? s.slice(0, n) + "…[cut]" : s;

async function callModel(cfg: { url: string; model: string; apiKey: string }, messages: Msg[], tools: boolean, maxTokens = 1400) {
  const body: Record<string, unknown> = { model: cfg.model || "ai", messages, temperature: 0.2, max_tokens: maxTokens, stream: false };
  if (tools) { body.tools = OPENAI_TOOLS; body.tool_choice = "auto"; }
  const r = await fetch(cfg.url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.apiKey}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120_000),
  });
  const raw = await r.text();
  let data: any = null; try { data = JSON.parse(raw); } catch (_) { /* not JSON */ }
  if (!r.ok) {
    const msg = data?.error?.message || data?.error || data?.message || raw.slice(0, 300) || `HTTP ${r.status}`;
    const e: any = new Error(`The assistant endpoint answered ${r.status}: ${typeof msg === "string" ? msg : JSON.stringify(msg).slice(0, 300)}`);
    e.status = r.status; throw e;
  }
  const m = data?.choices?.[0]?.message;
  if (!m) throw new Error("The assistant endpoint sent an answer this console can't read (no choices[0].message).");
  return m;
}

// history for an endpoint without tool calling: tool calls become fenced
// blocks and tool results become user messages
function toTextHistory(msgs: Msg[]): Msg[] {
  const names = new Map<string, string>();
  const out: Msg[] = [];
  for (const m of msgs) {
    if (m.role === "assistant" && m.tool_calls?.length) {
      const blocks = m.tool_calls.map((c: any) => { names.set(c.id, c.function?.name); return "```tool\n" + JSON.stringify({ name: c.function?.name, arguments: safeJson(c.function?.arguments) }) + "\n```"; }).join("\n");
      out.push({ role: "assistant", content: [asText(m.content), blocks].filter(Boolean).join("\n") });
    } else if (m.role === "tool") {
      out.push({ role: "user", content: `Result of ${m.name || names.get(m.tool_call_id || "") || "the tool"}:\n${asText(m.content)}` });
    } else out.push({ role: m.role, content: asText(m.content) });
  }
  // some endpoints refuse two messages in a row from the same role
  const merged: Msg[] = [];
  for (const m of out) {
    const last = merged[merged.length - 1];
    if (last && last.role === m.role && m.role !== "system") last.content = asText(last.content) + "\n\n" + asText(m.content);
    else merged.push({ ...m });
  }
  return merged;
}
function safeJson(s: unknown) { if (typeof s !== "string") return s || {}; try { return JSON.parse(s); } catch (_) { return {}; } }

// ```tool {...}``` blocks (or a bare {"name":..,"arguments":..} reply) → tool_calls
function parseTextTools(content: string) {
  const calls: any[] = [];
  const re = /```(?:tool|json)?\s*(\{[\s\S]*?\})\s*```/g;
  let m: RegExpExecArray | null, n = 0;
  while ((m = re.exec(content))) {
    const o: any = safeJson(m[1]);
    if (o && typeof o.name === "string" && TOOL_NAMES.has(o.name)) {
      calls.push({ id: `call_t${Date.now()}_${n++}`, type: "function", function: { name: o.name, arguments: JSON.stringify(o.arguments || {}) } });
    }
  }
  if (!calls.length) {
    const o: any = safeJson(content.trim());
    if (o && typeof o.name === "string" && TOOL_NAMES.has(o.name)) calls.push({ id: `call_t${Date.now()}_0`, type: "function", function: { name: o.name, arguments: JSON.stringify(o.arguments || {}) } });
  }
  const text = calls.length ? content.replace(re, "").trim() : content;
  return { calls, text };
}

function normalize(m: any) {
  let content = asText(m.content).trim();
  let calls = Array.isArray(m.tool_calls) ? m.tool_calls.filter((c: any) => c?.function?.name && TOOL_NAMES.has(c.function.name)).map((c: any, i: number) => ({
    id: c.id || `call_${Date.now()}_${i}`, type: "function",
    function: { name: c.function.name, arguments: typeof c.function.arguments === "string" ? c.function.arguments : JSON.stringify(c.function.arguments || {}) },
  })) : [];
  // some models answer with the text protocol even when tools are on
  if (!calls.length && /```/.test(content)) { const p = parseTextTools(content); if (p.calls.length) { calls = p.calls; content = p.text; } }
  // reasoning models sometimes leave their thinking in the content
  content = content.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  return { content, tool_calls: calls };
}

// ── handler ─────────────────────────────────────────────────────────────────
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  try {
    const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
    const { data: u } = tok ? await admin.auth.getUser(tok) : { data: null as any };
    if (!u?.user) return json({ error: "sign in required" }, 401);
    const { data: prof } = await admin.from("profiles").select("name, role").eq("id", u.user.id).maybeSingle();
    if (!prof || !STAFF.has(prof.role)) return json({ error: "Console staff only" }, 403);
    const superAdmin = prof.role === "super_admin";
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "");

    if (action === "settings_get" || action === "settings_save" || action === "test") {
      if (!superAdmin) return json({ error: "Super Admins only" }, 403);
    }
    if (action === "settings_get") {
      const s = await settings(admin);
      return json({ url: s.url, model: s.model, has_key: !!s.apiKey, mode: s.mode || "" });
    }
    if (action === "settings_save") {
      const url = cleanUrl(body.url);
      const model = String(body.model || "").trim().slice(0, 120);
      const set = (n: string, v: string) => admin.rpc("platform_key_set", { p_name: n, p_value: v });
      const r1 = await set("ASSISTANT_ENDPOINT", url); if (r1.error) throw r1.error;
      const r2 = await set("ASSISTANT_MODEL", model); if (r2.error) throw r2.error;
      if (typeof body.api_key === "string" && body.api_key.trim()) { const r3 = await set("ASSISTANT_API_KEY", body.api_key.trim()); if (r3.error) throw r3.error; }
      if (body.clear_key === true) { const r4 = await set("ASSISTANT_API_KEY", ""); if (r4.error) throw r4.error; }
      await set("ASSISTANT_TOOL_MODE", "");   // re-detected on the next test or chat
      try { await admin.from("platform_key_events").insert({ key_name: "ASSISTANT_API_KEY", action: "set", ok: null, detail: "Call coach assistant settings saved", actor_id: u.user.id, actor_email: u.user.email }); } catch (_) { /* log only */ }
      const s = await settings(admin);
      return json({ ok: true, url: s.url, model: s.model, has_key: !!s.apiKey });
    }

    const s = await settings(admin);
    if (!s.url || !s.apiKey) return json({ error: superAdmin ? "The assistant isn't set up yet. Add its endpoint and key in Team & access, Call coach assistant." : "The assistant isn't set up yet. Ask a Super Admin to add it in Team & access." }, 400);
    const cfg = { url: s.url, model: s.model, apiKey: s.apiKey };

    if (action === "test") {
      const t0 = Date.now();
      const m = await callModel(cfg, [{ role: "system", content: "Reply with the single word OK." }, { role: "user", content: "Are you there?" }], false, 20);
      const ms = Date.now() - t0;
      let tools = "native";
      try {
        const p = await callModel(cfg, [{ role: "system", content: "Use the open_page tool to go to the calendar." }, { role: "user", content: "Open the calendar." }], true, 200);
        if (!(Array.isArray(p.tool_calls) && p.tool_calls.length)) tools = "text";
      } catch (_) { tools = "text"; }
      await admin.rpc("platform_key_set", { p_name: "ASSISTANT_TOOL_MODE", p_value: tools });
      return json({ ok: true, reply: clip(asText(m.content).trim(), 80), ms, tools });
    }

    if (action === "chat") {
      const ctx = body.context && typeof body.context === "object" ? body.context : {};
      const who = `${prof.name || u.user.email || "Someone"} (${ROLE_LABEL[prof.role] || prof.role})`;
      const now = new Date().toLocaleString("en-US", { timeZone: "America/Chicago", weekday: "long", year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });
      const sys = `You are the Call Coach assistant in the agency's SEO console.\n${KNOWLEDGE}\n${RULES}\nRIGHT NOW\n- Talking to: ${who}\n- Date and time (Central): ${now}\n- Context from the console: ${clip(JSON.stringify(ctx), 3000)}`;
      const hist: Msg[] = (Array.isArray(body.messages) ? body.messages : []).slice(-40).map((m: any) => {
        const o: Msg = { role: ["user", "assistant", "tool"].includes(m?.role) ? m.role : "user", content: clip(asText(m?.content), m?.role === "tool" ? 8000 : 6000) };
        if (o.role === "assistant" && Array.isArray(m.tool_calls) && m.tool_calls.length) { o.tool_calls = m.tool_calls; if (!o.content) o.content = null; }
        if (o.role === "tool") { o.tool_call_id = String(m.tool_call_id || ""); o.name = String(m.name || ""); }
        return o;
      });
      // a history can't start with tool results whose call was cut off
      while (hist.length && hist[0].role === "tool") hist.shift();
      let mode = s.mode === "text" ? "text" : "native";
      let out;
      if (mode === "native") {
        try {
          const native = hist.map((m) => m.role === "tool" ? { role: "tool", tool_call_id: m.tool_call_id, content: m.content } : m);
          out = normalize(await callModel(cfg, [{ role: "system", content: sys }, ...native], true));
        } catch (e: any) {
          // 400/404/415/422: most likely the endpoint refuses "tools"; try the text protocol once
          if (!e?.status || e.status >= 500 || e.status === 401 || e.status === 403 || e.status === 429) throw e;
          mode = "text";
          await admin.rpc("platform_key_set", { p_name: "ASSISTANT_TOOL_MODE", p_value: "text" });
        }
      }
      if (mode === "text") {
        const m = await callModel(cfg, toTextHistory([{ role: "system", content: sys + "\n" + TEXT_TOOLS }, ...hist]), false);
        const p = parseTextTools(asText(m.content));
        out = { content: p.text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim(), tool_calls: p.calls };
      }
      return json({ ok: true, ...out, mode });
    }

    return json({ error: "unknown action" }, 400);
  } catch (e: any) {
    console.error("assistant", e);
    return json({ error: String(e?.message || e) }, 500);
  }
});
