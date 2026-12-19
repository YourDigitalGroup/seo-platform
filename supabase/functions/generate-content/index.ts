// ============================================================================
//  44i SEO/AEO Delivery System — generate-content Edge Function
//  Writes a content draft for a queued topic using the Anthropic API,
//  routing to the right Claude model and logging a revision.
//  Deploy in: Supabase Dashboard → Edge Functions → Deploy a new function
//  Name the function exactly:  generate-content
//  Required secret (already set):  ANTHROPIC_API_KEY
//  Auto-injected by Supabase:      SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
//  Input:  { "topic_id": "<uuid>", "instruction"?: "<rewrite notes>", "editor_id"?: "<uuid>", "image_only"?: true }
//  Optional key: PEXELS_API_KEY (a stock photo is picked for every new draft)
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

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";

// content_model enum  ->  actual API model string
const MODEL_API: Record<string, string> = {
  "opus-4-8":   "claude-opus-4-8",
  "sonnet-4-6": "claude-sonnet-4-6",
  "haiku-4-5":  "claude-haiku-4-5",
};
// output budget by content kind (keeps short items cheap)
const MAX_TOKENS: Record<string, number> = {
  blog: 4500, pillar: 6500, landing: 3500, service: 3500, gbp_post: 500, faq: 2000,
};

