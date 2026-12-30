// ============================================================================
//  Two jobs of run-scheduled's draft-backlog mode, with the database client,
//  fetch and the clock handed in, so test.mjs runs them in node.
//
//  pickPhotos: which drafts get a stock photo in this run.
//  checkLive:  pieces sent to a client's site whose date has passed, looked up
//              on the site itself. A site only reports a post going live from
//              connector 1.12 / Fourge 1.14.192 on; older ones never did, so
//              the calendar kept showing live pages as not live yet.
// ============================================================================
const SITE = ["blog", "pillar", "landing", "service"];               // the kinds with an address on the website
const q = async (p) => { const { data, error } = await p; if (error) throw new Error(error.message || String(error)); return data || []; };
async function byIds(ids, n, query) { const out = []; for (let i = 0; i < ids.length; i += n) out.push(...await q(query(ids.slice(i, i + n)))); return out; }
const words = (s) => String(s || "").replace(/<[^>]*>/g, " ").replace(/&(amp|#0?38);/gi, " ").replace(/&(rsquo|lsquo|#8217|#8216|#0?39|apos);/gi, "").replace(/&[a-z0-9#]+;/gi, " ")
  .replace(/[’‘']/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// ── photos ──────────────────────────────────────────────────────────────────
// Drafts never tried (image_url null; "" = tried, nothing suitable). Left out:
// retired topics, pieces already posted or live, and topics where any copy of
// the draft has been tried: image_only works on the newest copy, so an older
// copy without a photo would come back forever and use up every run.
// Dated pieces go first. The run draws from the first 25, so a few drafts that
// can't get a photo never hold up the rest.
export async function pickPhotos(db, pkIds, n = 5, rnd = Math.random) {
  if (!pkIds.length) return { ids: [], backlog: 0 };
  const bare = await q(db.from("content_drafts").select("topic_id,created_at").in("package_id", pkIds).is("image_url", null).neq("body", "").order("created_at", { ascending: false }).limit(1000));
  let ids = [...new Set(bare.map((d) => d.topic_id).filter(Boolean))];
  const [topics, slots, events, copies] = await Promise.all([
    byIds(ids, 150, (l) => db.from("content_topics").select("id,status").in("id", l)),
    byIds(ids, 150, (l) => db.from("deliverables").select("topic_id,state,delivered_at,due_at").in("topic_id", l)),
    byIds(ids, 150, (l) => db.from("wp_publish_events").select("topic_id").in("topic_id", l)),
    byIds(ids, 150, (l) => db.from("content_drafts").select("topic_id").in("topic_id", l).not("image_url", "is", null)),
  ]);
  const wanted = new Set(topics.filter((t) => t.status !== "retired").map((t) => t.id)), due = new Map();
  for (const d of slots) {
    if (d.state === "delivered" || d.delivered_at) wanted.delete(d.topic_id);
    else due.set(d.topic_id, Math.min(due.get(d.topic_id) ?? Infinity, d.due_at ? Date.parse(d.due_at) : 8e15));
  }
  for (const x of [...events, ...copies]) wanted.delete(x.topic_id);
  ids = ids.filter((id) => wanted.has(id)).sort((a, b) => (due.get(a) ?? 9e15) - (due.get(b) ?? 9e15));
  const from = ids.slice(0, Math.max(25, n)), pick = [];
  while (from.length && pick.length < n) pick.push(from.splice(Math.floor(rnd() * from.length), 1)[0]);
  return { ids: pick, backlog: ids.length };
}

// ── live on the site ────────────────────────────────────────────────────────
// The draft's own header names its address and heading (as the console reads it).
export function headOf(body) {
  const block = (/^(?:[ \t]*(?:SLUG|TITLE TAG|META DESCRIPTION|H1)[ \t]*:.*(?:\r?\n|$)|[ \t]*\r?\n)+/i.exec(String(body || "")) || [""])[0];
  const slug = (/(?:^|\s)SLUG\s*:\s*(\S+)/i.exec(block) || [])[1] || "", h1 = (/(?:^|\s)H1\s*:\s*([^\r\n]+)/i.exec(block) || [])[1] || "";
  return { slug: slug.replace(/^https?:\/\/[^/]+/i, "").replace(/^\/+|\/+$/g, "").toLowerCase(), h1: h1.replace(/\s*\(\d+\s*chars?\)\s*$/i, "").trim() };
}
// What a push report says it did with a piece (publish-wp and the connector
// write the same lines).
export function sentLine(line) {
  let m = /^Scheduled "(.*)" → publishes (\d{4}-\d\d-\d\d)[ T](\d\d:\d\d)/.exec(line); if (m) return { title: m[1], at: Date.parse(`${m[2]}T${m[3]}:00Z`) };
  m = /^"(.*)" (?:published — live now|is already live — updated in place)$/.exec(line); return m ? { title: m[1], live: true } : null;
}
function siteOf(url) {
  try { const u = new URL(/^https?:\/\//i.test(url || "") ? url : "https://" + url); return u.host.includes(".") ? "https://" + u.host.toLowerCase() : ""; } catch { return ""; }
}
const bare = (u) => { try { return new URL(u).host.toLowerCase().replace(/^www\./, ""); } catch { return ""; } };
async function get(ctx, url) {
  try {
    const r = await ctx.fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; SEOPlatform/1.0)" }, redirect: "follow", signal: AbortSignal.timeout(15000) });
    return { status: r.status, url: r.url || url, text: (await r.text()).slice(0, 3e6) };
  } catch { return { status: 0, url, text: "" }; }
}
const list = (r) => { try { const j = JSON.parse(r.text); return r.status === 200 && Array.isArray(j) ? j : null; } catch { return null; } };

// → { url, at } live · { problem } the site says it published it, but visitors get "not found" · null can't tell, or not live yet
async function lookUp(ctx, p) {
  const { site, slug, sent } = p, names = [p.h1, p.title].map(words).filter(Boolean);
  const gone = (url) => ({ problem: `The site says this is published, but ${url.replace(/^https:\/\//, "")} answers "page not found". It needs fixing on the site.` });
  if (p.platform === "fourge") {
    const at = sent.live ? sent.pushed : sent.at;
    if (p.kind === "blog") {
      if (!ctx.posts.has(site)) ctx.posts.set(site, get(ctx, site + "/data/posts.json").then(list));
      const post = (await ctx.posts.get(site) || []).find((x) => x && x.extId === p.id);
      if (!post || post.published !== true || !post.slug) return null;
      const url = `${site}/posts.html?p=${encodeURIComponent(post.slug)}`, r = await get(ctx, url);
      return r.status === 200 && bare(r.url) === bare(site) ? { url, at } : r.status === 404 || r.status === 410 ? gone(url) : null;
    }
    const url = `${site}/${slug}`, r = await get(ctx, url);
    if (r.status === 404 || r.status === 410) return sent.live ? gone(url) : null;
    if (r.status !== 200 || bare(r.url) !== bare(site) || !new URL(r.url).pathname.toLowerCase().replace(/(\.html|\/)$/, "").endsWith("/" + slug)) return null;
    if ((r.text.match(/<meta\b[^>]*>/gi) || []).some((m) => /name\s*=\s*["']?robots\b/i.test(m) && /noindex/i.test(m))) return null;   // on the site, waiting for its date
    const heads = (r.text.match(/<(h1|title)\b[^>]*>[\s\S]*?<\/\1>/gi) || []).map(words);
    return sent.live || heads.some((h) => names.some((n) => h.includes(n))) ? { url, at } : null;
  }
  for (const type of p.kind === "blog" ? ["posts", "pages"] : ["pages", "posts"]) {
    const hits = list(await get(ctx, `${site}/wp-json/wp/v2/${type}?slug=${encodeURIComponent(slug)}&_fields=link,date_gmt,title`));
    for (const h of hits || []) {
      const at = Date.parse(String(h.date_gmt || "") + "Z");
      // a page of the client's own can have the same address: it has to carry our title or our date
      const ours = sent.live || names.includes(words(h.title && h.title.rendered)) || Math.abs(at - sent.at) < 2 * 864e5;
      if (ours && at <= ctx.now() && bare(h.link) === bare(site)) return { url: String(h.link).slice(0, 1000), at };
    }
  }
  return null;
}

export async function checkLive(given, max = 40) {
  const ctx = { ...given, posts: new Map() }, db = ctx.db, now = ctx.now(), done = { checked: 0, live: 0, problems: 0 };
  const clients = (await q(db.from("clients").select("id,url,intake,suspended_at").eq("status", "active").eq("wp_connected", true).not("wp_api_key", "is", null).limit(500))).filter((c) => !c.suspended_at && siteOf(c.url));
  const byClient = new Map(clients.map((c) => [c.id, c]));
  const packs = new Map((await byIds([...byClient.keys()], 150, (l) => db.from("packages").select("id,client_id").in("client_id", l).limit(1000))).map((p) => [p.id, p.client_id]));
  let topics = await byIds([...packs.keys()], 150, (l) => db.from("content_topics").select("id,package_id,title,kind").in("package_id", l).eq("status", "approved").in("kind", SITE).limit(1000));
  const ids = topics.map((t) => t.id);
  const [events, slots, drafts] = await Promise.all([
    byIds(ids, 150, (l) => db.from("wp_publish_events").select("topic_id").in("topic_id", l)),
    byIds(ids, 150, (l) => db.from("deliverables").select("id,topic_id,state,site_sync").in("topic_id", l)),
    byIds(ids, 60, (l) => db.from("content_drafts").select("topic_id,body").in("topic_id", l).order("revision", { ascending: true })),
  ]);
  const live = new Set([...events, ...slots.filter((d) => d.state === "delivered" || d.state === "skipped")].map((x) => x.topic_id));
  const body = new Map(drafts.map((d) => [d.topic_id, d.body]));                         // the newest revision ends up in the map
  topics = topics.filter((t) => !live.has(t.id));

  // What each site said when the piece was last sent; the newest push wins.
  const sent = new Map();
  for (const cid of new Set(topics.map((t) => packs.get(t.package_id)))) {
    for (const p of await q(db.from("site_pushes").select("pushed_at,report").eq("client_id", cid).eq("ok", true).order("pushed_at", { ascending: false }).limit(40))) {
      for (const line of (p.report && Array.isArray(p.report.applied) ? p.report.applied : [])) {
        const s = sentLine(String(line)); if (!s) continue;
        const k = cid + " " + words(s.title); if (!sent.has(k)) sent.set(k, { ...s, pushed: Date.parse(p.pushed_at) });
      }
    }
  }
  let todo = [];
  for (const t of topics) {
    const cid = packs.get(t.package_id), c = byClient.get(cid), h = headOf(body.get(t.id));
    const s = (h.h1 && sent.get(cid + " " + words(h.h1))) || sent.get(cid + " " + words(t.title));
    if (!s || (!s.live && s.at > now)) continue;                                         // never sent, or still waiting for its date
    if (t.kind !== "blog" && !h.slug || h.slug.includes("/")) continue;
    const platform = String((c.intake && c.intake.site_platform) || "").toLowerCase() === "fourge" ? "fourge" : "wordpress";
    if (platform === "wordpress" && !h.slug) continue;
    todo.push({ id: t.id, client: cid, kind: t.kind, title: t.title, h1: h.h1, slug: h.slug, site: siteOf(c.url), platform, sent: s });
  }
  if (todo.length > max) todo = todo.map((x) => [ctx.rnd ? ctx.rnd() : Math.random(), x]).sort((a, b) => a[0] - b[0]).slice(0, max).map((x) => x[1]);
  done.checked = todo.length;

  const one = async (p) => {
    const r = await lookUp(ctx, p); if (!r) return;
    const mine = slots.filter((d) => d.topic_id === p.id);
    if (r.problem) {
      done.problems++;
      for (const d of mine) if (!d.site_sync || d.site_sync.msg !== r.problem) await q(db.from("deliverables").update({ site_sync: { state: "failed", at: new Date(now).toISOString(), msg: r.problem } }).eq("id", d.id).select("id"));
      return;
    }
    // Recorded the way the site would have, without a Trello comment: it isn't news.
    const { error } = await db.from("wp_publish_events").insert({ client_id: p.client, external_id: p.id, topic_id: p.id, title: String(p.title || "Untitled").replace(/\s+/g, " ").trim().slice(0, 300), url: r.url,
      published_at: new Date(Math.min(r.at || now, now)).toISOString(), post_type: p.kind === "blog" ? "post" : "page", plugin_version: "site check", trello_status: "quiet" }).select("id");
    if (error && !/duplicate key|unique/i.test(error.message || "")) throw new Error(error.message);
    for (const d of mine) await q(db.from("deliverables").update({ state: "delivered", asset_url: r.url, ...(d.site_sync && d.site_sync.state === "failed" ? { site_sync: { state: "ok", at: new Date(now).toISOString(), msg: "Live on the site." } } : {}) }).eq("id", d.id).select("id"));
    done.live++;
  };
  for (let i = 0; i < todo.length; i += 4) {
    for (const r of await Promise.allSettled(todo.slice(i, i + 4).map(one))) if (r.status === "rejected") (ctx.log || console.error)("live check: " + String(r.reason && r.reason.message || r.reason).slice(0, 200));
  }
  return done;
}
