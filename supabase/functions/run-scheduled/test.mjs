// Tests for backlog.js, against the in-memory database fourge-link's tests use and pretend sites.
//   node supabase/functions/run-scheduled/test.mjs
import { randomUUID as id } from "node:crypto";
import { testDb } from "../fourge-link/testdb.mjs";
import { checkLive, headOf, pickPhotos, sentLine } from "./backlog.js";

let pass = 0, fail = 0;
const chk = (ok, label, got) => { if (ok) { pass++; console.log("ok   " + label); } else { fail++; console.log("FAIL " + label + (got !== undefined ? ": got " + JSON.stringify(got).slice(0, 500) : "")); } };
const NOW = Date.parse("2026-12-30T16:00:00Z"), d = (n) => new Date(NOW + n * 864e5).toISOString();

// ── what gets read from drafts and reports ──
chk(headOf("SLUG: /Roof-Repair/\nTITLE TAG: Roof\nMETA DESCRIPTION: Say it.\nH1: Roof Repair in Town (18 chars)\n\nText H1: no").slug === "roof-repair", "a draft's address");
chk(headOf("SLUG: /a-b\nTITLE TAG: T\nMETA DESCRIPTION: Say it.\nH1: Roof Repair in Town (18 chars)\n\nText").h1 === "Roof Repair in Town", "a draft's heading, without the character count");
const joined = headOf("SLUG: /a-b TITLE TAG: T | X META DESCRIPTION: Say it. H1: Joined Up Heading\n\n## More\nSLUG: /not-this");
chk(joined.slug === "a-b" && joined.h1 === "Joined Up Heading", "a header the Visual editor joined into one line", joined);
chk(headOf("## No header here\n\nSLUG: /x").slug === "", "no header, no address");
chk(sentLine('Scheduled "Say "hi" there" → publishes 2026-12-16 15:00').at === Date.parse("2026-12-16T15:00:00Z"), "a scheduled line, quotes in the title");
chk(sentLine('"X" published — live now').live && sentLine('"X" is already live — updated in place').live && !sentLine('Schema applied to "X"'), "live lines, and others ignored");

// ── photos ──
{
  const P = id(), OTHER = id(), names = "dated later plain retired posted scheduled event twin tried".split(" "), T = Object.fromEntries(names.map((n) => [n, id()]));
  const draft = (t, o = {}) => ({ id: id(), package_id: P, topic_id: t, body: "words", revision: 1, image_url: null, created_at: d(-5), ...o });
  const db = testDb({
    content_topics: names.map((n) => ({ id: T[n], package_id: P, title: n, kind: "blog", status: n === "retired" ? "retired" : "drafted" })),
    content_drafts: [...names.map((n) => draft(T[n])), draft(T.twin, { revision: 1, image_url: "https://x/y.jpg" }), draft(T.tried, { revision: 2, image_url: "" }), draft(id(), { body: "" }), draft(id(), { package_id: OTHER })],
    deliverables: [{ id: id(), topic_id: T.dated, state: "ready", due_at: d(2) }, { id: id(), topic_id: T.later, state: "ready", due_at: d(20) }, { id: id(), topic_id: T.posted, state: "delivered" }, { id: id(), topic_id: T.scheduled, state: "ready", delivered_at: d(3) }],
    wp_publish_events: [{ id: id(), client_id: id(), external_id: T.event, topic_id: T.event }],
  });
  const r = await pickPhotos(db, [P], 5, () => 0);
  chk(JSON.stringify(r.ids) === JSON.stringify([T.dated, T.later, T.plain]) && r.backlog === 3, "photos: only drafts that can still use one, dated pieces first", r.ids.map((x) => names.find((n) => T[n] === x) || x));
  chk((await pickPhotos(db, [], 5)).ids.length === 0, "photos: no packages, nothing to do");
  const many = Array.from({ length: 200 }, () => id()), big = testDb({ content_topics: many.map((t) => ({ id: t, package_id: P, status: "drafted" })), content_drafts: many.map((t) => draft(t)) });
  const seen = new Set(); for (let i = 0; i < 40; i++) (await pickPhotos(big, [P], 5)).ids.forEach((x) => seen.add(x));
  const one = await pickPhotos(big, [P], 5);
  chk(one.ids.length === 5 && new Set(one.ids).size === 5 && one.backlog === 200 && seen.size > 15, "photos: five different ones a run, never the same five every time", seen.size);
}

