// ════════════════════════════════════════════════════════════
//  PUBLISH (console V5.65.0, redesign stage 4)
//  Step 4 of a client ("Publish it") gets the approved work onto the site
//  and shows, per item, where it stands:
//    • One line on how this client publishes: connected WordPress (things go
//      out by themselves), the connector not answering (on hold, Recheck), or
//      a manual hand-off site (follow the steps, paste each live link).
//    • This month's items, grouped: Content, Business Profile posts, Fixes.
//      Content: Scheduled on site / Live (link) / Not sent yet (Send to the
//      site) / Waiting for hand-off (hand-off card: copy text, SEO fields,
//      download, image, 3 steps for the platform, Paste the live link).
//      GBP posts: Posted on date / due / overdue, Copy text, Mark posted.
//      Fixes: SEO-safe fixes on WordPress (titles, descriptions, canonical,
//      schema) have Apply per row and "Apply all" with a before/after
//      preview, sent one at a time. Visible fixes and every fix on other
//      sites are a fix sheet: exact text, Copy, Mark applied (the next audit
//      verifies it).
//    • Live-site log (collapsed): pushes, pages that went live, date moves.
//  The full fix editor (edit text, Google previews, rewrite) stays below,
//  unchanged.
// ════════════════════════════════════════════════════════════
const PB = { extra: {}, applying: {}, preview: false, open: {}, running: false };
const PB_ROW = new Set(['title_tag', 'meta_description', 'canonical', 'faq_schema', 'local_business_schema', 'org_schema', 'person_schema', 'breadcrumb_schema', 'aggregate_rating_schema', 'website_schema', 'schema_jsonld']);
const PB_PKG = new Set(['robots_txt', 'llms_txt', 'sitemap_xml', 'redirect_map', 'security_headers', 'og_tags']);
const PB_SCHEMA = k => /schema/.test(k);
// Archive and listing pages (blog categories, tags, authors, date and paged
// lists) aren't posts or pages, so the connector can't write SEO fields to
// them. They go to hand-apply with steps instead of failing on Apply.
const PB_ARCHIVE = t => /\/(category|tag|author|product-category|product-tag|topics?)\/|\/page\/\d+\/?$|^\/\d{4}\/(\d{2}\/)?$/i.test(String(t || ''));
// connector 1.20+ writes SEO fields and schema to archive pages itself
const pbArchiveOk = () => { const c = activeClient, w = c && typeof CS !== 'undefined' && CS.wp[c.id]; return !!(w && w.version && typeof csOlder === 'function' && !csOlder(w.version, '1.20.0')); };
const pbPage = t => (!t || t === '/') ? 'the home page' : t;
const pbHost = c => String((c && c.url) || '').replace(/^https?:\/\//i, '').replace(/\/+$/, '');
const pbPageUrl = (c, t) => { const h = pbHost(c); return h ? 'https://' + h + (t && t !== '/' ? (t.startsWith('/') ? t : '/' + t) : '/') : ''; };
// the text to copy for a fix: schema fixes carry their JSON-LD separately
function pbFixText(f) {
  if (PB_SCHEMA(f.kind) && f.schema) { const j = typeof f.schema === 'string' ? f.schema : JSON.stringify(f.schema, null, 2); return '<script type="application/ld+json">\n' + j + '\n</script>'; }
  return String(f.after || '');
}
// Plain-words instructions for a fix someone applies by hand: where it goes
// and what to do with the text.
function pbWhere(f, mode, plat) {
  const pg = pbPage(f.target), home = !f.target || f.target === '/', wp = plat !== 'fourge' && (mode === 'wp' || mode === 'checking' || mode === 'down' || plat === 'wordpress');
  const seoBox = wp ? 'the Yoast or Rank Math box under the editor' : 'the page\'s SEO settings';
  const archive = PB_ARCHIVE(f.target);
  const archEdit = /\/tag\//i.test(f.target) ? 'Posts > Tags' : /\/author\//i.test(f.target) ? 'Users > Profile' : 'Posts > Categories';
  const where = archive && wp ? `This is a listing page, not a regular page. In WordPress go to ${archEdit}, edit the one at ${f.target}, and use ${seoBox}` : `Open ${pg} in the site editor and use ${seoBox}`;
  const noH1 = /^0 H1/i.test(f.before || ''), thin = /\bthin\b|^0 words/i.test(f.before || '');
  switch (f.kind) {
    case 'h1': return noH1 ? `${pg.charAt(0).toUpperCase() + pg.slice(1)} has no main heading. Add this text as the main heading (Heading 1) at the top of the page content.` : `On ${pg}, replace the main heading at the top of the page (the Heading 1) with this text. Keep only one Heading 1 on the page.`;
    case 'page_copy': return `${thin ? `${pg.charAt(0).toUpperCase() + pg.slice(1)} has almost no text. ` : ''}Add this copy to the main content area of ${pg}. Copy keeps the headings and lists, so paste it straight into the editor.`;
    case 'image_alt': return `On ${pg}, open each photo (in the page editor or the Media Library) and fill in its Alt text with a short description of what the photo shows.`;
    case 'internal_link': return `A linking plan, not text to paste. For each row: open the Source page, find the anchor text (or add a sentence that uses it), and link those words to the Target page.`;
    case 'gbp_post': return `This goes on the client's Google Business Profile, not the website. Open the profile, choose Add update, paste the text, add a photo and post it.`;
    case 'favicon': return wp ? `In WordPress go to Appearance > Customize > Site Identity > Site Icon and upload a square logo (at least 512 x 512). WordPress adds the tags below for you.` : `Upload the icon files to the site's root folder and add these lines to the site's <head>.`;
    case 'title_tag': return `${where} to set the SEO title to this text.`;
    case 'meta_description': return `${where} to set the meta description to this text.`;
    case 'canonical': return `${where} to set the canonical URL.`;
    case 'og_tags': return `${where} (its Social tab) to set the sharing title, description and image, or add these tags to the page's <head>.`;
    case 'robots_txt': return `Replace the file at /robots.txt in the site's root folder with this text.`;
    case 'llms_txt': return `Save this as /llms.txt in the site's root folder.`;
    case 'sitemap_xml': return `Make sure the sitemap at /sitemap.xml lists these pages${wp ? ' (Yoast and Rank Math build it for you)' : ''}, then submit it in Search Console.`;
    case 'redirect_map': return `Add these redirects in the site's redirect manager${wp ? ' (the Redirection plugin or Rank Math > Redirections)' : ''}, or send them to the host for the server config.`;
    case 'security_headers': return `Send these to whoever hosts the site to add as response headers (or add them to .htaccess).`;
    default: return PB_SCHEMA(f.kind) ? `Paste this into ${home ? 'the site\'s <head> (every page)' : `the <head> of ${pg}`}${wp ? ', or into a schema plugin\'s custom schema box' : ''}.` : `Apply this on ${pg}.`;
  }
}
const PB_STEPS = {
  squarespace: ['In Squarespace, open Pages (or the Blog) and add a new page or post.', 'Paste the text, add the image, then open the page\'s Settings → SEO and paste the SEO title and description.', 'Publish it, then paste the live link below.'],
  wix: ['In Wix, open Blog → Create New Post (or Pages → Add Page).', 'Paste the text and image, then open SEO Basics and paste the SEO title and description.', 'Publish it, then paste the live link below.'],
  shopify: ['In Shopify, open Online Store → Blog posts → Add blog post (or Pages → Add page).', 'Paste the text and image, then edit "Search engine listing" with the SEO title and description.', 'Set it to visible and save, then paste the live link below.'],
  other: ['Send the text, image and SEO fields to whoever updates this site (or add it in the site\'s editor).', 'Ask them to use the SEO title and description as given.', 'When it\'s up, paste the live link below.'],
};
const pbDay = ms => new Date(ms).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'America/Chicago' });
const pbShort = ms => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Chicago' });
const pbPlat = c => ((c && c._intake) || {}).site_platform || '';
function pbMode(c) {
  const w = typeof CS !== 'undefined' ? CS.wp[c.id] : null, plat = pbPlat(c);
  if (c.wp_api_key) { if (!w) return 'checking'; return w.connected ? 'wp' : 'down'; }
  if (plat && plat !== 'wordpress') return 'manual';
  return 'none';
}

