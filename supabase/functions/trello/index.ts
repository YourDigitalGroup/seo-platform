// ============================================================================
//  trello — the console's handoff to the delivery board.
// ----------------------------------------------------------------------------
//  Configured from the console (Team & access → Trello integration), stored
//  in app_settings key 'trello' (trello_settings.sql):
//    { board_id, title_template, comment_template, lists: { <profile_id>: <trello_list_id> } }
//
//  Actions:
//   · regroup — the client moved to another partner group: swap the partner
//       name in the card's title and description and leave a comment.
//   · submit  — "Submit to SEO/AEO specialist" (Setup tab). Creates a card:
//       - in the COLUMN mapped to the chosen strategist (settings.lists),
//         falling back to a by-name list match / creation;
//       - titled from the template — variables {domain} {client} {group}
//         {plan} {market} — e.g. "[SEO Package] - {domain} - {group}";
//       - due in 2 days;
//       - with one CHECKLIST PER MONTH of the campaign ("Month 1", "Month
//         2", …), items = that month's deliverables (skipped months from a
//         mid-campaign import are left out);
//       - tagging the strategist: added as a card member and @mentioned in
//         a comment, via profiles.trello_username.
//       - with the client notes (clients.notes) in the description and the
//         campaign document attached (doc_name + doc_html from the console,
//         when the package has been generated).
//   · attach  — attaches the campaign document to the client's card (the
//       console calls it after Generate package, or from "Attach campaign doc").
//   · comment — approval-trail comments on the client's card.
//   · reassign — the client's strategist changed: moves the card to the new
//       strategist's column, swaps strategist members, @mentions them.
//   · attach_files — files on the client's card, one per item (GBP posts:
//       publish date + full post). A file with the same name is replaced, so
//       re-sending an edited post never leaves a stale copy. Plain text
//       ({name, text}) or a PDF ({name: "*.pdf", pdf_b64}) — the console's
//       client-approval sheet of every approved GBP post.
//   · group_logo — the client's partner-group logo as base64 (fetched here:
//       partner sites don't allow the browser to read their images), so the
//       console can put it on that PDF. Only the group's own logo_url.
//   · lists   — board columns (id + name) for the settings dashboard.
//
//  Secrets: TRELLO_KEY, TRELLO_TOKEN (trello.com/power-ups/admin).
//  TRELLO_BOARD_ID is an optional fallback — the dashboard's board id wins.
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