// ── Automatic photo (Pexels). Every new draft gets a stock photo so nothing
// ships bare. The search uses the piece's service words without the city
// ("heat pump repair in Jonesboro, AR" searches "heat pump repair"), and a
// photo already used anywhere on the same client is skipped so pages don't
// repeat. A person can still swap it in the draft editor. Best effort: no key,
// no results or a Pexels error leaves the draft as it was.
const ABROAD = /\b(india|delhi|mumbai|bangalore|bengaluru|kolkata|chennai|hyderabad|pune|jaipur|pakistan|karachi|lahore|bangladesh|dhaka|nepal|kathmandu|sri lanka|china|beijing|shanghai|hong kong|taiwan|japan|tokyo|korea|seoul|vietnam|hanoi|saigon|thailand|bangkok|indonesia|jakarta|bali|malaysia|kuala lumpur|philippines|singapore|nigeria|lagos|ghana|accra|kenya|nairobi|ethiopia|egypt|cairo|morocco|south africa|johannesburg|cape town|brazil|brasil|rio de janeiro|sao paulo|são paulo|mexico city|colombia|bogota|peru|lima|argentina|buenos aires|chile|santiago|turkey|istanbul|iran|tehran|iraq|dubai|uae|saudi|qatar|israel|russia|moscow|ukraine|kyiv|poland|warsaw|germany|berlin|munich|france|paris|italy|rome|milan|spain|madrid|barcelona|portugal|lisbon|netherlands|amsterdam|london|uk|england|scotland|ireland|dublin|australia|sydney|melbourne|new zealand|canada|toronto|vancouver)\b/i;
const IMG_STOP = new Set(["in","near","me","the","a","an","and","or","for","of","to","your","you","best","top","how","what","why","when","is","are","do","does","can","should","my","with","on","at","by","from","services","service","company","companies","local"]);
const STATES = new Set("al ak az ar ca co ct de fl ga hi id il in ia ks ky la me md ma mi mn ms mo mt ne nv nh nj nm ny nc nd oh ok or pa ri sc sd tn tx ut vt va wa wv wi wy".split(" "));
function imageQuery(text: string, places: string[]): string {
  const drop = new Set<string>();
  places.forEach((p) => String(p || "").toLowerCase().split(/[^a-z]+/).forEach((w) => w && drop.add(w)));
  const words = String(text || "").toLowerCase().replace(/[^a-z0-9\s-]/g, " ").split(/\s+/)
    .filter((w) => w && !drop.has(w) && !IMG_STOP.has(w) && !STATES.has(w) && !/^\d+$/.test(w));
  return words.slice(0, 5).join(" ");
}
// throws on a Pexels error (rate limit, bad key), so a draft isn't marked tried
async function pexelsSearch(key: string, q: string, page = 1): Promise<any[]> {
  if (!q) return [];
  const r = await fetch(`https://api.pexels.com/v1/search?query=${encodeURIComponent(q)}&per_page=40&page=${page}&orientation=landscape`, { headers: { Authorization: key } });
  if (!r.ok) throw new Error(`Pexels HTTP ${r.status}: ${(await r.text()).slice(0, 160)}`);
  const j = await r.json().catch(() => ({}));
  return Array.isArray(j.photos) ? j.photos : [];
}
async function ensureImage(supa: any, draftId: string, topic: any, client: any): Promise<{ image_url: string; image_alt: string } | null> {
  const { data: d } = await supa.from("content_drafts").select("id, image_url, template_url").eq("id", draftId).maybeSingle();
  if (!d || String(d.image_url || "").trim()) return null;
  // a page built on the client's own page keeps that page's own photos
  if (d.template_url || topic.template_url) { await supa.from("content_drafts").update({ image_url: "" }).eq("id", draftId).is("image_url", null); return null; }
  const key = await platformKey("PEXELS_API_KEY");
  if (!key) return null;
  const clientId = topic.packages?.client_id;
  const used = new Set<string>();
  if (clientId) {
    const { data: pks } = await supa.from("packages").select("id").eq("client_id", clientId);
    const ids = (pks || []).map((p: any) => p.id);
    if (ids.length) {
      const { data: imgs } = await supa.from("content_drafts").select("image_url").in("package_id", ids).not("image_url", "is", null).limit(5000);
      (imgs || []).forEach((x: any) => x.image_url && used.add(String(x.image_url).split("?")[0]));
    }
  }
  const places = [topic.location || "", client.market || ""];
  const q1 = imageQuery(topic.target_keyword || topic.title, places);
  const q2 = imageQuery(topic.title, places);
  // Score each result by how much of the search its own description covers
  // ("heat pump repair" prefers a photo described as a heat pump over a
  // boiler), so the best match wins, not just Pexels' first hit.
  const score = (p: any, q: string) => {
    const alt = String(p?.alt || "").toLowerCase(), ws = q.split(" ").filter(Boolean);
    let n = ws.filter((w) => alt.includes(w.replace(/s$/, ""))).length;
    if (q && alt.includes(q)) n += 2;
    return n;
  };
  // Photos for US local businesses: skip any whose description places it
  // abroad (stock libraries tag the city or country a photo was taken in).
  const free = (p: any) => { const u = p?.src?.large2x || p?.src?.large; return u && !used.has(String(u).split("?")[0]) && !ABROAD.test(String(p?.alt || "")); };
  let best: any = null, bestN = -1;
  const tries = [q1, q1 && q1 + " technician", q2, q1.split(" ").slice(0, 2).join(" ")].filter((q, i, a) => q && a.indexOf(q) === i);
  for (const q of tries) {
    const photos = (await pexelsSearch(key, q)).filter(free);
    photos.forEach((p: any, i: number) => { const n = score(p, q1 || q) - i * 0.01; if (n > bestN) { bestN = n; best = p; } });
    if (best && bestN >= (q1 || q).split(" ").length) break;   // every service word is in the photo's description
  }
  if (best) {
    const url = best.src.large2x || best.src.large;
    // alt text names the page's subject; stock descriptions can name other
    // places ("...in a New Delhi workshop") that don't belong on the page
    const alt = String(topic.title || q1 || "").replace(/\s+/g, " ").trim().slice(0, 125);
    await supa.from("content_drafts").update({ image_url: url, image_alt: alt }).eq("id", draftId);
    return { image_url: url, image_alt: alt };
  }
  // nothing usable: mark it tried ("" not null) so the backfill moves on
  await supa.from("content_drafts").update({ image_url: "" }).eq("id", draftId).is("image_url", null);
  return null;
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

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

// House writing style (the /humanizer skill, adapted to SEO copy): sound
// like a person who knows the trade wrote it for a customer, not like AI.
const HUMAN_STYLE =
  `WRITE LIKE A PERSON, NOT LIKE AI (house style):\n` +
  `- Say the thing plainly. No staged run-ups ("Here's the thing", "Let's dive in", "When it comes to"), no one-line closers that restate the paragraph ("That's the real win", "Ultimately…"), no moral at the end of a section.\n` +
  `- No "not just X, but Y" or "it's not X, it's Y" constructions unless both halves tell the reader something real. Don't argue with an objection nobody raised.\n` +
  `- Lists of three only when there are three real, distinct items. Vary how sentences start; don't open consecutive sentences the same way.\n` +
  `- Use commas, periods and words to join clauses; at most one dash in the whole piece. Hedge once, not twice ("may", not "could potentially").\n` +
  `- Avoid AI vocabulary: additionally, crucial, delve, elevate, enhance, ensure, essential, foster, landscape, meticulous, navigate, pivotal, realm, robust, seamless, showcase, tailored, testament, transformative, unlock, vibrant, whether you're… Use the plain word.\n` +
  `- No sales puffery (nestled, boasts, breathtaking, unparalleled, world-class, look no further, your one-stop shop). Replace praise with what the customer will actually get or see.\n` +
  `- Use simple verbs: "is" and "has", not "serves as", "stands as" or "features". Name who does what instead of hiding it in the passive.\n` +
  `- Bold only what a reader must not miss; no bold labels on every list item. No emojis. Headings in sentence case.\n` +
  `- Don't announce the document ("In this article we'll cover…", "the table below shows…"). No chatbot residue (greetings, "I hope this helps").\n` +
  `- Prefer a concrete detail the reader can use (what happens, what it costs them in time, what to check) over a general benefit, but never invent a fact to do it.\n`;

// ── Pages built on one of the client's own pages (targeted landing pages) ──
// The site's connector (1.23+) lists the template page's visible text as
// numbered pieces in page order. The model writes one new piece for each,
// for the new service and city; the connector puts them back into a copy of
// the template, so the new page keeps every block, photo, button and form.
// The draft body holds one paragraph per piece so people can review and edit
// it like any other draft.
function tplRender(pieces: { text: string; tag: string }[], seo: { slug: string; title_tag: string; meta_description: string }, h1: string): string {
  const lines = pieces.map((p) => {
    const t = String(p.text || "").replace(/\s*\n\s*/g, " ").trim();
    const m = /^h([1-6])$/.exec(p.tag || "");
    if (m) return "#".repeat(Number(m[1])) + " " + t;
    if (p.tag === "li") return "- " + t;
    if (p.tag === "img-alt") return "Photo description: " + t;
    return t;
  });
  return `SLUG: ${seo.slug}\nTITLE TAG: ${seo.title_tag}\nMETA DESCRIPTION: ${seo.meta_description}\nH1: ${h1}\n\n` + lines.join("\n\n");
}
function tplPieces(body: string): string[] {
  const lines = String(body || "").split(/\r?\n/); let i = 0;
  while (i < lines.length && (/^(SLUG|TITLE TAG|META DESCRIPTION|H1)\s*:/i.test(lines[i]) || (!lines[i].trim() && i < 6))) i++;
  return lines.slice(i).join("\n").split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean)
    .map((x) => x.replace(/^#{1,6}\s+/, "").replace(/^-\s+/, "").replace(/^Photo description:\s*/i, "").replace(/\s*\n\s*/g, " "));
}
async function tplWrite(o: {
  supa: any; topic: any; client: any; clientId: string; tplUrl: string; keyword: string; biz: string; brief: string;
  key: string; ws: string; apiModel: string; instruction?: string | null; current?: string | null; tplDraft?: boolean;
}): Promise<{ body: string; usage: any } | { error: string; status: number }> {
  const base = Deno.env.get("SUPABASE_URL")!, svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const r = await fetch(`${base}/functions/v1/publish-wp`, { method: "POST",
    headers: { Authorization: `Bearer ${svc}`, "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: o.clientId, template_segments: o.tplUrl }), signal: AbortSignal.timeout(45_000) });
  const tj = await r.json().catch(() => ({}));
  if (!r.ok || !Array.isArray(tj.segments) || !tj.segments.length) {
    return { error: `couldn't read the template page ${o.tplUrl} from the site: ${String(tj.detail || tj.error || r.status).slice(0, 200)}`, status: 502 };
  }
  const segs: { text: string; tag: string; block: string }[] = tj.segments;
  const n = segs.length;
  const list = segs.map((x, i) => `${i + 1}. [${x.tag || "text"}${x.block ? " in " + String(x.block).replace(/^core\//, "") : ""}] ${String(x.text).replace(/\s+/g, " ")}`).join("\n");
  const cur = o.tplDraft && o.current ? tplPieces(o.current) : [];
  const t = o.topic;
  let prompt =
    `You are writing a page for ${o.biz}'s website. It is built on one of their existing pages, "${tj.title}" (${o.tplUrl}), which is the design they use for service-area pages. ` +
    `The new page keeps that page's layout, photos, buttons and form exactly; only the words change. The template's visible text is listed below as ${n} numbered pieces in page order, each with the HTML element it sits in.\n\n` +
    `Write the page for: "${t.title}" (target search: "${o.keyword}"${t.location ? `, city: ${t.location}` : ""}).\n\n` +
    `RULES:\n` +
    `- Return exactly ${n} pieces, in the same order, one for each numbered piece.\n` +
    `- Each piece plays the same role as the original: a heading stays a heading of similar length, a list item stays a short list item, a button label stays a short button label, an image description (img-alt) describes the same photo.\n` +
    `- Everything about the original service or city is rewritten for the new service and city. Pieces that aren't (form field labels such as "Full Name" or "Email", "Submit", form success and error messages, generic buttons such as "Contact Us Now" or "Apply Now") come back exactly as they are.\n` +
    `- Consecutive pieces inside one paragraph (split by a link or bold text) must still read as one sentence when joined in order, and a linked piece still has to fit its link (a link about financing still talks about financing).\n` +
    `- Write it fresh. This page must not read like the original with the names swapped: new sentences, same meaning where the meaning still fits.\n` +
    `- Facts: only claims the template page makes or the business facts below (phone numbers, address, hours, 24/7 service, guarantees, warranties, pricing, financing, certifications, years in business). Never invent new ones. If the template claims something that can't apply to the new service, leave that claim out of the rewritten piece rather than stretch it.\n` +
    `- Keep each piece close to the original's length (within about a third), so the design still fits.\n` +
    `- Image descriptions: keep what the photo shows; only change a city or service named in them.\n` +
    `- Also write the page's slug (lowercase words joined by hyphens, in the same pattern as ${o.tplUrl}), title tag (under 60 characters) and meta description (140 to 155 characters).\n\n` +
    HUMAN_STYLE + o.brief +
    (cur.length === n && o.instruction ? `\n\nTHE CURRENT VERSION OF THE NEW PAGE (same numbering):\n${cur.map((x, i) => `${i + 1}. ${x}`).join("\n")}\n\nRevise it according to these instructions: ${o.instruction}\n` : (o.instruction ? `\n\nAlso follow these instructions: ${o.instruction}\n` : "")) +
    `\n\nTEMPLATE PIECES:\n${list}\n\n` +
    `Output JSON only, no commentary: {"slug":"...","title_tag":"...","meta_description":"...","pieces":["piece 1", "piece 2", ...]}`;
  let usage: any = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const aRes = await fetch(ANTHROPIC_URL, { method: "POST",
      headers: { "x-api-key": o.key, "anthropic-version": ANTHROPIC_VERSION, "content-type": "application/json", ...(o.ws ? { "anthropic-workspace-id": o.ws } : {}) },
      body: JSON.stringify({ model: o.apiModel, max_tokens: 12000, messages: [{ role: "user", content: prompt }] }),
      signal: AbortSignal.timeout(130_000) });
    if (!aRes.ok) return { error: `Anthropic API ${aRes.status}: ${(await aRes.text()).slice(0, 300)}`, status: 502 };
    const data = await aRes.json();
    usage = data.usage ?? usage;
    if (data.stop_reason === "max_tokens") return { error: "the page ran past the output limit", status: 502 };
    const txt = (data.content ?? []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("\n");
    const raw = txt.slice(txt.indexOf("{"), txt.lastIndexOf("}") + 1);
    let j: any = null; try { j = JSON.parse(raw); } catch { j = null; }
    const pieces: string[] = Array.isArray(j?.pieces) ? j.pieces.map((x: unknown) => String(x ?? "").replace(/\s*\n\s*/g, " ").trim()) : [];
    if (pieces.length === n && pieces.every((x) => x)) {
      const h1i = segs.findIndex((x) => x.tag === "h1");
      const body = tplRender(pieces.map((text, i) => ({ text, tag: segs[i].tag })), {
        slug: String(j.slug || "").trim() || "/" + String(t.title).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + "/",
        title_tag: String(j.title_tag || t.title).trim(), meta_description: String(j.meta_description || "").trim(),
      }, h1i >= 0 ? pieces[h1i] : String(t.title));
      return { body, usage };
    }
    prompt += `\n\nYour last answer had ${pieces.length} pieces (or wasn't valid JSON). It must have exactly ${n}. Answer again with valid JSON only.`;
  }
  return { error: `the model didn't return ${n} pieces for the template`, status: 502 };
}

// Build the writing brief for a given topic kind.
// v2: HARD RULES from the delivery-QA critique — fact provenance is a legal
// constraint (FTC fake-review rule), every piece ships publish-complete, and
// geo pages must be genuinely page-specific (anti-doorway).
function buildPrompt(kind: string, title: string, keyword: string, biz: string, market: string, town: string | null) {
  const loc = market ? ` serving ${market}` : "";
  const base =
    `You are an expert SEO and Answer Engine Optimization (AEO) copywriter writing for "${biz}"${loc}.\n\n` +
    `HARD RULES — violating any of these makes the output unusable:\n` +
    `1. FACT PROVENANCE (legal constraint, not style). The ONLY facts you know about this business are its name, its market, and the service implied by the keyword. NEVER invent:\n` +
    `   - testimonials, reviews, customer quotes or "what our clients say" content of ANY kind — the FTC prohibits fabricated reviews;\n` +
    `   - certifications, licenses, awards, partnerships or vendor relationships;\n` +
    `   - years in business, client counts, team size, or industries served;\n` +
    `   - response-time commitments, SLAs, uptime figures, or guarantees;\n` +
    `   - pricing, contract terms, or "no lock-in" style claims;\n` +
    `   - named tools/platforms, or capabilities like "24/7 monitoring".\n` +
    `   Where such a claim would strengthen the page, write the literal token [CLIENT TO CONFIRM: <specific question>] instead — a human resolves it before publish.\n` +
    `   Never write bracketed placeholders for contact details like [phone number]; write "call us or use our contact form" instead.\n` +
    `2. ANSWER-FIRST: open with a 40–60 word direct, self-contained answer an AI assistant could quote in isolation. Name the business and its city in it.\n` +
    `3. NO AGENCY BOILERPLATE: never use "we're your neighbors", "not a distant call center", "no jargon, no runaround", "enterprise-grade", "small issues never become major outages", or similar stock phrases.\n` +
    `4. Use the target keyword naturally — never stuff it. Clean Markdown, ONE H1, logical H2/H3s. No commentary or preamble.\n` +
    `5. EVERY SECTION ANSWERS ITS OWN QUESTION: Google's AI answers quote short excerpts of individual sections, so a buried point can't be quoted. ` +
    `Phrase H2/H3 headings the way a customer would ask (questions where natural), and open EVERY section with 1–2 sentences (25–60 words) that directly ` +
    `answer what the heading raises — complete and understandable on their own, without the rest of the page. Never open a section with a list, a table, ` +
    `or a lead-in like "When it comes to…" / "Let's look at…"; put the supporting detail after the answer.\n\n` +
    `DELIVERABLE HEADER — begin the output with exactly this block, one line each, then a blank line, then the content:\n` +
    `SLUG: /<lowercase-hyphenated-url-slug>\n` +
    `TITLE TAG: <50-60 char title tag>\n` +
    `META DESCRIPTION: <140-155 char meta description with a call to action>\n` +
    `H1: <the H1, worded differently from the title tag>\n`;
  // FAQs (President's brief, 2026-12): longer, query-style questions and
  // answers, plus comparison questions. People ask AI assistants full
  // questions with their situation in them, and comparison/alternatives
  // content is what AI answers cite most (Rock The Rankings, 220k answers).
  const faqRule = (n: number, geoNote = "") =>
    `End with an FAQ section of ${n} question/answer pairs.${geoNote} ` +
    `QUESTIONS: write each as the full question a customer would type into ChatGPT or Google, usually 10 to 20 words, with their situation in it ("My furnace is 15 years old and keeps short cycling, is it worth repairing or should I replace it?"), not a two-word stub. Vary the openers; not all "What is…". ` +
    `COMPARISON QUESTIONS: at least ${n >= 5 ? 2 : 1} of the ${n} must compare options the customer is choosing between: one approach, product type or service against another ("X vs Y", "which is better for…", "is X worth it over Y", "what are the alternatives to…"). Answer them honestly and in balance: say who each option suits, the real trade-offs (cost, lifespan, upkeep, time), and when the other option is the better choice. Compare kinds of options, never named competitor businesses, and don't state prices or specs you weren't given. ` +
    `ANSWERS: 80 to 130 words each. The first 40 to 60 words are a complete, direct, standalone answer to the question; the rest adds the specific detail a buyer needs (what it depends on, what to check, what happens next). Never answer with "contact us to learn more".`;
  // Comparison / alternatives pieces ("best … options", "… vs …", "alternatives
  // to …"): useful only when they're honest, so the business is not
  // automatically the winner and every option gets real pros and cons.
  const comparing = /\b(vs\.?|versus|compared?|comparison|alternatives?|best\b.*\boptions?|or replace|which is better)\b/i.test(`${title} ${keyword}`);
  const compareRule = comparing ?
    ` COMPARISON PIECE: this is a comparison of the options a buyer is choosing between. Cover each option in its own section with what it is, who it suits, its real advantages and drawbacks, and typical cost or lifespan factors in general terms (never invented numbers). Include one Markdown comparison table. End the comparison with plain guidance on which option fits which situation, including when a different option than the business's main offer is the better fit. Compare kinds of options, never named competitor businesses, and never claim the business is "the best".` : "";
  const kindBrief: Record<string, string> = {
    blog:    `Write a 700–950 word blog post titled "${title}" targeting the keyword "${keyword}".${compareRule} ${faqRule(4)}`,
    pillar:  `Write a comprehensive cornerstone/pillar article titled "${title}" targeting "${keyword}". 1200–1600 words, definition-first opening, question-based H2s, and at least one Markdown comparison table where the topic supports it (e.g. options, models, tiers).${compareRule} ${faqRule(6)}`,
    landing: `Write a conversion-focused landing page titled "${title}" for "${keyword}"${town ? `, specifically for ${town}` : ""}. ANTI-DOORWAY REQUIREMENTS: this page must be genuinely specific to its location — reference the town by name inside headings and body, speak to its proximity to the business's base only in safe generic terms ("a short drive away", never invented minutes), and DO NOT use a templated "Why [City] Businesses Choose Us" skeleton — structure this page differently from any sibling city page. Include benefit sections and one clear call to action. ${faqRule(5, town ? ` The FAQs must be ${town}-specific (e.g. service-area or response questions a ${town} customer would ask), not generic definitions.` : "")}`,
    service: `Write a service page titled "${title}" for "${keyword}". 600+ words, H1 containing the keyword naturally, benefit-led sections with substance (what the service includes, who it's for, how engagement works), and a contact CTA. No geo-templating. Include a Markdown comparison table if the topic has natural options to compare. ${faqRule(5)}`,
    gbp_post:`Write ONE Google Business Profile post about "${title}". STRICT SHAPE: 100–200 words of plain text and NEVER more than 1,400 characters including spaces (Google rejects posts over 1,500), no headings, no lists, no markdown syntax, exactly one call to action. Never produce an article — a GBP post is a short update. Skip the DELIVERABLE HEADER block for this kind.`,
    faq:     `Write an FAQ set about "${keyword}" for the page "${title}". ${faqRule(6)} Format as ## question then the answer.`,
  };
  return `${base}\n${HUMAN_STYLE}\n${kindBrief[kind] ?? kindBrief.blog}`;
}

// Second pass: an editor reads the draft for AI tells and rewrites only the
// passages that need it. Everything SEO and legal is protected, and if the
// edit breaks any of it (headings, the deliverable header, [CLIENT TO
// CONFIRM] items, photos, length) the writer's draft is kept as it was.
const HUMANIZE_EDITOR =
  `You are a careful line editor. Rewrite AI-sounding passages in the piece below so it reads like a person who knows this trade wrote it for a local customer. Keep what it says.\n\n` +
  `Fix these when you find them: staged run-ups and announcements ("Here's the thing", "Let's dive in", "When it comes to"); "not just X, but Y" contrasts against a position nobody took; one-line closers or morals that repeat the paragraph; forced lists of three; consecutive sentences with the same opening; dashes used as the default connector (use commas, periods or words); stacked hedges; AI vocabulary (additionally, crucial, delve, elevate, enhance, ensure, essential, foster, landscape, meticulous, navigate, pivotal, realm, robust, seamless, showcase, tailored, testament, transformative, unlock, vibrant); sales puffery (nestled, boasts, unparalleled, world-class, look no further); "serves as"/"stands as"/"features" where "is"/"has" works; decorative bold; narration about the document itself; chatbot residue. Leave passages that already read well alone.\n\n` +
  `PROTECT, exactly as written:\n` +
  `- Every heading line (lines starting with #): same text, same order, same count.\n` +
  `- The deliverable header lines at the top (SLUG:, TITLE TAG:, META DESCRIPTION:, H1:) if present.\n` +
  `- Every [CLIENT TO CONFIRM: …] token, every photo line ![alt](url), every link, table and number.\n` +
  `- Every fact, name, place, claim and call to action. Do not add facts, examples, people, statistics or claims that are not already in the piece.\n` +
  `- The opening answer of each section stays a direct, self-contained answer of about the same length (search engines quote it).\n` +
  `- Markdown structure. A plain-text piece stays plain text with no markdown.\n\n` +
  `Output only the finished piece, with no preamble or notes.`;
const headerLines = (t: string) => (t.match(/^(SLUG|TITLE TAG|META DESCRIPTION|H1):.*$/gm) || []).join("\n");
const headingLines = (t: string) => (t.match(/^#{1,6}\s.*$/gm) || []).map((h) => h.trim()).join("\n");
const confirmCount = (t: string) => (t.match(/\[CLIENT TO CONFIRM/gi) || []).length;
async function humanize(body: string, kind: string, key: string, ws: string, budgetMs: number): Promise<{ body: string; ok: boolean; why: string; usage?: unknown }> {
  if (budgetMs < 35_000) return { body, ok: false, why: "skipped: not enough time left" };
  try {
    const r = await fetch(ANTHROPIC_URL, {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": ANTHROPIC_VERSION, "content-type": "application/json", ...(ws ? { "anthropic-workspace-id": ws } : {}) },
      body: JSON.stringify({ model: "claude-sonnet-4-6", max_tokens: (MAX_TOKENS[kind] ?? 4000) + 500,
        system: HUMANIZE_EDITOR, messages: [{ role: "user", content: `${kind === "gbp_post" ? "This is a Google Business Profile post: plain text, under 1,400 characters.\n\n" : ""}${body}` }] }),
      signal: AbortSignal.timeout(Math.min(budgetMs - 5_000, 100_000)),
    });
    if (!r.ok) return { body, ok: false, why: `editor HTTP ${r.status}` };
    const j = await r.json();
    if (j.stop_reason === "max_tokens") return { body, ok: false, why: "editor ran out of room", usage: j.usage };
    let out = (j.content ?? []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("\n")
      .replace(/^\s*```[a-z]*\s*\n/i, "").replace(/\n```\s*$/i, "").replace(/^\s*```[a-z]*\s*$/gim, "").trim();
    if (!out) return { body, ok: false, why: "editor returned nothing", usage: j.usage };
    out = keepPhotos(body, out);
    const fail = (why: string) => ({ body, ok: false, why, usage: j.usage });
    if (/^(here is|here's|sure|certainly)\b/i.test(out)) return fail("editor added a preamble");
    if (headerLines(out) !== headerLines(body)) return fail("editor changed the SEO header lines");
    if (headingLines(out) !== headingLines(body)) return fail("editor changed the headings");
    if (confirmCount(out) !== confirmCount(body)) return fail("editor changed the CLIENT TO CONFIRM items");
    const ratio = out.length / body.length;
    if (ratio < 0.6 || ratio > 1.15) return fail(`editor changed the length too much (${Math.round(ratio * 100)}%)`);
    if (kind === "gbp_post" && /^#|\*\*|^\s*[-*]\s/m.test(out) && !/^#|\*\*|^\s*[-*]\s/m.test(body)) return fail("editor added markdown to a GBP post");
    return { body: out, ok: true, why: "humanized", usage: j.usage };
  } catch (e) { return { body, ok: false, why: "editor error: " + String((e as Error)?.message || e).slice(0, 120) }; }
}

// Google Business Profile posts are capped at 1,500 characters.
const GBP_MAX = 1500;
// Last resort when the model's shortened copy is still too long: cut at the
// last sentence end that fits (never mid-word).
function trimToLimit(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const end = Math.max(...[". ", "! ", "? ", ".\n", "!\n", "?\n"].map((m) => cut.lastIndexOf(m)));
  return (end > max * 0.6 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, "")).trim();
}

// Photos uploaded in the console editor live in the copy as ![alt](url).
const PHOTO_MD = /!\[[^\]]*\]\(https?:\/\/[^)\s]+\)/;
function keepPhotos(before: string, after: string): string {
  const photos = before.match(new RegExp(PHOTO_MD.source, "g")) || [];
  let out = after;
  for (const ph of photos) {
    const url = (ph.match(/\((https?:\/\/[^)\s]+)\)/) || [])[1] || "";
    if (!url || out.includes(url)) continue;
    // the nearest heading above the photo in the old copy
    const head = (before.slice(0, before.indexOf(ph)).match(/^#{2,4}\s+.+$/gm) || []).pop() || "";
    const at = head ? out.indexOf(head) : -1;
    if (at >= 0) {
      const lineEnd = out.indexOf("\n", at);
      const pos = lineEnd < 0 ? out.length : lineEnd;
      out = out.slice(0, pos) + "\n\n" + ph + "\n" + out.slice(pos);
    } else out = out.replace(/\s*$/, "") + "\n\n" + ph;
  }
  return out.replace(/\n{3,}/g, "\n\n").trim();
}


// The account manager's client-call intake (console setup wizard, V5.54):
// voice, what to always mention, what never to say, who the content is for.
// Facts here were given by the client, so they may be stated; the avoid list
// is a hard rule.
const VOICES: Record<string, string> = {
  friendly: "friendly and local: warm, neighborly, plain words",
  expert: "expert and technical: confident and precise, explains the why",
  premium: "premium and polished: refined, calm, quality over price, few exclamation points",
  plain: "plain and no-nonsense: short sentences, straight answers, no fluff",
};
function clientBrief(iv: Record<string, unknown>): string {
  const g = (k: string) => String(iv[k] ?? "").trim().slice(0, 600);
  const lines: string[] = [];
  if (VOICES[g("voice")]) lines.push(`Voice: ${VOICES[g("voice")]}.`);
  if (g("ideal_customer")) lines.push(`Written for: ${g("ideal_customer")}.`);
  if (g("priority_services")) lines.push(`Services the business most wants to grow: ${g("priority_services")}.`);
  if (g("must_mention")) lines.push(`Work these in where they fit naturally (client-confirmed facts): ${g("must_mention")}.`);
  if (g("avoid")) lines.push(`NEVER say, imply or promise any of the following (client instruction, hard rule): ${g("avoid")}.`);
  if (g("seasonality")) lines.push(`Seasonality to keep in mind: ${g("seasonality")}.`);
  return lines.length ? `\n\nCLIENT BRIEF (from the client call):\n- ${lines.join("\n- ")}` : "";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const who = await gateCaller(req);
  if (who instanceof Response) return who;

  let activeTopic: string | null = null;   // for the catch: never leave a topic stuck in 'drafting'
  try {
    const { topic_id, instruction, editor_id: bodyEditor, image_only } = await req.json().catch(() => ({}));
    // the audit trail records the real caller; only the service role may name one
    const editor_id = who.userId ?? bodyEditor ?? null;
    if (!topic_id) return json({ error: "topic_id is required" }, 400);

    const ANTHROPIC_KEY = (await platformKey("ANTHROPIC_API_KEY"));
    if (!ANTHROPIC_KEY && !image_only) return json({ error: "ANTHROPIC_API_KEY is not set" }, 500);

    const supa = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false } },
    );

    // 1. Load the topic + business context (package -> client)
    const { data: topic, error: tErr } = await supa
      .from("content_topics")
      .select("id, package_id, title, target_keyword, kind, model, location, template_url, packages(client_id, clients(name, url, market, intake))")
      .eq("id", topic_id).single();
    if (tErr || !topic) return json({ error: "topic not found", detail: tErr?.message }, 404);

    const client = (topic as any).packages?.clients ?? {};
    // Photo only (scheduler backfill): give an existing draft a photo, no rewrite.
    if (image_only) {
      const { data: dr } = await supa.from("content_drafts").select("id").eq("topic_id", topic_id).order("revision", { ascending: false }).limit(1).maybeSingle();
      if (!dr) return json({ error: "no draft for this topic" }, 404);
      const img = await ensureImage(supa, dr.id, topic, client);
      return json({ ok: true, draft_id: dr.id, image: img });
    }
    const biz = client.name || client.url || "the business";
    const market = client.market || "";
    const keyword = topic.target_keyword || topic.title;
    const modelEnum = topic.model || "sonnet-4-6";
    const apiModel = MODEL_API[modelEnum] || "claude-sonnet-4-6";
    const maxTokens = MAX_TOKENS[topic.kind] ?? 4000;

    await supa.from("content_topics").update({ status: "drafting" }).eq("id", topic_id);
    activeTopic = topic_id;
    const t0 = Date.now();

    // 2. Build the prompt (rewrite-aware)
    let prompt = buildPrompt(topic.kind, topic.title, keyword, biz, market, (topic as any).location || null);
    prompt += clientBrief(client.intake || {});
    const { data: existing } = await supa
      .from("content_drafts").select("id, revision, body, template_url")
      .eq("topic_id", topic_id).order("revision", { ascending: false }).limit(1).maybeSingle();
    if (instruction && existing?.body) {
      prompt += `\n\nHere is the current draft:\n\n${existing.body}\n\nRevise it according to these instructions: ${instruction}\n\n` +
        (PHOTO_MD.test(existing.body) ? "The draft contains photos the strategist placed, written as ![alt text](url) on their own lines. Keep every one of them exactly as written (same alt text and URL), in the same section, unless the instructions say to remove a photo.\n\n" : "") +
        `Output only the revised content.`;
    }

    // 2b. Built on one of the client's own pages: its own writing path
    const tplUrl = String((topic as any).template_url || "").trim();
    if (tplUrl && topic.kind !== "gbp_post") {
      const tw = await tplWrite({ supa, topic, client, clientId: (topic as any).packages?.client_id, tplUrl, keyword, biz,
        brief: clientBrief(client.intake || {}), key: ANTHROPIC_KEY, ws: await platformKey("ANTHROPIC_WORKSPACE_ID"), apiModel,
        instruction: instruction ?? null, current: existing?.body ?? null, tplDraft: !!(existing as any)?.template_url });
      if ("error" in tw) {
        await supa.from("content_topics").update({ status: "queued" }).eq("id", topic_id);
        return json({ error: tw.error }, tw.status);
      }
      const newRev = existing ? existing.revision + 1 : 1;
      let draft_id = existing?.id;
      if (existing) {
        await supa.from("content_drafts").update({ body: tw.body, model: modelEnum, revision: newRev, kind: topic.kind, title: topic.title,
          approved: false, template_url: tplUrl, last_instruction: instruction ?? null, edited_by: editor_id ?? null, updated_at: new Date().toISOString() }).eq("id", existing.id);
      } else {
        const { data: ins, error: dErr } = await supa.from("content_drafts").insert({ package_id: topic.package_id, topic_id, kind: topic.kind, title: topic.title,
          body: tw.body, model: modelEnum, revision: 1, template_url: tplUrl, last_instruction: instruction ?? null, edited_by: editor_id ?? null }).select("id").single();
        if (dErr || !ins) return json({ error: "failed to save draft", detail: dErr?.message }, 500);
        draft_id = ins.id;
      }
      await supa.from("content_revisions").insert({ draft_id, revision: newRev, source: "rewrite", instruction: instruction ?? null, model: modelEnum, body: tw.body, created_by: editor_id ?? null });
      await supa.from("content_topics").update({ status: "drafted" }).eq("id", topic_id);
      return json({ ok: true, draft_id, revision: newRev, model: apiModel, kind: topic.kind, chars: tw.body.length, usage: tw.usage, template: tplUrl });
    }

    // 3. Call the Anthropic API
    const aRes = await fetch(ANTHROPIC_URL, {
      method: "POST",
      headers: {
        "x-api-key": ANTHROPIC_KEY,
        "anthropic-version": ANTHROPIC_VERSION,
        "content-type": "application/json",
        // needed by keys not scoped to one workspace (optional secret)
        ...((await platformKey("ANTHROPIC_WORKSPACE_ID")) ? { "anthropic-workspace-id": (await platformKey("ANTHROPIC_WORKSPACE_ID")) } : {}),
      },
      body: JSON.stringify({
        model: apiModel,
        max_tokens: maxTokens,
        messages: [{ role: "user", content: prompt }],
      }),
      signal: AbortSignal.timeout(140_000),   // inside the platform wall clock, so the catch below still runs
    });
    if (!aRes.ok) {
      const t = await aRes.text();
      await supa.from("content_topics").update({ status: "queued" }).eq("id", topic_id);
      return json({ error: "anthropic call failed", status: aRes.status, detail: t.slice(0, 500) }, 502);
    }
    const data = await aRes.json();
    // Models sometimes wrap the piece in markdown code fences (or leave stray
    // fence lines mid-text) — backticks must never reach client-facing copy.
    let body = (data.content ?? []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("\n")
      .replace(/^\s*```[a-z]*\s*\n/i, "").replace(/\n```\s*$/i, "")
      .replace(/^\s*```[a-z]*\s*$/gim, "").trim();
    // A rewrite must not lose the strategist's photos: any the model dropped
    // go back under the heading they sat under (or at the end).
    if (body && instruction && existing?.body && !/\b(remove|delete|drop|take out)\b[^.]*\b(photo|image|picture|pic)s?\b/i.test(String(instruction))) body = keepPhotos(existing.body, body);
    let usage = data.usage ?? null;
    // house style: an editing pass for AI tells (keeps the draft on any doubt)
    if (body && data.stop_reason !== "max_tokens") {
      const ws = await platformKey("ANTHROPIC_WORKSPACE_ID");
      const h = await humanize(body, topic.kind, ANTHROPIC_KEY, ws, 145_000 - (Date.now() - t0));
      body = h.body;
      usage = { ...(usage || {}), humanize: { ok: h.ok, why: h.why, usage: h.usage ?? null } };
      if (!h.ok) console.warn("humanize kept the draft:", h.why);
    }
    // GBP posts over Google's 1,500-character limit: one shortening pass,
    // then a sentence-boundary trim if it's still over.
    if (topic.kind === "gbp_post" && body && body.length > GBP_MAX && data.stop_reason !== "max_tokens") {
      try {
        const sRes = await fetch(ANTHROPIC_URL, {
          method: "POST",
          headers: {
            "x-api-key": ANTHROPIC_KEY, "anthropic-version": ANTHROPIC_VERSION, "content-type": "application/json",
            ...((await platformKey("ANTHROPIC_WORKSPACE_ID")) ? { "anthropic-workspace-id": (await platformKey("ANTHROPIC_WORKSPACE_ID")) } : {}),
          },
          body: JSON.stringify({ model: apiModel, max_tokens: 700, messages: [{ role: "user", content:
            `Shorten this Google Business Profile post to under 1,400 characters including spaces (it is ${body.length} now). ` +
            `Keep its main point, the business name, the location and exactly one call to action. Plain text only — no headings, lists or markdown. ` +
            `Do not add facts. Output only the post.\n\n${body}` }] }),
          signal: AbortSignal.timeout(60_000),
        });
        if (sRes.ok) {
          const sj = await sRes.json();
          const short = (sj.content ?? []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("\n").replace(/^\s*```[a-z]*\s*$/gim, "").trim();
          if (short && short.length < body.length && sj.stop_reason !== "max_tokens") body = short;
          if (sj.usage && usage) usage = { ...usage, shorten: sj.usage };
        }
      } catch (e) { console.error("gbp shorten", String(e)); }
      body = trimToLimit(body, GBP_MAX);
    }
    if (data.stop_reason === "max_tokens") {
      // a cut-off piece must never land as a finished draft
      await supa.from("content_topics").update({ status: "queued" }).eq("id", topic_id);
      return json({ error: `the draft ran past the ${maxTokens}-token limit and was cut off — try again, or shorten the brief` }, 502);
    }
    if (!body) {
      await supa.from("content_topics").update({ status: "queued" }).eq("id", topic_id);
      return json({ error: "empty response from model", raw: data }, 502);
    }

    // 4. Save the draft (new draft, or new revision of an existing one)
    const newRev = existing ? existing.revision + 1 : 1;
    let draft_id = existing?.id;
    if (existing) {
      await supa.from("content_drafts").update({
        body, model: modelEnum, revision: newRev, kind: topic.kind, title: topic.title,
        // new copy needs a fresh human approval — an approved flag must not
        // carry over to text nobody has reviewed (the report counts approved)
        approved: false, template_url: null,
        last_instruction: instruction ?? null, edited_by: editor_id ?? null, updated_at: new Date().toISOString(),
      }).eq("id", existing.id);
    } else {
      const { data: ins, error: dErr } = await supa.from("content_drafts").insert({
        package_id: topic.package_id, topic_id, kind: topic.kind, title: topic.title,
        body, model: modelEnum, revision: 1, last_instruction: instruction ?? null, edited_by: editor_id ?? null,
      }).select("id").single();
      if (dErr || !ins) return json({ error: "failed to save draft", detail: dErr?.message }, 500);
      draft_id = ins.id;
    }

    // 5. Log the revision and mark the topic drafted
    await supa.from("content_revisions").insert({
      draft_id, revision: newRev, source: "rewrite", instruction: instruction ?? null,
      model: modelEnum, body, created_by: editor_id ?? null,
    });
    await supa.from("content_topics").update({ status: "drafted" }).eq("id", topic_id);

    // 6. A photo for a draft that has none (a rewrite keeps the one it has)
    let image: any = null;
    try { if (draft_id) image = await ensureImage(supa, draft_id, topic, client); } catch (e) { console.error("auto image", String(e).slice(0, 200)); }

    return json({ ok: true, draft_id, revision: newRev, model: apiModel, kind: topic.kind, chars: body.length, usage, image });
  } catch (e) {
    console.error("generate-content fatal", e);
    // don't leave the topic stuck in 'drafting' (the console would re-send it)
    if (activeTopic) {
      try {
        const supa = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
        await supa.from("content_topics").update({ status: "queued" }).eq("id", activeTopic).eq("status", "drafting");
      } catch (_) { /* best effort */ }
    }
    return json({ error: "unhandled", detail: String((e as any)?.stack || e).slice(0, 500) }, 500);
  }
});