// ── data ───────────────────────────────────────────────────────────────────
async function pbLoadExtra(c, force) {
  if (!force && PB.extra[c.id]) return PB.extra[c.id];
  // by the fixes' own ids: the queue can live on another audit run than the
  // one on screen (a re-run that scored lower keeps it), and without these
  // times every automatic fix looked "on the site" after any successful send
  const ids = ((typeof PK !== 'undefined' && PK.fixes) || []).map(f => f.id).filter(Boolean).slice(0, 300);
  const [fx, ps, ev, ch] = await Promise.all([
    ids.length ? sb.from('fixes').select('id,updated_at').in('id', ids) : Promise.resolve({ data: [] }),
    sb.from('site_pushes').select('pushed_at,ok,scheduled,published,applied,skipped,error').eq('client_id', c.id).order('pushed_at', { ascending: false }).limit(12),
    sb.from('wp_publish_events').select('topic_id,title,url,published_at,post_type').eq('client_id', c.id).order('published_at', { ascending: false }).limit(40),
    sb.from('plan_changes').select('changed_at,title,from_due,to_due,site_result,undone_at').eq('client_id', c.id).order('changed_at', { ascending: false }).limit(15),
  ]);
  const upd = {}; (fx.data || []).forEach(f => { upd[f.id] = f.updated_at; });
  const live = {}; (ev.data || []).forEach(e => { if (e.topic_id && !live[e.topic_id]) live[e.topic_id] = e; });
  const pushes = ps.data || [];
  const lastOk = pushes.find(p => p.ok) || null;
  return (PB.extra[c.id] = { upd, live, pushes, lastOk, events: ev.data || [], changes: ch.data || [] });
}