const DUE_DAYS = 2;   // per policy: two days per package

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  try {
    const KEY = (await platformKey("TRELLO_KEY")), TOKEN = (await platformKey("TRELLO_TOKEN"));
    if (!KEY || !TOKEN) return json({ error: "Trello not configured — set TRELLO_KEY and TRELLO_TOKEN under Edge Functions → trello → Secrets" }, 500);
    const supa = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

    // staff only: a signed-in account WITHOUT a profiles row is a stranger
    // (email sign-up is open), not a team member.
    // Server-side callers (pg_cron / seop_invoke_function) send the service
    // key, a legacy JWT the gateway has already verified: trust its role.
    const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    let service = !!jwt && jwt === (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "");
    if (!service) {
      try {
        const part = jwt.split(".")[1] || "";
        const claims = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=")));
        service = claims?.role === "service_role";
      } catch { /* not a JWT */ }
    }
    if (!service) {
      const { data: caller } = await supa.auth.getUser(jwt);
      if (!caller?.user) return json({ error: "sign in required" }, 401);
      const { data: staff } = await supa.from("profiles").select("id").eq("id", caller.user.id).maybeSingle();
      if (!staff) return json({ error: "staff only — this account has no staff profile" }, 403);
    }

    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "");

    // Console-managed settings (board id, title template, strategist→column).
    let settings: any = {};
    try {
      const { data: st } = await supa.from("app_settings").select("value").eq("key", "trello").maybeSingle();
      settings = st?.value || {};
    } catch (_) { /* trello_settings.sql not run yet */ }
    const BOARD = String(settings.board_id || Deno.env.get("TRELLO_BOARD_ID") || "").trim();

    const auth = `key=${KEY}&token=${TOKEN}`;
    // Campaign doc → card attachment (multipart upload; Trello caps files at
    // 10 MB on free workspaces, so oversize docs are refused up front).
    const MAX_DOC = 9 * 1024 * 1024;
    const docName = (n: unknown) => (String(n || "campaign.html").replace(/[^\w.\-]+/g, "_").slice(0, 120) || "campaign.html").replace(/(\.html)?$/i, ".html");
    const attachDoc = async (cardId: string, name: string, html: string) => {
      if (new TextEncoder().encode(html).length > MAX_DOC) throw new Error("campaign doc is over 9 MB — too large for a Trello attachment");
      const fd = new FormData();
      fd.append("file", new Blob([html], { type: "text/html" }), name);
      fd.append("name", name);
      fd.append("mimeType", "text/html");
      const r = await fetch(`https://api.trello.com/1/cards/${encodeURIComponent(cardId)}/attachments?${auth}`, { method: "POST", body: fd });
      if (!r.ok) throw new Error(`Trello attachment → HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
    };
    const trello = async (method: string, path: string, params: Record<string, string> = {}) => {
      const qs = new URLSearchParams(params).toString();
      const r = await fetch(`https://api.trello.com/1${path}?${auth}${qs ? "&" + qs : ""}`, { method });
      const txt = await r.text();
      if (!r.ok) throw new Error(`Trello ${method} ${path} → HTTP ${r.status}: ${txt.slice(0, 200)}`);
      try { return JSON.parse(txt); } catch { return txt; }
    };

    // The strategist's column: the mapped list (settings.lists), else a list
    // whose name has their first name and "seo", created if missing.
    const strategistList = async (strategist: string, profileId: string, warnings: string[]) => {
      const mapped = (settings.lists || {})[profileId] || "";
      if (mapped) return { listId: mapped, listName: "(mapped column)" };
      const first = strategist.split(/\s+/)[0].toLowerCase();
      const lists: any[] = await trello("GET", `/boards/${BOARD}/lists`, { filter: "open" });
      let list = lists.find((l) => { const n = String(l.name || "").toLowerCase(); return n.includes(first) && n.includes("seo"); });
      if (!list) list = await trello("POST", "/lists", { name: `${strategist} SEO/AEO`, idBoard: BOARD, pos: "bottom" });
      warnings.push("no column mapped for this strategist — used/created a list by name; map it in Team & access → Trello integration");
      return { listId: String(list.id), listName: String(list.name) };
    };
    // The strategist's Trello member id and @handle (profiles.trello_username).
    const strategistMember = async (profileId: string, warnings: string[]) => {
      let memberId = "", atName = "";
      if (profileId) {
        try {
          const { data: prof } = await supa.from("profiles").select("trello_username").eq("id", profileId).maybeSingle();
          atName = String(prof?.trello_username || "").replace(/^@/, "").trim();
        } catch (_) { /* trello_settings.sql not run yet */ }
      }
      if (atName) {
        try { const m = await trello("GET", `/members/${encodeURIComponent(atName)}`, { fields: "id,username" }); memberId = m?.id || ""; }
        catch (_) { warnings.push(`Trello user @${atName} not found — check the @username in Team & access`); }
      } else {
        warnings.push("no Trello @username on this strategist — set it in Team & access to enable tagging");
      }
      return { memberId, atName };
    };

    if (action === "lists") {
      if (!BOARD) return json({ error: "no board id — set it in Team & access → Trello integration (or the TRELLO_BOARD_ID secret)" }, 400);
      const lists: any[] = await trello("GET", `/boards/${BOARD}/lists`, { filter: "open" });
      return json({ ok: true, board_id: BOARD, lists: lists.map((l) => ({ id: l.id, name: l.name })) });
    }

    if (!body.client_id) return json({ error: "client_id required" }, 400);
    const { data: client } = await supa.from("clients").select("*").eq("id", body.client_id).maybeSingle();
    if (!client) return json({ error: "no such client" }, 404);

    if (action === "group_logo") {
      const { data: g } = await supa.from("partner_groups").select("name, logo_url, brand_color").eq("id", client.partner_group_id).maybeSingle();
      const url = String(g?.logo_url || "").trim();
      const base = { ok: true, group: g?.name || "", color: g?.brand_color || null };
      if (!url) return json({ ...base, logo: null });
      if (url.startsWith("data:image/")) return json({ ...base, logo: { data_url: url.slice(0, 3_000_000) } });
      let host = "";
      try { const u = new URL(url); if (u.protocol === "https:" || u.protocol === "http:") host = u.hostname.toLowerCase(); } catch { /* bad url */ }
      if (!host || !host.includes(".") || /^(localhost|.*\.local|.*\.internal)$/.test(host) || /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":")) {
        return json({ ...base, logo: null, note: "logo URL is not a public web address" });
      }
      try {
        const r = await fetch(url, { redirect: "follow", headers: { "User-Agent": "Mozilla/5.0 (compatible; 44i-seo-platform/1.0)", Accept: "image/*" }, signal: AbortSignal.timeout(12_000) });
        const mime = String(r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
        if (!r.ok || !mime.startsWith("image/")) return json({ ...base, logo: null, note: `logo fetch ${r.status} ${mime}` });
        const buf = new Uint8Array(await r.arrayBuffer());
        if (buf.length > 3_000_000) return json({ ...base, logo: null, note: "logo over 3 MB" });
        let bin = ""; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
        return json({ ...base, logo: { mime, b64: btoa(bin) } });
      } catch (e) { return json({ ...base, logo: null, note: String((e as any)?.message || e).slice(0, 120) }); }
    }

    if (action === "submit") {
      if (!BOARD) return json({ error: "no board id — set it in Team & access → Trello integration" }, 400);
      const strategist = String(body.strategist_name || "").trim();
      const profileId = String(body.strategist_profile_id || "").trim();
      if (!strategist) return json({ error: "strategist_name required" }, 400);
      const warnings: string[] = [];

      const { listId, listName } = await strategistList(strategist, profileId, warnings);

      // ── Title from the template ({domain} {client} {group} {plan} {market})
      let groupName = "";
      if (client.partner_group_id) {
        const { data: g } = await supa.from("partner_groups").select("name").eq("id", client.partner_group_id).maybeSingle();
        groupName = g?.name || "";
      }
      const vars: Record<string, string> = {
        domain: String(client.url || ""), client: String(client.name || client.url || ""),
        group: groupName, plan: String(client.tier || ""), market: String(client.market || ""),
      };
      const template = String(settings.title_template || "[SEO Package] - {domain} - {group}");
      const name = template.replace(/\{(domain|client|group|plan|market)\}/gi, (_, k) => vars[k.toLowerCase()] || "").replace(/\s{2,}/g, " ").trim();

      // ── Strategist tagging: card member + @mention (profiles.trello_username)
      const { memberId, atName } = await strategistMember(profileId, warnings);

      const due = new Date(Date.now() + DUE_DAYS * 86400000).toISOString();
      const iv = (client.intake || {}) as Record<string, string>;
      const kws: string[] = [];
      for (let i = 1; i <= 40; i++) if (iv["kw" + i]) kws.push(`${iv["kw" + i]}${iv["kwl" + i] ? ` (${iv["kwl" + i]})` : ""}`);
      const desc = [
        `**${client.name || client.url}** — ${client.url}`,
        `Market: ${client.market || "—"} · Plan: ${client.tier || "—"} · Group: ${groupName || "—"}`,
        iv.description ? `\n${String(iv.description).slice(0, 600)}` : "",
        kws.length ? `\n**Target keywords:** ${kws.join("; ")}` : "",
        iv.landing_targets ? `**Landing pages:** ${String(iv.landing_targets).replace(/\n+/g, "; ").slice(0, 400)}` : "",
        String(client.notes || "").trim() ? `\n**Client notes:**\n${String(client.notes).trim().slice(0, 4000)}` : "",
        `\nDue: ${DUE_DAYS} days per package. Open the client in the SEO console to start.`,
      ].filter(Boolean).join("\n");

      const card = await trello("POST", "/cards", {
        idList: listId, name, desc, due, ...(memberId ? { idMembers: memberId } : {}),
      });

      // ── One checklist per campaign month, items = that month's deliverables
      const { data: dels } = await supa.from("deliverables")
        .select("name, month_offset, state").eq("client_id", client.id)
        .neq("state", "skipped").order("month_offset", { ascending: true }).limit(400);
      const byMonth: Record<number, string[]> = {};
      (dels || []).forEach((d: any) => {
        const m = Number(d.month_offset) || 1;
        (byMonth[m] = byMonth[m] || []).push(String(d.name || "").replace(/\s*—\s*Month\s*\d+\s*$/i, ""));
      });
      let checkItems = 0;
      for (const m of Object.keys(byMonth).map(Number).sort((a, b) => a - b)) {
        const cl = await trello("POST", "/checklists", { idCard: card.id, name: `Month ${m}` });
        for (const item of byMonth[m].slice(0, 30)) {
          await trello("POST", `/checklists/${cl.id}/checkItems`, { name: item.slice(0, 250) });
          checkItems++;
        }
      }
      if (!Object.keys(byMonth).length) warnings.push("no campaign deliverables found — seed the campaign to get the month-by-month checklists");

      // Handoff comment from the editable template (Team & access → Trello
      // integration). Variables: {strategist_handle} {client} {domain}
      // {group} {plan} {market}. Posted whenever a template is set — Trello
      // mentions work by handle text even when member resolution failed.
      const commentTemplate = String(settings.comment_template ??
        "@{strategist_handle} This {plan} package is ready to be built out for {client}. @kellarelliot please add the plugin to the site (WordPress only).");
      if (commentTemplate.trim()) {
        const cvars: Record<string, string> = { ...vars, strategist_handle: atName || strategist };
        const commentText = commentTemplate
          .replace(/\{(strategist_handle|domain|client|group|plan|market)\}/gi, (_, k) => cvars[k.toLowerCase()] || "")
          .replace(/\s{2,}/g, " ").trim();
        // A Trello @mention only NOTIFIES people who are on the card/board —
        // plain text otherwise. Resolve every @handle in the comment and add
        // them to the card first (e.g. @kellarelliot gets pinged for the
        // plugin install), then post the comment.
        const handles = [...new Set((commentText.match(/@([A-Za-z0-9_.]+)/g) || []).map((h) => h.slice(1)))];
        for (const h of handles) {
          try {
            const m = await trello("GET", `/members/${encodeURIComponent(h)}`, { fields: "id,username" });
            if (m?.id) await trello("POST", `/cards/${card.id}/idMembers`, { value: m.id });
          } catch (_) { if (h !== atName) warnings.push(`@${h} not found on Trello (or already on the card)`); }
        }
        try {
          await trello("POST", `/cards/${card.id}/actions/comments`, { text: commentText.slice(0, 1000) });
        } catch (_) { warnings.push("card created but the handoff comment failed"); }
      }

      // Campaign document as an attachment (only once a package exists — the
      // console attaches it after Generate package otherwise).
      let attached = false;
      if (typeof body.doc_html === "string" && body.doc_html.length) {
        try { await attachDoc(card.id, docName(body.doc_name), body.doc_html); attached = true; }
        catch (e) { warnings.push(`campaign doc not attached (${String((e as any)?.message || e).slice(0, 120)})`); }
      }

      const { error: uErr } = await supa.from("clients").update({ trello_card_id: card.id }).eq("id", client.id);
      if (uErr) warnings.push(`card created but id not saved (${uErr.message}) — run platform_extras.sql`);
      return json({ ok: true, card_url: card.shortUrl || card.url, list: listName, title: name, due,
        months: Object.keys(byMonth).length, check_items: checkItems, tagged: !!memberId, attached,
        warning: warnings.length ? warnings.join("; ") : null });
    }

    if (action === "attach") {
      // Only the card saved on this client: a caller-supplied id could aim the
      // upload at any card the agency's Trello token can reach.
      const cardId = String(client.trello_card_id || "").trim();
      if (!/^[A-Za-z0-9]{6,32}$/.test(cardId)) return json({ error: "no Trello card on this client — submit to a specialist first" }, 400);
      if (typeof body.doc_html !== "string" || !body.doc_html.length) return json({ error: "doc_html required" }, 400);
      await attachDoc(cardId, docName(body.doc_name), body.doc_html);
      return json({ ok: true });
    }

    if (action === "attach_files") {
      const cardId = String(client.trello_card_id || "").trim();
      if (!/^[A-Za-z0-9]{6,32}$/.test(cardId)) return json({ error: "no Trello card on this client — submit to a specialist first" }, 400);
      const files = (Array.isArray(body.files) ? body.files : []).slice(0, 60)
        .map((f: any) => {
          const name = String(f?.name || "").replace(/[^\w.\-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 120);
          const key = /^[A-Za-z0-9]{4,16}$/.test(String(f?.key || "")) ? String(f.key) : "";
          // a PDF arrives base64-encoded; it must really be a PDF
          if (typeof f?.pdf_b64 === "string" && f.pdf_b64.length <= 12_000_000) {
            try {
              const bin = atob(f.pdf_b64); const bytes = new Uint8Array(bin.length);
              for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
              if (bin.startsWith("%PDF-")) return { name: /\.pdf$/i.test(name) ? name : name + ".pdf", key, bytes, mime: "application/pdf" };
            } catch { /* not base64 */ }
            return null;
          }
          const text = String(f?.text || "");
          if (!name || !text || text.length > 200_000) return null;
          return { name: /\.txt$/i.test(name) ? name : name + ".txt", key, text, mime: "text/plain" };
        })
        .filter((f: any) => f && f.name);
      if (!files.length) return json({ error: "files required ([{name, text}] or [{name, pdf_b64}])" }, 400);
      const existing: any[] = await trello("GET", `/cards/${cardId}/attachments`, { fields: "id,name" }).catch(() => []);
      let attached = 0, replaced = 0; const failed: string[] = [];
      for (const f of files) {
        try {
          // Same item = same name, or (when the caller passes a stable key)
          // any earlier file of this item even if its date/title changed.
          const mine = (a: any) => a?.name === f.name || (f.key && String(a?.name || "").includes(`_${f.key}`));
          for (const old of (existing || []).filter(mine)) {
            await trello("DELETE", `/cards/${cardId}/attachments/${old.id}`).catch(() => {}); replaced++;
          }
          const fd = new FormData();
          fd.append("file", new Blob([f.bytes || f.text], { type: f.mime }), f.name);
          fd.append("name", f.name);
          fd.append("mimeType", f.mime);
          const r = await fetch(`https://api.trello.com/1/cards/${encodeURIComponent(cardId)}/attachments?${auth}`, { method: "POST", body: fd });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          attached++;
        } catch (e) { failed.push(`${f.name} (${String((e as any)?.message || e).slice(0, 60)})`); }
      }
      // Tag the client's social media strategist (Team & access → Social
      // media strategists: per-client override, else per partner group) so
      // they know posts are waiting to be scheduled.
      let tagged = "";
      if (attached && typeof body.notify_text === "string" && body.notify_text.trim()) {
        try {
          const { data: ss } = await supa.from("app_settings").select("value").eq("key", "social_strategists").maybeSingle();
          const v: any = ss?.value || {};
          const h = String((v.clients || {})[client.id] || (v.groups || {})[client.partner_group_id] || "").replace(/^@/, "").trim();
          if (h) {
            try { const m = await trello("GET", `/members/${encodeURIComponent(h)}`, { fields: "id" });
              if (m?.id) await trello("POST", `/cards/${cardId}/idMembers`, { value: m.id }).catch(() => {}); } catch { /* unknown handle: mention still posts */ }
            tagged = h;
          }
          await trello("POST", `/cards/${cardId}/actions/comments`, { text: `${h ? "@" + h + " " : ""}${String(body.notify_text).trim()}`.slice(0, 1000) });
        } catch (e) { failed.push(`comment (${String((e as any)?.message || e).slice(0, 60)})`); }
      }
      return json({ ok: failed.length === 0, attached, replaced, tagged: tagged || null, ...(failed.length ? { failed } : {}) });
    }

    // Strategist changed after the card went up: move the card to the new
    // strategist's column, swap the strategist members (other staff on the
    // card stay), and @mention the new strategist.
    if (action === "reassign") {
      if (!client.trello_card_id) return json({ error: "no Trello card on this client — submit to a specialist first" }, 400);
      if (!BOARD) return json({ error: "no board id — set it in Team & access → Trello integration" }, 400);
      const strategist = String(body.strategist_name || "").trim();
      const profileId = String(body.strategist_profile_id || "").trim();
      if (!strategist || !profileId) return json({ error: "strategist_name and strategist_profile_id required" }, 400);
      const warnings: string[] = [];
      const cardId = String(client.trello_card_id);
      const { listId, listName } = await strategistList(strategist, profileId, warnings);
      const { memberId, atName } = await strategistMember(profileId, warnings);
      await trello("PUT", `/cards/${cardId}`, { idList: listId, pos: "top" });
      const { data: others } = await supa.from("profiles").select("trello_username").eq("role", "strategist").neq("id", profileId);
      const card = await trello("GET", `/cards/${cardId}`, { fields: "idMembers,shortUrl", members: "true", member_fields: "username" });
      const drop = new Set((others || []).map((p: any) => String(p.trello_username || "").replace(/^@/, "").toLowerCase()).filter(Boolean));
      const removed: string[] = [];
      for (const m of (card?.members || [])) {
        if (drop.has(String(m.username || "").toLowerCase())) {
          try { await trello("DELETE", `/cards/${cardId}/idMembers/${m.id}`); removed.push(m.username); }
          catch (_) { warnings.push(`could not remove @${m.username} from the card`); }
        }
      }
      if (memberId && !(card?.idMembers || []).includes(memberId)) {
        try { await trello("POST", `/cards/${cardId}/idMembers`, { value: memberId }); }
        catch (_) { warnings.push(`could not add @${atName} to the card`); }
      }
      const note = String(body.note || "").trim();
      try {
        await trello("POST", `/cards/${cardId}/actions/comments`, {
          text: `${atName ? "@" + atName : strategist} This package has been reassigned to you.${note ? " " + note : ""}`.slice(0, 1000) });
      } catch (_) { warnings.push("card moved but the reassignment comment failed"); }
      return json({ ok: true, card_url: card?.shortUrl || null, list: listName, removed, tagged: !!memberId,
        warning: warnings.length ? warnings.join("; ") : null });
    }

    // ── regroup — the client moved to another partner group (Edit campaign →
    //    Partner group). The board is shared, so the card stays in its
    //    strategist column: its title and description swap the partner name
    //    and a comment records the move.
    if (action === "regroup") {
      if (!client.trello_card_id) return json({ error: "no Trello card on this client" }, 400);
      const oldG = String(body.old_group || "").trim(), newG = String(body.new_group || "").trim();
      if (!newG) return json({ error: "new_group required" }, 400);
      const cardId = String(client.trello_card_id);
      const card = await trello("GET", `/cards/${cardId}`, { fields: "name,desc,shortUrl" });
      const swap = (t: string) => oldG && t.includes(oldG) ? t.split(oldG).join(newG) : t;
      const name = swap(String(card?.name || ""));
      const desc = String(card?.desc || "").replace(/(Group: )([^\n·]*)/, (_m: string, a: string) => a + newG);
      const upd: Record<string, string> = {};
      if (name && name !== card?.name) upd.name = name;
      if (desc !== String(card?.desc || "")) upd.desc = desc;
      if (Object.keys(upd).length) await trello("PUT", `/cards/${cardId}`, upd);
      const who = String(body.moved_by || "").trim();
      let warning: string | null = null;
      try {
        await trello("POST", `/cards/${cardId}/actions/comments`, {
          text: `Partner group changed${oldG ? ` from ${oldG}` : ""} to ${newG}${who ? ` by ${who}` : ""}.`.slice(0, 1000) });
      } catch (_) { warning = "card updated but the comment failed"; }
      return json({ ok: true, card_url: card?.shortUrl || null, renamed: !!upd.name, warning });
    }

    if (action === "comment") {
      if (!client.trello_card_id) return json({ error: "no Trello card on this client — submit to a specialist first" }, 400);
      const text = String(body.text || "").trim().slice(0, 1000);
      if (!text) return json({ error: "text required" }, 400);
      await trello("POST", `/cards/${client.trello_card_id}/actions/comments`, { text });
      return json({ ok: true });
    }

    return json({ error: "unknown action" }, 400);
  } catch (e) {
    console.error("trello fatal", e);
    // network errors echo the full URL — never hand the Trello key/token back
    return json({ error: String((e as any)?.message || e).replace(/\b(key|token)=[^&\s"']+/gi, "$1=***").slice(0, 400) }, 500);
  }
});