// ── live on the site ──
{
  const WP = id(), FO = id(), OFF = id(), PW = id(), PF = id(), PO = id();
  const topics = [], drafts = [], slots = [], T = {}, S = {};
  const piece = (n, pk, kind, slug, h1, o = {}) => {
    T[n] = id(); S[n] = id();
    topics.push({ id: T[n], package_id: pk, title: o.title || n, kind, status: o.status || "approved" });
    drafts.push({ id: id(), package_id: pk, topic_id: T[n], revision: 1, body: `SLUG: /old-${slug}\nH1: Old\n\nx` }, { id: id(), package_id: pk, topic_id: T[n], revision: 2, body: `SLUG: /${slug}\nTITLE TAG: t\nH1: ${h1}\n\nx` });
    if (!o.noSlot) slots.push({ id: S[n], client_id: pk === PW ? WP : pk === PF ? FO : OFF, topic_id: T[n], state: "ready", due_at: d(-10), ...(o.slot || {}) });
  };
  piece("wpDue", PW, "landing", "roofing-okc", "Roofing for Oklahoma City’s Homes");
  piece("wpTheirs", PW, "pillar", "about-roofs", "All About Roofs");
  piece("wpWait", PW, "blog", "future-post", "A Future Post");
  piece("wpUnsent", PW, "landing", "never-sent", "Never Sent");
  piece("wpLive", PW, "landing", "known-live", "Known Live");
  piece("foPage", PF, "pillar", "boral-brick", "Boral Brick");
  piece("foNoSlot", PF, "service", "wall-blocks", "Wall Blocks & More", { noSlot: true });
  piece("foHidden", PF, "pillar", "antique-brick", "Antique Brick");
  piece("foBlog", PF, "blog", "good-post", "A Good Post", { slot: { site_sync: { state: "failed", msg: "old" } } });
  piece("foGone", PF, "blog", "lost-post", "A Lost Post");
  piece("foDraft", PF, "blog", "unpublished", "Unpublished Yet");
  piece("draft", PF, "pillar", "not-approved", "Not Approved", { status: "drafted" });
  piece("off", PO, "landing", "off-page", "Off Page");
  const S1 = (t, when) => `Scheduled "${t}" → publishes ${when}`, L1 = (t) => `"${t}" published — live now`;
  const push = (c, at, applied, ok = true) => ({ id: id(), client_id: c, pushed_at: at, ok, report: { applied } });
  const tables = () => structuredClone({
    clients: [{ id: WP, url: "www.roofs.com", status: "active", intake: { site_platform: "wordpress" }, wp_connected: true, wp_api_key: "k" }, { id: FO, url: "https://www.bricks.com/", status: "active", intake: { site_platform: "fourge" }, wp_connected: true, wp_api_key: "k" },
      { id: OFF, url: "off.com", status: "active", intake: {}, wp_connected: false, wp_api_key: null }],
    packages: [{ id: PW, client_id: WP }, { id: PF, client_id: FO }, { id: PO, client_id: OFF }], content_topics: topics, content_drafts: drafts, deliverables: slots,
    wp_publish_events: [{ id: id(), client_id: WP, external_id: T.wpLive, topic_id: T.wpLive }],
    site_pushes: [push(WP, d(-15), [S1("Roofing for Oklahoma City’s Homes", "2026-12-16 14:30"), S1("All About Roofs", "2026-12-16 14:30"), S1("A Future Post", "2027-02-01 15:00"), L1("Known Live")]), push(WP, d(-14), [L1("Never Sent")], false),
      push(FO, d(-20), [S1("A Good Post", "2027-05-01 15:00")]), push(FO, d(-16), [S1("Boral Brick", "2026-12-16 15:00"), S1("Wall Blocks & More", "2026-12-15 18:13"), S1("Antique Brick", "2026-12-20 15:00"), L1("A Good Post"), L1("A Lost Post"), S1("Unpublished Yet", "2026-12-28 15:00"), L1("Not Approved")]), push(OFF, d(-3), [L1("Off Page")])],
  });
  const calls = [];
  const page = (h, robots = "index,follow") => [200, `<title>${h} | X</title><meta name="robots" content="${robots}" data-fourge-seo><h1>${h}</h1>`];
  const web = {
    "https://www.roofs.com/wp-json/wp/v2/pages?slug=roofing-okc&_fields=link,date_gmt,title": [200, JSON.stringify([{ link: "https://www.roofs.com/roofing-okc/", date_gmt: "2026-12-16T20:30:29", title: { rendered: "Roofing for Oklahoma City&#8217;s Homes" } }])],
    "https://www.roofs.com/wp-json/wp/v2/pages?slug=about-roofs&_fields=link,date_gmt,title": [200, JSON.stringify([{ link: "https://www.roofs.com/about-roofs/", date_gmt: "2019-01-01T00:00:00", title: { rendered: "About our roofs" } }])],
    "https://www.roofs.com/wp-json/wp/v2/posts?slug=about-roofs&_fields=link,date_gmt,title": [200, "[]"],
    "https://www.bricks.com/boral-brick": page("Boral Brick"), "https://www.bricks.com/wall-blocks": page("Wall Blocks &amp; More"), "https://www.bricks.com/antique-brick": page("Antique Brick", "noindex,follow"),
    "https://www.bricks.com/data/posts.json": [200, JSON.stringify([{ extId: T.foBlog, slug: "good-post", published: true }, { extId: T.foGone, slug: "lost-post", published: true }, { extId: T.foDraft, slug: "unpublished", published: false }])],
    "https://www.bricks.com/posts.html?p=good-post": page("A Good Post"),
  };
  const fetch = async (u) => { calls.push(u); const [status, body] = web[u] || [404, "Not found"]; return { status, url: u, text: async () => body }; };
  const db = testDb(tables()), logs = [];
  const run = () => checkLive({ db, fetch, now: () => NOW, log: (m) => logs.push(m) });
  const r = await run(), ev = (n) => db.tables.wp_publish_events.find((e) => e.topic_id === T[n]), sl = (n) => db.tables.deliverables.find((x) => x.id === S[n]);
  chk(r.live === 4 && r.problems === 1 && !logs.length, "live check: four found, one that doesn't open", { r, logs });
  chk(ev("wpDue") && ev("wpDue").url === "https://www.roofs.com/roofing-okc/" && ev("wpDue").published_at === "2026-12-16T20:30:29.000Z" && sl("wpDue").state === "delivered" && sl("wpDue").asset_url === ev("wpDue").url, "a WordPress page that went live is recorded with its address and date", ev("wpDue"));
  chk(!ev("wpTheirs") && sl("wpTheirs").state === "ready", "a page of the client's own at the same address isn't taken for ours");
  chk(!ev("wpWait") && !ev("wpUnsent") && !ev("off") && !ev("draft"), "waiting, unsent, not approved and unconnected pieces are left alone");
  chk(!calls.some((u) => /future-post|never-sent|off\.com|not-approved|known-live|old-/.test(u)), "and their sites aren't asked", calls);
  chk(ev("foPage") && ev("foPage").published_at === "2026-12-16T15:00:00.000Z" && sl("foPage").state === "delivered", "a Fourge page that went live", ev("foPage"));
  chk(ev("foNoSlot") && ev("foNoSlot").url === "https://www.bricks.com/wall-blocks", "one that isn't on the plan is recorded too");
  chk(!ev("foHidden") && sl("foHidden").state === "ready", "a Fourge page still hidden from Google isn't live");
  chk(ev("foBlog") && sl("foBlog").state === "delivered" && sl("foBlog").site_sync.state === "ok", "a Fourge post that opens again is live, its warning gone", sl("foBlog"));
  chk(!ev("foGone") && sl("foGone").state === "ready" && sl("foGone").site_sync.state === "failed" && /lost-post answers "page not found"/.test(sl("foGone").site_sync.msg), "a post the site calls published but that doesn't open needs attention", sl("foGone"));
  chk(!ev("foDraft") && !sl("foDraft").site_sync, "a post the site hasn't published yet is left alone");
  chk(db.tables.wp_publish_events.every((e) => e.topic_id === T.wpLive || e.trello_status === "quiet"), "nothing is posted to Trello for them");
  const n = db.tables.wp_publish_events.length, before = JSON.stringify(db.tables.deliverables), r2 = await run();
  chk(r2.live === 0 && db.tables.wp_publish_events.length === n && JSON.stringify(db.tables.deliverables) === before, "a second run changes nothing", r2);
  const down = testDb(tables()); const r3 = await checkLive({ db: down, fetch: async () => { throw new Error("offline"); }, now: () => NOW, log: (m) => logs.push(m) });
  chk(r3.live === 0 && r3.problems === 0 && down.tables.wp_publish_events.length === 1 && !logs.length, "sites that don't answer change nothing", r3);
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