function pbHasLd(f) {
  if (f.schema && typeof f.schema === 'object') return true;
  const raw = String((typeof f.schema === 'string' && f.schema) || f.after || '').trim().replace(/^\s*<script[^>]*>/i, '').replace(/<\/script>\s*$/i, '');
  if (!/^[\[{]/.test(raw)) return false;
  try { return !!JSON.parse(raw); } catch (_) { return false; }
}
// ── item states ────────────────────────────────────────────────────────────
function pbFixState(f, mode, x) {
  if (f.status === 'dismissed') return null;
  if (f.status === 'verified') return { k: 'applied', label: 'Applied', sub: 'checked by the last audit', cls: 'ok' };
  if (f.status === 'pushed') return { k: 'applied', label: 'Applied', sub: 'next audit checks it', cls: 'ok' };
  if (f.status === 'suggested') return { k: 'unwritten', label: 'Not written yet', cls: '' };
  if (f.status === 'generating') return { k: 'writing', label: 'Writing', cls: '' };
  // a schema fix with no JSON-LD (generation was missing a detail, like the
  // owner's name) can't be applied anywhere: say what it needs instead
  if (PB_SCHEMA(f.kind) && !pbHasLd(f)) {
    const miss = ((f.context && f.context.schema_missing) || []).filter(Boolean);
    return { k: 'needs', label: miss.length ? 'Needs the ' + miss.join(' and ') : 'Needs more details', miss, cls: 'warn' };
  }
  const auto = (mode === 'wp' || mode === 'checking' || mode === 'down') && (PB_ROW.has(f.kind) || PB_PKG.has(f.kind)) && !(PB_ROW.has(f.kind) && PB_ARCHIVE(f.target) && !pbArchiveOk());
  if (auto) {
    const u = x.upd[f.id], ok = x.lastOk;
    if (ok && u && Date.parse(ok.pushed_at) >= Date.parse(u)) return { k: 'applied', label: 'On the site', sub: 'sent ' + pbShort(Date.parse(ok.pushed_at)), cls: 'ok', auto: true };
    return { k: 'ready', label: 'Ready to apply', cls: 'blue', auto: true };
  }
  return { k: 'handoff', label: mode === 'wp' ? 'Apply by hand' : 'Waiting for hand-off', cls: 'warn' };
}
// when the copy was last changed in the platform (saved edit or approval)
function pbEditedAt(t, c) {
  const dr = typeof CT !== 'undefined' && CT.extra[c.id] && CT.extra[c.id].drafts && CT.extra[c.id].drafts[t._id];
  // text that came from the client's Fourge site is on it already
  return Math.max(Date.parse(t._savedAt || 0) || 0, Date.parse((dr && !dr.site && dr.updated_at) || 0) || 0, Date.parse((dr && dr.approved_at) || 0) || 0);
}
function pbContentState(t, c, mode, x, sched) {
  const ev = x.live[t._id], dl = typeof deliveredAt === 'function' ? deliveredAt(t) : '';
  const d = typeof ctDeliv === 'function' ? ctDeliv(t) : null;
  const wpMode = mode === 'wp' || mode === 'down' || mode === 'checking';
  // edited in the platform after the last successful send: the site has old copy
  // (a Fourge site asks for what changed every hour, so there it has the new copy two hours later whatever happened)
  const at = pbEditedAt(t, c), asks = typeof flOn === 'function' && flOn(c);
  const stale = wpMode && x.lastOk && at > Date.parse(x.lastOk.pushed_at) + 60e3 && !(asks && Date.now() - at > 72e5);
  if (dl || (ev && ev.published_at && Date.parse(ev.published_at) <= Date.now())) {
    const live = { k: 'live', label: 'Live', cls: 'ok', url: (ev && ev.url) || (d && d.asset_url) || '', at: dl && dl !== '1' ? dl : ev && ev.published_at };
    return stale ? Object.assign(live, { k: 'unsent', label: 'Live, edits not sent yet', cls: 'warn' }) : live;
  }
  const when = (typeof dueAtOf === 'function' && dueAtOf(t)) || sched[t._id || t.title] || null;
  if (mode === 'wp' || mode === 'down' || mode === 'checking') {
    if (ev && ev.published_at && !stale) return { k: 'scheduled', label: 'Scheduled on site for ' + pbShort(Date.parse(ev.published_at)), cls: 'blue', url: ev.url, at: ev.published_at };
    if (asks && !stale && flWaits(d)) return { k: 'scheduled', label: when ? 'Scheduled on site for ' + pbShort(Date.parse(when)) : 'On the site', cls: 'blue', at: when };
    const appr = typeof CT !== 'undefined' && CT.extra[c.id] && CT.extra[c.id].drafts[t._id] && CT.extra[c.id].drafts[t._id].approved_at;
    if (x.lastOk && !stale && (!appr || Date.parse(x.lastOk.pushed_at) >= Date.parse(appr))) return { k: 'scheduled', label: when ? 'Scheduled on site for ' + pbShort(Date.parse(when)) : 'Sent to the site', cls: 'blue', at: when };
    if (mode === 'down') return { k: 'attention', label: 'Needs attention', sub: 'the site isn\'t answering', cls: 'red', at: when };
    return { k: 'unsent', label: 'Not sent yet', cls: 'warn', at: when };
  }
  return { k: 'handoff', label: 'Waiting for hand-off', cls: 'warn', at: when };
}

// ── styles ─────────────────────────────────────────────────────────────────
function pbStyles() {
  if (document.getElementById('pb-css')) return;
  const s = document.createElement('style'); s.id = 'pb-css';
  s.textContent = `
  #v-package.v2 #ptab-4>.howto,#v-package.v2 #ptab-4>.section-h{display:none}
  .pb{font-family:'Manrope',system-ui,sans-serif;color:var(--s-ink)}
  .pb-how{display:flex;gap:14px;align-items:center;border-radius:20px;padding:14px 18px;margin:0 0 18px;background:var(--s-card);border:1px solid var(--s-border)}
  .pb-how .ic{width:40px;height:40px;border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:17px;flex:none}
  .pb-how.ok .ic{background:var(--s-tint-green);color:var(--s-green-text)} .pb-how.warn{background:var(--s-tint-warn);border-color:transparent} .pb-how.warn .ic{background:var(--s-card);color:var(--s-warn-text)} .pb-how.manual .ic{background:var(--s-tint-blue);color:var(--s-blue-text)} .pb-how.none .ic{background:var(--s-sunk);color:var(--s-mut)}
  .pb-how .tx{flex:1;font-size:14px} .pb-how .tx b{color:var(--s-head)}
  .pb-sec{margin:0 0 22px} .pb-sec>h3{margin:0 0 10px;font-size:20px;font-weight:500;color:var(--s-head)} .pb-sec>h3 strong{font-weight:800} .pb-sec>h3 small{font-size:13px;color:var(--s-mut);font-weight:600;margin-left:10px}
  .pb-card{background:var(--s-card);border:1px solid var(--s-border);border-radius:22px;padding:6px 18px;box-shadow:0 1px 0 rgba(44,72,99,.04),0 8px 24px -12px rgba(44,72,99,.12)}
  .pb-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px;align-items:center;padding:12px 0;border-top:1px solid var(--s-border)} .pb-row:first-child{border-top:0}
  .pb-row .t{font-weight:700;font-size:14px;color:var(--s-head)} .pb-row .m{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:4px;font-size:12px;color:var(--s-mut)}
  .pb-row .acts{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;align-items:center}
  .pb-row a{color:var(--s-blue-text);font-weight:700;text-decoration:none}
  .pb-chip{display:inline-flex;gap:5px;align-items:center;border-radius:999px;padding:2px 9px;font-size:11.5px;font-weight:700;background:var(--s-sunk);color:var(--s-mut);white-space:nowrap}
  .pb-chip.ok{background:var(--s-tint-green);color:var(--s-green-text)} .pb-chip.warn{background:var(--s-tint-warn);color:var(--s-warn-text)} .pb-chip.blue{background:var(--s-tint-blue);color:var(--s-blue-text)} .pb-chip.red{background:var(--s-tint-crit);color:#C0392B}
  .pb-btn{border:0;border-radius:999px;padding:7px 13px;font:inherit;font-weight:700;font-size:12.5px;background:#629AD0;color:#fff;cursor:pointer;display:inline-flex;gap:7px;align-items:center;white-space:nowrap}
  .pb-btn:hover{background:#4F88BF} .pb-btn.ghost{background:var(--s-card);color:var(--s-ink);box-shadow:inset 0 0 0 1.5px var(--s-border)} .pb-btn.ghost:hover{box-shadow:inset 0 0 0 1.5px #629AD0} .pb-btn.big{padding:10px 18px;font-size:13.5px} .pb-btn:disabled{opacity:.55;cursor:default}
  .pb-top{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin:0 0 16px} .pb-top .sum{flex:1;font-size:13.5px;color:var(--s-mut)} .pb-top .sum b{color:var(--s-ink)}
  .pb-hand{background:var(--s-sunk);border-radius:16px;padding:14px 16px;margin:0 0 12px;font-size:13px}
  .pb-hand ol{margin:6px 0 12px;padding-left:20px} .pb-hand li{margin:3px 0}
  .pb-hand .f{display:grid;grid-template-columns:120px minmax(0,1fr) auto;gap:8px;align-items:center;margin:4px 0} .pb-hand .f b{font-size:11px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--s-mut)} .pb-hand .f span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .pb-hand .lk{display:flex;gap:8px;margin-top:10px} .pb-hand input{flex:1;border:1px solid var(--s-border);border-radius:999px;padding:8px 14px;font:inherit;font-size:13px;background:var(--s-card);color:var(--s-ink)}
  .pb-diff{font-size:12.5px;margin-top:4px;color:var(--s-mut)} .pb-diff s{opacity:.75} .pb-diff ins{text-decoration:none;color:var(--s-ink);background:var(--s-tint-green);border-radius:4px;padding:0 3px}
  .pb-where{display:flex;gap:8px;align-items:flex-start;margin-top:8px;font-size:13px;line-height:1.5;color:var(--s-ink);background:var(--s-tint-blue,var(--s-sunk));border-radius:10px;padding:8px 10px}
  .pb-where>i{color:var(--s-blue-text);margin-top:3px} .pb-where a{white-space:nowrap;font-weight:700;color:var(--s-blue-text);text-decoration:none} .pb-where a i{font-size:10px}
  .pb-sheet.rich{font-family:inherit;font-size:13px;white-space:normal;max-height:180px} .pb-sheet.rich h1,.pb-sheet.rich h2,.pb-sheet.rich h3{font-size:14px;margin:8px 0 4px} .pb-sheet.rich p{margin:0 0 6px} .pb-sheet.rich table{border-collapse:collapse;font-size:12px;width:100%} .pb-sheet.rich td,.pb-sheet.rich th{border:1px solid var(--s-border);padding:3px 6px;text-align:left;vertical-align:top}
  .pb-tlp{display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin:0 0 10px;padding:10px 14px;border-radius:14px;background:var(--s-card);border:1px solid var(--s-border);font-size:13.5px;color:var(--s-ink)}
  .pb-seg{display:inline-flex;border:1px solid var(--s-border);border-radius:999px;padding:3px;background:var(--s-sunk)} .pb-seg button{border:0;background:none;border-radius:999px;padding:6px 14px;font:inherit;font-size:12.5px;font-weight:700;color:var(--s-mut);cursor:pointer} .pb-seg button.on{background:var(--s-card);color:var(--s-head);box-shadow:0 1px 3px rgba(11,15,20,.12)}
  .pb-later-bar{display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin:4px 0 10px;padding:10px 14px;border-radius:14px;background:var(--s-tint-blue);font-size:13.5px;color:var(--s-ink)}
  .pb-sheet{font-family:ui-monospace,Menlo,monospace;font-size:12px;background:var(--s-sunk);border-radius:10px;padding:8px 10px;margin-top:6px;white-space:pre-wrap;max-height:120px;overflow:auto;color:var(--s-ink)}
  .pb-prev{border:1.5px solid #629AD0;border-radius:18px;padding:12px 16px;margin:10px 0;background:var(--s-tint-blue)} .pb-prev ul{margin:6px 0 10px;padding-left:18px;max-height:260px;overflow:auto;font-size:12.5px} .pb-prev li{margin:4px 0}
  .pb-done{text-align:center;padding:26px;border-radius:22px;background:linear-gradient(135deg,rgba(162,210,156,.25),rgba(98,154,208,.15));border:1px solid var(--s-border);margin:0 0 18px}
  .pb-done i{font-size:28px;color:var(--s-green-text)} .pb-done b{display:block;font-size:17px;color:var(--s-head);margin-top:8px}
  #pb-edit>summary:focus{outline:none} #pb-edit>summary:focus-visible{outline:2px solid var(--s-blue-text);outline-offset:3px;border-radius:8px}
  #pb-edit .fixes{background:var(--s-card);border:1px solid var(--s-border);border-radius:18px;padding:4px 20px;margin-top:4px}
  #pb-edit .fixbar{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:14px 0;border-bottom:1px solid var(--s-border);font-size:13.5px;color:var(--s-ink)}
  #pb-edit .fixall{border:0;border-radius:999px;padding:8px 16px;font:inherit;font-size:13px;font-weight:700;background:linear-gradient(180deg,#5E82C9,#4067B5);color:#fff;cursor:pointer}
  #pb-edit .fixrow{padding:18px 0;border-bottom:1px solid var(--s-border)} #pb-edit .fixrow:last-child{border-bottom:0}
  #pb-edit .fixtop{gap:10px;margin-bottom:8px;flex-wrap:wrap}
  #pb-edit .fixkind{font-size:13.5px;font-weight:700;letter-spacing:0;text-transform:none;padding:0;border-radius:0;background:none;color:var(--s-head)}
  #pb-edit .fixtarget{font-size:13px;font-weight:500;color:var(--s-mut)}
  #pb-edit .fixstat{font-size:11.5px;font-weight:700;letter-spacing:0;text-transform:none;padding:3px 10px;background:var(--s-sunk);color:var(--s-mut)}
  #pb-edit .fixstat.s-ready,#pb-edit .fixstat.s-pushed,#pb-edit .fixstat.s-verified{background:var(--s-tint-green);color:var(--s-green-text)}
  #pb-edit .fixstat.s-suggested,#pb-edit .fixstat.s-edited{background:var(--s-tint-warn);color:var(--s-warn-text)}
  #pb-edit .fixstat.s-generating{background:var(--s-tint-blue);color:var(--s-blue-text)}
  #pb-edit .fixbefore{font-size:12.5px;color:var(--s-mut);margin:0 0 8px}
  #pb-edit .fixedit{display:block;width:100%;font-family:inherit;font-size:13.5px;line-height:1.55;background:var(--s-sunk);border:1px solid var(--s-border);border-radius:12px;padding:10px 12px;color:var(--s-ink);resize:vertical;max-height:320px}
  #pb-edit .fixedit.code{font-family:ui-monospace,Menlo,monospace;font-size:12px}
  #pb-edit .fixedit:focus{outline:none;border-color:var(--s-blue-text);box-shadow:0 0 0 3px var(--s-tint-blue)}
  #pb-edit .fixact{gap:8px;margin-top:10px}
  #pb-edit .fixact button{border:1px solid var(--s-border);background:var(--s-card);border-radius:999px;padding:7px 14px;font:inherit;font-size:12.5px;font-weight:700;color:var(--s-ink)}
  #pb-edit .fixact button:hover{border-color:var(--s-blue-text);color:var(--s-blue-text)}
  #pb-edit .fixact .fixgen{background:linear-gradient(180deg,#5E82C9,#4067B5);border-color:#4067B5;color:#fff}
  #pb-edit .serp-wrap{margin:14px 0 0} #pb-edit .serp{border-radius:14px;border-color:var(--s-border)}
  .pb-more{margin-top:8px} .pb-more>summary{cursor:pointer;font-size:14px;font-weight:800;color:var(--s-head);padding:10px 2px;list-style:none} .pb-more>summary::-webkit-details-marker{display:none}
  .pb-more>summary::before{content:"\\f054";font-family:"Font Awesome 6 Free";font-weight:900;font-size:10px;margin-right:9px;display:inline-block;transition:transform .2s} .pb-more[open]>summary::before{transform:rotate(90deg)}
  .pb-log{list-style:none;margin:0;padding:6px 0} .pb-log li{display:grid;grid-template-columns:90px 22px minmax(0,1fr);gap:8px;padding:7px 0;border-top:1px solid var(--s-border);font-size:13px} .pb-log li:first-child{border-top:0} .pb-log .d{color:var(--s-mut);font-weight:700;font-size:12px} .pb-log i{color:var(--s-mut)}
  @media (max-width:800px){.pb-row{grid-template-columns:1fr}.pb-row .acts{justify-content:flex-start}.pb-hand .f{grid-template-columns:1fr auto}.pb-hand .f b{grid-column:1/-1}}
  `;
  document.head.appendChild(s);
}

// ── mount + paint ──────────────────────────────────────────────────────────
function pbMount() {
  const tab = document.getElementById('ptab-4'); if (!tab) return false;
  if (document.getElementById('pb')) return true;
  const wrap = document.createElement('div'); wrap.id = 'pb'; wrap.className = 'pb';
  wrap.innerHTML = `<div id="pb-main"></div>
    <details class="pb-more" id="pb-log-box"><summary>Live-site log: everything the platform changed on this site</summary><div class="pb-card"><ul class="pb-log" id="pb-log"></ul></div></details>
    <details class="pb-more" id="pb-edit"><summary>Edit fixes: full list with Google previews and rewrites</summary><div id="pb-edit-slot"></div></details>`;
  tab.insertBefore(wrap, tab.firstChild);
  const fx = document.getElementById('fixes'); if (fx) document.getElementById('pb-edit-slot').appendChild(fx);
  return true;
}
function pbRender(force) {
  const c = activeClient; if (!c || OFFLINE || typeof PK === 'undefined' || !PK) return;
  pbStyles(); if (!pbMount()) return;
  pbPaint();
  const cid = c.id;
  pbLoadExtra(c, force).then(() => { if (activeClient && activeClient.id === cid) pbPaint(); }).catch(e => console.warn('publish', e));
}
function pbPaint() {
  const c = activeClient, el = document.getElementById('pb-main'); if (!c || !el) return;
  const x = PB.extra[c.id] || { upd: {}, live: {}, pushes: [], lastOk: null, events: [], changes: [] };
  const mode = pbMode(c), site = (typeof ctSite === 'function' ? ctSite(c) : c.url) || 'the site', plat = pbPlat(c);
  const nowM = typeof ctNowMonth === 'function' ? ctNowMonth(c) : 1;
  const monthOf = t => (typeof ctMonthOf === 'function' ? ctMonthOf(t) : 0);
  const sched = typeof contentSchedule === 'function' ? contentSchedule() : {};
  const gSched = typeof gbpSchedule === 'function' ? gbpSchedule() : {};
  // content: approved website pieces still on their way, plus this month's live ones
  const content = (PK.topics || []).map((t, i) => ({ t, i })).filter(o => o.t.kind !== 'gbp_post' && o.t.status === 'approved')
    .map(o => Object.assign(o, { st: pbContentState(o.t, c, mode, x, sched), m: monthOf(o.t) }))
    .filter(o => o.st.k !== 'live' || o.m === nowM || !o.m && o.st.at && Date.now() - Date.parse(o.st.at) < 35 * 864e5)
    .sort((a, b) => (Date.parse(a.st.at || 0) || 9e15) - (Date.parse(b.st.at || 0) || 9e15));
  const posts = (PK.topics || []).map((t, i) => ({ t, i })).filter(o => o.t.kind === 'gbp_post' && o.t.status === 'approved' && (monthOf(o.t) === nowM || !deliveredAt(o.t) && monthOf(o.t) <= nowM))
    .map(o => { const dl = deliveredAt(o.t), s = gSched[o.t._id || o.t.title]; return Object.assign(o, { dl, at: dl && dl !== '1' ? Date.parse(dl) : s ? s.when.getTime() : null }); })
    .sort((a, b) => (a.at || 9e15) - (b.at || 9e15));
  const hasTlp = (PK.topics || []).some(t => t.kind === 'landing' && t.status !== 'retired');
  const tlpMode = (c.setup || {}).tlp_mode === 'drip' ? 'drip' : 'all';
  posts.forEach(o => { o.sch = typeof gbpSchedOf === 'function' ? gbpSchedOf(o.t) : ''; });
  // approved posts for later months: schedule them in Google ahead of time
  const later = (PK.topics || []).map((t, i) => ({ t, i })).filter(o => o.t.kind === 'gbp_post' && o.t.status === 'approved' && monthOf(o.t) > nowM)
    .map(o => { const dl = deliveredAt(o.t), s = gSched[o.t._id || o.t.title], sch = typeof gbpSchedOf === 'function' ? gbpSchedOf(o.t) : ''; return Object.assign(o, { dl, sch, at: sch ? Date.parse(sch) : s ? s.when.getTime() : null }); })
    .sort((a, b) => (a.at || 9e15) - (b.at || 9e15));
  const laterOpen = later.filter(o => !o.dl);
  const fixes = (PK.fixes || []).map(f => ({ f, st: pbFixState(f, mode, x) })).filter(o => o.st);
  const unwritten = fixes.filter(o => o.st.k === 'unwritten');
  const ready = fixes.filter(o => o.st.k === 'ready');
  const hand = fixes.filter(o => o.st.k === 'handoff' || o.st.k === 'needs');
  const appliedF = fixes.filter(o => o.st.k === 'applied');
  const unsent = content.filter(o => o.st.k === 'unsent'), waitC = content.filter(o => o.st.k === 'handoff');
  const duePosts = posts.filter(o => !o.dl);
  // banner: how this client publishes
  let how;
  if (mode === 'wp') how = `<div class="pb-how ok"><div class="ic"><i class="fa-brands fa-wordpress"></i></div><div class="tx"><b>${esc(site)} is connected.</b> Approved items go out by themselves on their dates.</div></div>`;
  else if (mode === 'checking') how = `<div class="pb-how none"><div class="ic"><i class="fa-solid fa-circle-notch fa-spin"></i></div><div class="tx">Checking the connection to <b>${esc(site)}</b>…</div></div>`;
  else if (mode === 'down') how = `<div class="pb-how warn"><div class="ic"><i class="fa-solid fa-plug-circle-exclamation"></i></div><div class="tx"><b>We can't reach ${esc(site)} right now.</b> Publishing is on hold until the connector answers again.</div><button class="pb-btn" onclick="csRecheck()"><i class="fa-solid fa-rotate"></i> Check again</button></div>`;
  else if (mode === 'manual') how = `<div class="pb-how manual"><div class="ic"><i class="fa-solid fa-hand-holding"></i></div><div class="tx"><b>${esc(c.name || site)} is on ${esc(typeof csPlatName === 'function' ? csPlatName(plat) : plat)}.</b> Follow the hand-off steps below and paste each live link.</div></div>`;
  else how = `<div class="pb-how none"><div class="ic"><i class="fa-solid fa-link-slash"></i></div><div class="tx"><b>The website isn't connected yet.</b> Connect it on Setup, or mark it as a site we update by hand.</div><button class="pb-btn ghost" onclick="showPTab(1);csScrollTo('su2-site')">Go to Setup</button></div>`;
  // primary action
  let primary;
  if (mode === 'wp' && ready.length) primary = `<button class="pb-btn big" onclick="pbPreview()">Apply ${ready.length} fix${ready.length > 1 ? 'es' : ''} <i class="fa-solid fa-arrow-right"></i></button>`;
  else if (mode === 'wp' && unsent.length) primary = `<button class="pb-btn big" onclick="pbSend()">Send ${unsent.length} to the site <i class="fa-solid fa-arrow-right"></i></button>`;
  else if (waitC.length) primary = `<button class="pb-btn big" onclick="pbCopyPack()"><i class="fa-regular fa-copy"></i> Copy hand-off pack</button>`;
  else primary = `<button class="pb-btn big" onclick="showPTab(5)">Check report readiness <i class="fa-solid fa-arrow-right"></i></button>`;
  const sum = [[content.filter(o => o.st.k === 'live').length, 'live'], [content.filter(o => o.st.k === 'scheduled').length, 'scheduled'], [unsent.length + waitC.length, 'waiting'], [appliedF.length, 'fixes applied'], [ready.length + hand.length, 'fixes to apply']].filter(a => a[0]).map(a => `<b>${a[0]}</b> ${a[1]}`).join(' · ');
  const nothing = !content.length && !posts.length && !fixes.length;
  const allDone = !nothing && !unsent.length && !waitC.length && !ready.length && !hand.length && !duePosts.length && !content.some(o => o.st.k === 'attention');
  // content rows
  const cRow = o => { const t = o.t, st = o.st, open = PB.open[t._id];
    let acts = '';
    if (st.k === 'live' || st.k === 'scheduled') acts = st.url ? `<a href="${esc(st.url)}" target="_blank" rel="noopener">View on site <i class="fa-solid fa-arrow-up-right-from-square"></i></a>` : '';
    else if (st.k === 'unsent') acts = `<button class="pb-btn" onclick="pbSend()"${PB.running ? ' disabled' : ''}>Send to the site</button>`;
    else if (st.k === 'handoff') acts = `<button class="pb-btn ${open ? 'ghost' : ''}" onclick="PB.open['${esc(t._id)}']=!PB.open['${esc(t._id)}'];pbPaint()">${open ? 'Hide steps' : 'Hand-off steps'}</button>`;
    else if (st.k === 'attention') acts = `<button class="pb-btn ghost" onclick="csRecheck()">Check again</button>`;
    const ty = (typeof CAL_TYPES !== 'undefined' && CAL_TYPES[t.kind]) || ['Content'];
    return `<div class="pb-row"><div><div class="t">${esc(t.title)}</div><div class="m"><span class="pb-chip">${esc(ty[0])}</span><span class="pb-chip ${st.cls}">${st.k === 'live' ? '<i class="fa-regular fa-circle-check"></i> ' : ''}${esc(st.label)}</span>${st.k === 'live' && st.at ? `<span>since ${esc(pbShort(Date.parse(st.at)))}</span>` : st.at && st.k !== 'scheduled' ? `<span>due ${esc(pbDay(Date.parse(st.at)))}</span>` : ''}${st.sub ? `<span>${esc(st.sub)}</span>` : ''}</div></div><div class="acts">${acts}</div></div>${open && st.k === 'handoff' ? pbHandoff(o, plat) : ''}`; };
  const pRow = o => { const t = o.t, late = !o.dl && o.at && o.at < Date.now() - 864e5;
    if (o.sch) return `<div class="pb-row"><div><div class="t">${esc(t.title)}</div><div class="m"><span class="pb-chip ok"><i class="fa-regular fa-calendar-check"></i> Scheduled on GBP for ${esc(pbDay(Date.parse(o.sch)))}</span><span>counts as done that day</span></div></div>
      <div class="acts"><button class="pb-btn ghost" onclick="pbCopyTopic(${o.i},'text')"><i class="fa-regular fa-copy"></i> Copy text</button><button class="pb-btn ghost" onclick="markScheduled(${o.i},true).then(()=>pbPaint())">Undo</button></div></div>`;
    const canSched = !o.dl && o.at && o.at > Date.now() + 864e5 && typeof markScheduled === 'function';
    return `<div class="pb-row"><div><div class="t">${esc(t.title)}</div><div class="m">${o.dl ? `<span class="pb-chip ok"><i class="fa-solid fa-check"></i> Posted${o.dl !== '1' ? ' ' + esc(pbShort(Date.parse(o.dl))) : ''}</span>` : late ? `<span class="pb-chip red">Overdue since ${esc(pbShort(o.at))}</span>` : `<span class="pb-chip blue">Due ${o.at ? esc(pbDay(o.at)) : 'this month'}</span>`}</div></div>
      <div class="acts"><button class="pb-btn ghost" onclick="pbCopyTopic(${o.i},'text')"><i class="fa-regular fa-copy"></i> Copy text</button>${canSched ? `<button class="pb-btn ghost" onclick="markScheduled(${o.i}).then(()=>pbPaint())" title="You scheduled it inside Google Business Profile. It counts as done on its date."><i class="fa-regular fa-calendar-check"></i> Mark scheduled</button>` : ''}<button class="pb-btn ${o.dl ? 'ghost' : ''}" onclick="markPosted(${o.i}${o.dl ? ',true' : ''})">${o.dl ? 'Undo posted' : 'Mark posted'}</button></div></div>`; };
  const fRow = o => { const f = o.f, st = o.st, busy = PB.applying[f.id];
    const diff = (f.kind === 'title_tag' || f.kind === 'meta_description') && f.after ? `<div class="pb-diff">${f.before ? `<s>${esc(f.before)}</s> → ` : ''}<ins>${esc(f.after)}</ins></div>` : '';
    const txt = pbFixText(f), rich = /^(page_copy|internal_link|gbp_post)$/.test(f.kind) && typeof md2html === 'function';
    const sheet = st.k === 'handoff' && txt && !diff ? (rich ? `<div class="pb-sheet rich">${md2html(txt.slice(0, 6000))}</div>` : `<div class="pb-sheet">${esc(txt.slice(0, 1600))}</div>`) : '';
    const url = pbPageUrl(c, f.target);
    const need = st.k === 'needs' ? `<div class="pb-where"><i class="fa-solid fa-circle-info"></i><div>${st.miss && st.miss.length ? `This can't be built until the client's <b>${esc(st.miss.join(' and '))}</b> is filled in. Add it on Set up (Business facts), then click Rewrite and it can be applied.` : 'This fix has no code to apply yet. Click Rewrite to build it again.'}</div></div>` : '';
    const how = st.k === 'handoff' ? `<div class="pb-where"><i class="fa-solid fa-location-dot"></i><div><b>Where it goes:</b> ${esc(pbWhere(f, mode, plat))}${url && !/^(gbp_post|internal_link|robots_txt|llms_txt|sitemap_xml|redirect_map|security_headers)$/.test(f.kind) ? ` <a href="${esc(url)}" target="_blank" rel="noopener">Open ${esc(pbPage(f.target))} <i class="fa-solid fa-arrow-up-right-from-square"></i></a>` : ''}</div></div>` : '';
    let acts = '';
    if (busy) acts = '<span class="pb-chip"><i class="fa-solid fa-circle-notch fa-spin"></i> Applying</span>';
    else if (st.k === 'ready') acts = `<button class="pb-btn" onclick="pbApply('${esc(f.id)}')"${PB.running ? ' disabled' : ''}>Apply</button>`;
    else if (st.k === 'needs') acts = `<button class="pb-btn ghost" onclick="showPTab(1)">Open Set up</button><button class="pb-btn" onclick="pbRewriteFix('${esc(f.id)}')">Rewrite</button>`;
    else if (st.k === 'handoff') acts = `${txt ? `<button class="pb-btn ghost" onclick="pbCopyFix('${esc(f.id)}')"><i class="fa-regular fa-copy"></i> Copy</button>` : ''}<button class="pb-btn" onclick="pbMarkApplied('${esc(f.id)}')">Mark applied</button>`;
    else if (st.k === 'applied' && f.status === 'pushed' && !st.auto) acts = `<button class="pb-btn ghost" onclick="pbMarkApplied('${esc(f.id)}',true)">Undo</button>`;
    return `<div class="pb-row"><div><div class="t">${esc(f.label)} <span style="font-weight:500;color:var(--s-mut)">${esc(f.kind === 'internal_link' ? 'Across the site' : f.kind === 'gbp_post' ? 'Google Business Profile' : f.target === '/' || !f.target ? 'Home page' : f.target)}</span></div><div class="m"><span class="pb-chip ${st.cls}">${st.k === 'applied' ? '<i class="fa-solid fa-check"></i> ' : ''}${esc(st.label)}</span>${st.sub ? `<span>${esc(st.sub)}</span>` : ''}</div>${how}${need}${diff}${sheet}</div><div class="acts">${acts}</div></div>`; };
  const group = (list, n) => list.slice(0, n);
  const fixOrder = { ready: 0, handoff: 1, needs: 1, writing: 2, applied: 3 };
  const fixList = fixes.filter(o => o.st.k !== 'unwritten').sort((a, b) => (fixOrder[a.st.k] - fixOrder[b.st.k]) || (PB_SCHEMA(a.f.kind) - PB_SCHEMA(b.f.kind)));
  const showAll = PB.open.__fixes;
  el.innerHTML = `${how}
    <div class="pb-top"><div class="sum">${sum || 'Nothing on its way to the site yet'}</div>${primary}</div>
    ${PB.preview ? pbPreviewHtml(ready) : ''}
    ${allDone ? `<div class="pb-done"><i class="fa-solid fa-circle-check"></i><b>That's it. Everything for Month ${nowM} is live.</b><span style="color:var(--s-mut);font-size:13.5px">Next: check the report.</span></div>` : ''}
    ${nothing ? `<div class="pb-done" style="background:var(--s-card)"><b style="margin-top:0">Nothing to publish yet.</b><span style="color:var(--s-mut);font-size:13.5px">Approve drafts in Write content first.</span><div style="margin-top:12px"><button class="pb-btn" onclick="showPTab(3)">Go to Write content</button></div></div>` : ''}
    ${content.length || hasTlp ? `<section class="pb-sec"><h3><strong>Content</strong><small>${content.length} approved piece${content.length === 1 ? '' : 's'}</small></h3>
      ${hasTlp ? `<div class="pb-tlp"><span><b>Landing pages</b> ${tlpMode === 'drip' ? 'go live one by one across their months.' : 'go live together as soon as they reach the site.'}</span><span class="pb-seg"><button class="${tlpMode !== 'drip' ? 'on' : ''}" onclick="pbSetTlp('all')">All at once</button><button class="${tlpMode === 'drip' ? 'on' : ''}" onclick="pbSetTlp('drip')">Drip</button></span></div>` : ''}${content.length ? `<div class="pb-card">${content.map(cRow).join('')}</div>` : ''}</section>` : ''}
    ${posts.length || later.length ? `<section class="pb-sec"><h3><strong>Business Profile</strong> posts<small>${duePosts.length} to post · ${posts.length - duePosts.length} done</small></h3>
      ${posts.length ? `<div class="pb-card">${posts.map(pRow).join('')}</div>` : ''}
      ${later.length ? `<details class="pb-more" id="pb-later"${PB.open.__later ? ' open' : ''} ontoggle="PB.open.__later=this.open"><summary>Upcoming months: ${later.length} approved post${later.length > 1 ? 's' : ''}${laterOpen.length ? `, ${laterOpen.length} not scheduled in Google yet` : ', all scheduled'}</summary>
        ${laterOpen.length ? `<div class="pb-later-bar"><span>Scheduled these inside Google Business Profile already? Mark them so each one counts as done on its own date.</span><button class="pb-btn" onclick="pbScheduleAll()"><i class="fa-regular fa-calendar-check"></i> Mark all ${laterOpen.length} scheduled</button></div>` : ''}
        <div class="pb-card">${later.map(pRow).join('')}</div></details>` : ''}</section>` : ''}
    ${fixes.length ? `<section class="pb-sec"><h3><strong>Fixes</strong> and schema<small>${appliedF.length} of ${fixes.length} applied</small></h3>
      ${unwritten.length ? `<div class="pb-how none" style="margin-bottom:10px"><div class="ic"><i class="fa-solid fa-pen"></i></div><div class="tx"><b>${unwritten.length} fix${unwritten.length > 1 ? 'es are' : ' is'} not written yet.</b> They're written for this site before they can go out.</div><button class="pb-btn" onclick="approveAllFixes()">Write ${unwritten.length > 1 ? 'them' : 'it'}</button></div>` : ''}
      ${fixList.length ? `<div class="pb-card">${group(fixList, showAll ? 999 : 12).map(fRow).join('')}${fixList.length > 12 ? `<div class="pb-row"><div class="m">${showAll ? '' : `${fixList.length - 12} more`}</div><div class="acts"><button class="pb-btn ghost" onclick="PB.open.__fixes=!PB.open.__fixes;pbPaint()">${showAll ? 'Show fewer' : 'Show all'}</button></div></div>` : ''}</div>` : ''}</section>` : ''}`;
  pbPaintLog(x);
}
function pbPaintLog(x) {
  const el = document.getElementById('pb-log'); if (!el) return;
  const rows = [];
  (x.pushes || []).forEach(p => rows.push({ at: p.pushed_at, icon: p.ok ? 'fa-paper-plane' : 'fa-triangle-exclamation', text: p.ok ? `Sent to the site: ${p.scheduled || 0} scheduled, ${p.published || 0} published now, ${p.applied || 0} changes applied` : `Send failed: ${String(p.error || 'unknown error').slice(0, 140)}` }));
  (x.events || []).forEach(e => { if (e.published_at && Date.parse(e.published_at) <= Date.now()) rows.push({ at: e.published_at, icon: 'fa-globe', text: `Went live: ${e.title || 'a page'}`, url: e.url }); });
  (x.changes || []).forEach(ch => rows.push({ at: ch.changed_at, icon: 'fa-calendar', text: `${ch.title || 'Item'}${ch.to_due ? ' moved to ' + pbShort(Date.parse(ch.to_due)) : ''}${ch.site_result ? '. ' + ch.site_result : ''}${ch.undone_at ? ' (undone)' : ''}` }));
  rows.sort((a, b) => Date.parse(b.at || 0) - Date.parse(a.at || 0));
  el.innerHTML = rows.length ? rows.slice(0, 30).map(r => `<li><span class="d">${r.at ? esc(pbShort(Date.parse(r.at))) : ''}</span><i class="fa-solid ${r.icon}"></i><span>${esc(r.text)}${r.url ? ` <a href="${esc(r.url)}" target="_blank" rel="noopener" style="color:var(--s-blue-text);font-weight:700">View</a>` : ''}</span></li>`).join('') : '<li><span></span><span></span><span style="color:var(--s-mut)">Nothing changed on this site from the platform yet.</span></li>';
}

// ── hand-off card for sites we update by hand ──────────────────────────────
function pbParts(t) {
  const d = typeof splitDraft === 'function' ? splitDraft(t.body || '') : { body: t.body || '' };
  const md = String(d.body || '').replace(/^\s*#\s+[^\n]*\n+/, '');
  return { title: d.h1 || t.title, seoTitle: d.seo_title || t.title, seoDesc: d.seo_desc || '', slug: d.slug || '', md, html: typeof md2html === 'function' ? md2html(md) : md };
}
function pbHandoff(o, plat) {
  const t = o.t, p = pbParts(t), steps = PB_STEPS[plat] || PB_STEPS.other;
  const f = (lab, val, key) => val ? `<div class="f"><b>${lab}</b><span title="${esc(val)}">${esc(val)}</span><button class="pb-btn ghost" onclick="pbCopyTopic(${o.i},'${key}')"><i class="fa-regular fa-copy"></i></button></div>` : '';
  return `<div class="pb-hand"><b>How to put it on the site</b><ol>${steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>
    ${f('Page title', p.title, 'title')}${f('SEO title', p.seoTitle, 'seo_title')}${f('SEO description', p.seoDesc, 'seo_desc')}${f('Address', p.slug, 'slug')}
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button class="pb-btn" onclick="pbCopyTopic(${o.i},'body')"><i class="fa-regular fa-copy"></i> Copy the text</button>
      <button class="pb-btn ghost" onclick="pbDownload(${o.i})"><i class="fa-solid fa-file-arrow-down"></i> Download (.doc)</button>
      ${t.image ? `<a class="pb-btn ghost" href="${esc(t.image)}" target="_blank" rel="noopener" download><i class="fa-regular fa-image"></i> Image</a>` : ''}</div>
    <div class="lk"><input id="pb-link-${esc(t._id)}" type="url" placeholder="Paste the live link, e.g. https://${esc((typeof ctSite === 'function' && ctSite(activeClient)) || 'site.com')}/page"><button class="pb-btn" onclick="pbLiveLink(${o.i})">It's live</button></div></div>`;
}

// ── actions ────────────────────────────────────────────────────────────────
async function pbClip(html, text) {
  try {
    if (html && window.ClipboardItem && navigator.clipboard.write) await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })]);
    else await navigator.clipboard.writeText(text);
    showToast('Copied', false, true);
  } catch (e) { showToast('Copy failed: ' + e.message, true); }
}
function pbCopyTopic(i, what) {
  const t = PK.topics[i]; if (!t) return;
  if (t.kind === 'gbp_post' || what === 'text') return pbClip(null, String(t.body || '').replace(/^\s*#+\s*/gm, '').trim());
  const p = pbParts(t);
  if (what === 'body') return pbClip(p.html, p.md);
  return pbClip(null, { title: p.title, seo_title: p.seoTitle, seo_desc: p.seoDesc, slug: p.slug }[what] || '');
}
async function pbSetTlp(mode) {
  const c = activeClient; if (!c) return;
  const su = Object.assign({}, c.setup || {}, { tlp_mode: mode === 'drip' ? 'drip' : 'all' });
  const { error } = await sb.from('clients').update({ setup: su }).eq('id', c.id);
  if (error) { showToast('Not saved: ' + error.message, true); return; }
  c.setup = su; pbPaint();
  const live = typeof ctWpOn === 'function' && ctWpOn(c) && c.wp_api_key && (!c.status || c.status === 'active');
  showToast(mode === 'drip' ? 'Landing pages will go live one by one across their months.' + (live ? ' Updating the site…' : '') : 'Landing pages will go live together.' + (live ? ' Updating the site…' : ''), false, true);
  if (live && typeof ctQueuePush === 'function') ctQueuePush();
}
async function pbScheduleAll() {
  const ids = (PK.topics || []).map((t, i) => ({ t, i })).filter(o => o.t.kind === 'gbp_post' && o.t.status === 'approved' && !deliveredAt(o.t) && typeof gbpPostDate === 'function' && gbpPostDate(o.t) > Date.now() + 864e5);
  if (!ids.length) return;
  if (!confirm(`Mark ${ids.length} Business Profile post${ids.length > 1 ? 's' : ''} as scheduled in Google? Each one counts as done on its own date.`)) return;
  let ok = 0; for (const o of ids) { if (await markScheduled(o.i, false, true)) ok++; }
  if (typeof renderQueue === 'function') renderQueue();
  pbPaint(); showToast(`Marked ${ok} post${ok === 1 ? '' : 's'} as scheduled.`, false, true);
}
function pbCopyFix(id) { const f = (PK.fixes || []).find(x => x.id === id); if (!f) return; const t = pbFixText(f); if (/^(page_copy|internal_link)$/.test(f.kind) && typeof md2html === 'function') pbClip(md2html(t), typeof mdToPlain === 'function' ? mdToPlain(t) : t); else if (f.kind === 'gbp_post' && typeof mdToPlain === 'function') pbClip(null, mdToPlain(t)); else pbClip(null, t); }
function pbCopyPack() {
  const c = activeClient, x = PB.extra[c.id] || { live: {}, upd: {} }, sched = typeof contentSchedule === 'function' ? contentSchedule() : {};
  const list = (PK.topics || []).filter(t => t.kind !== 'gbp_post' && t.status === 'approved' && pbContentState(t, c, pbMode(c), x, sched).k === 'handoff');
  if (!list.length) { showToast('Nothing is waiting for hand-off', true); return; }
  const parts = list.map(pbParts);
  const html = parts.map(p => `<h1>${esc(p.title)}</h1><p><b>SEO title:</b> ${esc(p.seoTitle)}<br><b>SEO description:</b> ${esc(p.seoDesc)}${p.slug ? `<br><b>Address:</b> ${esc(p.slug)}` : ''}</p>${p.html}<hr>`).join('');
  const text = parts.map(p => `# ${p.title}\nSEO title: ${p.seoTitle}\nSEO description: ${p.seoDesc}${p.slug ? '\nAddress: ' + p.slug : ''}\n\n${p.md}`).join('\n\n----------\n\n');
  pbClip(html, text);
}
function pbDownload(i) {
  const t = PK.topics[i]; if (!t) return; const p = pbParts(t);
  const doc = `<html><head><meta charset="utf-8"><title>${esc(p.title)}</title></head><body><p><b>SEO title:</b> ${esc(p.seoTitle)}<br><b>SEO description:</b> ${esc(p.seoDesc)}${p.slug ? `<br><b>Address:</b> ${esc(p.slug)}` : ''}</p><h1>${esc(p.title)}</h1>${p.html}</body></html>`;
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([doc], { type: 'application/msword' }));
  a.download = (p.slug || p.title).replace(/^\/+|\/+$/g, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 60) + '.doc';
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
async function pbLiveLink(i) {
  const t = PK.topics[i]; if (!t || !t._id) return;
  const inp = document.getElementById('pb-link-' + t._id), url = String(inp && inp.value || '').trim();
  let u; try { u = new URL(url); } catch (_) { showToast('Paste the full link, starting with https://', true); return; }
  if (!/^https?:$/.test(u.protocol)) { showToast('Paste the full link, starting with https://', true); return; }
  const site = typeof ctSite === 'function' ? ctSite(activeClient) : '';
  if (site && !u.hostname.replace(/^www\./, '').endsWith(site)) { if (!confirm(`That link isn't on ${site}. Save it anyway?`)) return; }
  const row = { state: 'delivered', delivered_at: new Date().toISOString(), delivered_by: me.id || null, asset_url: u.href };
  const { error } = await sb.from('deliverables').update(row).eq('topic_id', t._id);
  if (error) { showToast('Not saved: ' + error.message, true); return; }
  (PK.campaign || []).forEach(d => { if (d.topic_id === t._id) Object.assign(d, row); });
  delete PB.open[t._id];
  showToast(`Marked live: ${t.title}`, false, true);
  renderQueue();
}
async function pbSend() {
  if (PB.running || typeof sfPushQuiet !== 'function') return;
  PB.running = true; pbPaint(); showToast('Sending approved work to the site…');
  try {
    const r = await sfPushQuiet();
    if (r.ok) showToast(`Sent. ${r.scheduled != null ? r.scheduled + ' scheduled to go live on their dates.' : ''}`, false, true);
    else showToast('Not sent: ' + (r.error || 'unknown problem'), true);
  } finally { PB.running = false; pbRefresh(); }
}
function pbRefresh() { const c = activeClient; if (!c) return; PB.extra[c.id] = null; if (typeof CS !== 'undefined') CS.extra[c.id] = null; if (typeof CT !== 'undefined') CT.extra[c.id] = null; if (typeof csRender === 'function') csRender(); pbRender(true); }
async function pbRewriteFix(id) {
  if (typeof invokeGenFixes !== 'function') return;
  showToast('Rewriting the fix…');
  try { await invokeGenFixes([id]); } finally { pbRefresh(); }
}
async function pbApplyOne(f) {
  PB.applying[f.id] = true; pbPaint();
  try {
    if (PB_ROW.has(f.kind)) {
      const { data, error } = await sb.functions.invoke('publish-wp', { body: { client_id: activeClient.id, fix_id: f.id } });
      let msg = data && data.error; if (error) { msg = error.message; try { const b = await error.context.json(); msg = (b.error === 'publish failed' && b.detail) ? String(b.detail).replace(/^Error:\s*/, '') : (b.error || b.detail || msg); } catch (_) {} }
      if (msg && /could not resolve target page/i.test(msg)) msg = `WordPress has no page or post at ${f.target} (it may be a listing page or the address changed), so this has to be applied by hand`;
      if (msg) throw new Error(msg);
    } else {
      const r = await sfPushQuiet(); if (!r.ok) throw new Error(r.error || 'the site didn\'t accept it');
    }
    const { error: uErr } = await sb.from('fixes').update({ status: 'pushed', updated_at: new Date().toISOString() }).eq('id', f.id);
    if (!uErr) f.status = 'pushed';
    return true;
  } catch (e) { showToast(`${f.label} on ${pbPage(f.target)} not applied: ${e.message}`, true); return false; }
  finally { delete PB.applying[f.id]; }
}
async function pbApply(id) {
  const f = (PK.fixes || []).find(x => x.id === id); if (!f || PB.running) return;
  PB.running = true;
  try { if (await pbApplyOne(f)) showToast(`Applied: ${f.label} on ${f.target}`, false, true); }
  finally { PB.running = false; pbRefresh(); if (typeof renderFixes === 'function') renderFixes(); }
}
function pbPreview() { PB.preview = !PB.preview; pbPaint(); if (PB.preview) setTimeout(() => { const p = document.querySelector('.pb-prev'); if (p) p.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 60); }
function pbPreviewHtml(ready) {
  const li = o => { const f = o.f; const d = (f.kind === 'title_tag' || f.kind === 'meta_description') ? `<div class="pb-diff">${f.before ? `<s>${esc(f.before)}</s> → ` : ''}<ins>${esc(f.after)}</ins></div>` : `<div class="pb-diff">${PB_SCHEMA(f.kind) ? 'Adds structured data (invisible to visitors)' : 'Site file, invisible to visitors'}</div>`;
    return `<li><b>${esc(f.label)}</b> on ${esc(f.target)}${d}</li>`; };
  return `<div class="pb-prev"><b>${ready.length === 1 ? 'This change goes' : `These ${ready.length} changes go`} to the site${ready.length > 1 ? ', one at a time' : ''}.</b> ${ready.length === 1 ? 'It doesn\'t' : 'None of them'} change how the site looks.<ul>${ready.map(li).join('')}</ul>
    <button class="pb-btn" onclick="pbApplyAll()"${PB.running ? ' disabled' : ''}>Apply all ${ready.length}</button> <button class="pb-btn ghost" onclick="PB.preview=false;pbPaint()">Cancel</button></div>`;
}
async function pbApplyAll() {
  const c = activeClient; if (!c || PB.running) return;
  const x = PB.extra[c.id] || { upd: {}, lastOk: null };
  const ready = (PK.fixes || []).filter(f => { const s = pbFixState(f, pbMode(c), x); return s && s.k === 'ready'; });
  if (!ready.length) return;
  PB.running = true; PB.preview = false;
  let ok = 0, bad = 0;
  try {
    // per-fix pushes first, one at a time; site files go in one package send
    for (const f of ready.filter(f => PB_ROW.has(f.kind))) { (await pbApplyOne(f)) ? ok++ : bad++; pbPaint(); }
    const pkg = ready.filter(f => !PB_ROW.has(f.kind));
    if (pkg.length) {
      const r = await sfPushQuiet();
      if (r.ok) { for (const f of pkg) { const { error } = await sb.from('fixes').update({ status: 'pushed', updated_at: new Date().toISOString() }).eq('id', f.id); if (!error) { f.status = 'pushed'; ok++; } } }
      else { bad += pkg.length; showToast('Site files not sent: ' + (r.error || 'unknown problem'), true); }
    }
    showToast(bad ? `${ok} applied, ${bad} didn't go through. They're still in the list.` : (ok === 1 ? 'Fix applied.' : `All ${ok} fixes applied.`), !!bad, !bad);
  } finally { PB.running = false; pbRefresh(); if (typeof renderFixes === 'function') renderFixes(); }
}
async function pbMarkApplied(id, undo) {
  const f = (PK.fixes || []).find(x => x.id === id); if (!f) return;
  const status = undo ? 'ready' : 'pushed';
  const { error } = await sb.from('fixes').update({ status, updated_at: new Date().toISOString() }).eq('id', id);
  if (error) { showToast('Not saved: ' + error.message, true); return; }
  f.status = status;
  showToast(undo ? 'Back on the fix sheet' : `Marked applied. The next audit checks it.`, false, !undo);
  if (typeof renderFixes === 'function') renderFixes(); else pbPaint();
}

// ── hooks ──────────────────────────────────────────────────────────────────
if (typeof renderFixes === 'function') { const _pbRenderFixes = renderFixes; renderFixes = function () { _pbRenderFixes.apply(this, arguments); try { pbRender(); } catch (e) { console.warn('publish', e); } }; }
if (typeof renderQueue === 'function') { const _pbRenderQueue = renderQueue; renderQueue = function () { _pbRenderQueue.apply(this, arguments); try { if (document.getElementById('pb')) pbPaint(); } catch (_) {} }; }
if (typeof csRecheck === 'function') { const _pbRecheck = csRecheck; csRecheck = async function () { const r = await _pbRecheck.apply(this, arguments); try { pbRender(true); } catch (_) {} return r; }; }
