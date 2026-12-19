// ════════════════════════════════════════════════════════════
//  CLIENT SHELL + SETUP (console V5.63.0, redesign stage 2)
//  The client page gets the redesign's chrome:
//    • Client header: name, partner, plan, contract month, strategist, a live
//      website connection pill, ONE "Next:" button (the most important thing
//      for this client right now) and an overflow menu (downloads, Trello,
//      contract, intake, guided setup, full overview).
//    • Progress stepper instead of the numbered tabs: Set up · Plan the work
//      · Write content · Publish it · Report and renew, each done / current /
//      blocked (with a count), computed from real signals.
//    • Setup screen: a section checklist on the left; Basics, a Website
//      connection card (one status, one button), a Connections checklist
//      (Search Console, Business Profile, reviews, listings, Analytics,
//      Trello: owner, requested on, waiting N days, copy-ready requests,
//      fix button), Business facts and Searches to win; and a bottom bar
//      "Setup N of 7 done · Build the plan".
//  The existing panels (Platform Access, Reputation, LLO, Business Facts,
//  Content Targeting, Client notes) are moved into the new sections, so all
//  their buttons keep working. The old header and tab bar stay in the page,
//  hidden, so nothing that writes to them breaks.
// ════════════════════════════════════════════════════════════
const CS = { extra: {}, wp: {}, wpBusy: {}, menuOpen: false };
const CS_LATEST_CONNECTOR = '1.23.2';
const CS_TABS = [
  { n: 1, verb: 'Set', rest: 'up', icon: 'fa-sliders' },
  { n: 2, verb: 'Plan', rest: 'the work', icon: 'fa-route' },
  { n: 3, verb: 'Write', rest: 'content', icon: 'fa-pen-nib' },
  { n: 4, verb: 'Publish', rest: 'it', icon: 'fa-paper-plane' },
  { n: 5, verb: 'Report', rest: 'and renew', icon: 'fa-chart-column' },
];
const csVer = v => String(v || '0').split('.').map(n => parseInt(n, 10) || 0);
// a WordPress connector older than the latest (Fourge has its own versions)
const csStale = wp => !!(wp && wp.platform !== 'fourge' && csOlder(wp.version, CS_LATEST_CONNECTOR));
const csOlder = (a, b) => { const x = csVer(a), y = csVer(b); for (let i = 0; i < 3; i++) { if ((x[i] || 0) < (y[i] || 0)) return true; if ((x[i] || 0) > (y[i] || 0)) return false; } return false; };
const csDays = iso => iso ? Math.floor((Date.now() - Date.parse(iso)) / 864e5) : null;
const csDate = iso => iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Chicago' }) : '';

// ── data ───────────────────────────────────────────────────────────────────
async function csLoadExtra(c, force) {
  if (!force && CS.extra[c.id]) return CS.extra[c.id];
  const pk = (typeof PK !== 'undefined' && PK.package_ids) || [];
  const [cl, h, sn, ap, ps] = await Promise.all([
    sb.from('clients').select('gbp_place_id,local_incite_location_id,al_client_id,al_synced_at,gbp_location_title,trello_card_id,ga4_connected,gsc_property,gsc_manage_error,setup,intake').eq('id', c.id).maybeSingle(),
    sb.from('gsc_pull_health').select('last_status,last_success_at,error_code').eq('client_id', c.id).maybeSingle(),
    sb.from('report_snapshots').select('built_at').eq('client_id', c.id).order('built_at', { ascending: false }).limit(1).maybeSingle(),
    pk.length ? sb.from('content_drafts').select('approved_at').in('package_id', pk).not('approved_at', 'is', null).order('approved_at', { ascending: false }).limit(1).maybeSingle() : Promise.resolve({ data: null }),
    sb.from('site_pushes').select('pushed_at,ok').eq('client_id', c.id).order('pushed_at', { ascending: false }).limit(1).maybeSingle(),
  ]);
  const x = { ...(cl.data || {}), health: h.data || null, lastReport: sn.data && sn.data.built_at, lastApproval: ap.data && ap.data.approved_at, lastPush: ps.data || null };
  if (cl.data) { if (c.setup === undefined || !c.setup || !Object.keys(c.setup).length) c.setup = cl.data.setup || {}; if (c._intake === undefined) c._intake = cl.data.intake || {}; }
  CS.extra[c.id] = x;
  return x;
}
async function csCheckWp(c, force) {
  // no key: only ask the site (diagnosis) when someone presses Check again
  if (!c.wp_api_key && !force) { CS.wp[c.id] = { connected: false, reason: 'no key' }; return CS.wp[c.id]; }
  if (!force && CS.wp[c.id]) return CS.wp[c.id];
  if (CS.wpBusy[c.id]) return null;
  CS.wpBusy[c.id] = true;
  try {
    const { data } = await sb.functions.invoke('publish-wp', { body: { client_id: c.id, check: true } }); CS.wp[c.id] = Object.assign(data || { connected: false }, { at: new Date().toISOString() });
    // the check switches example.com <-> www.example.com when the site redirects there; show the corrected URL
    try { const { data: u } = await sb.from('clients').select('url').eq('id', c.id).maybeSingle(); if (u && u.url && u.url !== c.url) { c.url = u.url; if (typeof activeClient !== 'undefined' && activeClient && activeClient.id === c.id) activeClient.url = u.url; const g = (typeof groupClients !== 'undefined' && groupClients || []).find(x => x.id === c.id); if (g) g.url = u.url; } } catch (_) {}
  }
  catch (e) { CS.wp[c.id] = { connected: false, reason: String(e.message || e), at: new Date().toISOString() }; }
  finally { CS.wpBusy[c.id] = false; }
  return CS.wp[c.id];
}
const csIv = c => (c && c._intake) || {};
const csKw = c => { const iv = csIv(c); let n = 0; for (let i = 1; i <= 40; i++) if (String(iv['kw' + i] || '').trim()) n++; return n; };
const csConn = c => ((c && c.setup) || {}).conn || {};
async function csSetConn(key, patch) {
  const c = activeClient; if (!c) return;
  const su = { ...(c.setup || {}) }; su.conn = { ...(su.conn || {}) };
  su.conn[key] = patch ? { ...(su.conn[key] || {}), ...patch } : undefined;
  if (!patch) delete su.conn[key];
  c.setup = su;
  const { error } = await sb.from('clients').update({ setup: su }).eq('id', c.id);
  if (error) showToast('Could not save: ' + error.message, true);
  csRender();
}

// ── signals → statuses ─────────────────────────────────────────────────────
// each: { key, label, icon, state ok|wait|bad|todo|off, text, owner, meta, actions:[[label, js, primary]] , counted, required }
function csItems(c) {
  const x = CS.extra[c.id] || {}, iv = csIv(c), conn = csConn(c), wp = CS.wp[c.id];
  const plat = iv.site_platform || '';
  const req = k => conn[k] && conn[k].requested_at ? conn[k] : null;
  const waiting = (k, who) => { const r = req(k); if (!r) return null; const d = csDays(r.requested_at);
    if (r.skipped) return { state: 'wait', meta: `Skipped for now by ${r.by || 'us'} on ${csDate(r.requested_at)}: the site is still being built. Work goes out as a hand-off until it's connected.`, text: 'Skipped for now: the site is still being built.', owner: who }; return { state: d > 14 ? 'bad' : 'wait', meta: `Requested ${csDate(r.requested_at)} by ${r.by || 'us'} · waiting ${d} day${d === 1 ? '' : 's'}${d > 14 ? ' (chase it)' : ''}`, owner: who }; };
  const items = [];
  // 1 basics
  const basicsOk = !!(c.url && c.market && c.tier && (c.engagement_start_date || c.contract_is_evergreen));
  items.push({ key: 'basics', label: 'Basics', icon: 'fa-file-signature', counted: true, required: true, state: basicsOk ? 'ok' : 'bad', text: basicsOk ? 'Website, market, plan and contract are set.' : 'Add the website, market, plan and start date.', owner: 'us' });
  // 2 website connection
  let site;
  if (wp && wp.connected) site = csStale(wp) ? { state: 'wait', text: `Connected, but the connector is out of date (${wp.version || 'unknown'}).`, owner: 'Fortified 44i' } : { state: 'ok', text: 'Connected. We can publish, schedule and apply fixes.', owner: 'us' };
  else if (plat === 'fourge' && !c.wp_api_key) site = { state: 'bad', text: 'Fourge site: save its SEO package key to publish from here.', owner: 'us' };
  else if (plat && plat !== 'wordpress' && plat !== 'fourge') site = { state: 'ok', text: `Built on ${csPlatName(plat)}: manual hand-off.`, owner: 'us' };
  else if (wp === undefined && c.wp_api_key) site = { state: 'todo', text: 'Checking the site…', owner: 'us' };
  else site = Object.assign({ state: 'bad', text: 'Not connected yet.', owner: 'us' }, waiting('site', 'their web person') || {});
  items.push(Object.assign({ key: 'site', label: 'Website connection', icon: 'fa-globe', counted: true, required: true, decided: site.state === 'ok' || site.state === 'wait' }, site));
  // 3 search console
  const h = x.health || null;
  let gsc;
  if (c.gsc && h && h.last_status === 'success') gsc = { state: 'ok', text: `Data coming in. Last pulled ${csDate(h.last_success_at)}.`, owner: 'us' };
  else if (c.gsc && h && h.last_status && h.last_status !== 'success') gsc = { state: 'bad', text: `Connected, but Google won't share the data${h.error_code ? ` (${String(h.error_code).replace(/_/g, ' ')})` : ''}.`, owner: 'client' };
  else if (c.gsc) gsc = { state: 'ok', text: 'Connected. Waiting for the first data pull.', owner: 'us' };
  else gsc = Object.assign({ state: 'bad', text: 'Not connected. We need Owner access, or to verify the site ourselves.', owner: 'client' }, waiting('gsc', 'client') || {});
  items.push(Object.assign({ key: 'gsc', label: 'Search Console', icon: 'fa-magnifying-glass-chart', counted: true }, gsc));
  // 4 business profile
  let gbp;
  if (x.gbp_place_id || c.gbp) gbp = { state: 'ok', text: x.gbp_location_title ? `Linked: ${x.gbp_location_title}.` : 'Listing linked.', owner: 'us' };
  else gbp = Object.assign({ state: 'bad', text: 'Listing not linked yet.', owner: 'us' }, waiting('gbp', 'client') || {});
  items.push(Object.assign({ key: 'gbp', label: 'Google Business Profile', icon: 'fa-store', counted: true }, gbp));
  // 5 reviews
  let rep;
  if (x.local_incite_location_id) rep = { state: 'ok', text: 'Reviews come from Local Incite.', owner: 'us' };
  else if (x.gbp_place_id) rep = { state: 'ok', text: 'Using Google reviews (no Local Incite location linked).', owner: 'us' };
  else rep = { state: 'bad', text: 'No review source linked. Link the Local Incite location, or the Google listing.', owner: 'us' };
  items.push(Object.assign({ key: 'rep', label: 'Reputation', icon: 'fa-star', counted: true }, rep));
  // 6 business facts
  const miss = typeof intakeMissing === 'function' ? intakeMissing() : [];
  items.push({ key: 'facts', label: 'Business facts', icon: 'fa-address-card', counted: true, required: true, state: miss.length ? 'bad' : 'ok', text: miss.length ? `Missing: ${miss.join(', ')}.` : 'Name, address, phone and hours are in.', owner: 'us' });
  // 7 searches to win
  const kw = csKw(c);
  items.push({ key: 'aims', label: 'Searches to win', icon: 'fa-bullseye', counted: true, required: true, state: kw >= 3 ? 'ok' : 'bad', text: kw >= 3 ? `${kw} searches to win.` : `${kw} of at least 3 searches to win.`, owner: 'us' });
  // not counted
  items.push(x.al_client_id ? { key: 'llo', label: 'Listings (Advice Local)', icon: 'fa-map-pin', state: 'ok', text: `Synced${x.al_synced_at ? ' ' + csDate(x.al_synced_at) : ''}.`, owner: 'us' }
    : { key: 'llo', label: 'Listings (Advice Local)', icon: 'fa-map-pin', state: 'off', text: 'Not set up for this client.', owner: 'us' });
  items.push(c.ga4 || x.ga4_connected ? { key: 'ga4', label: 'Google Analytics', icon: 'fa-chart-line', state: 'ok', text: 'Access confirmed.', owner: 'us' }
    : Object.assign({ key: 'ga4', label: 'Google Analytics', icon: 'fa-chart-line', state: 'todo', text: 'Optional. Ask the client to add us.', owner: 'client' }, waiting('ga4', 'client') || {}));
  items.push(x.trello_card_id || c.trello_card_id ? { key: 'trello', label: 'Trello card', icon: 'fa-brands fa-trello', state: 'ok', text: 'Card exists.', owner: 'us' }
    : { key: 'trello', label: 'Trello card', icon: 'fa-brands fa-trello', state: 'todo', text: 'Created when the plan is built and handed off.', owner: 'us' });
  return items;
}
const csPlatName = p => ({ wordpress: 'WordPress', squarespace: 'Squarespace', wix: 'Wix', shopify: 'Shopify', fourge: 'Fourge CMS', other: 'another platform' }[p] || p);
function csStepStates(c) {
  const items = csItems(c), x = CS.extra[c.id] || {};
  const setupBad = items.filter(i => i.counted && i.state === 'bad').length;
  const setupDone = items.filter(i => i.required).every(i => i.state === 'ok' || (i.key === 'site' && i.decided));
  const planned = !!(PK && PK.audit && (PK.campaign || []).length);
  const drafted = (PK.topics || []).filter(t => t.status === 'drafted').length;
  const approved = (PK.topics || []).filter(t => t.status === 'approved' && t.kind !== 'gbp_post').length;
  const wpOn = CS.wp[c.id] && CS.wp[c.id].connected;
  const pushStale = wpOn && approved && (!x.lastPush || !x.lastPush.ok || (x.lastApproval && Date.parse(x.lastApproval) > Date.parse(x.lastPush.pushed_at)));
  const reported = x.lastReport && new Date(x.lastReport) >= new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const st = [
    { state: setupDone ? (setupBad ? 'blocked' : 'done') : 'todo', count: setupBad },
    { state: planned ? 'done' : 'todo', count: 0 },
    { state: drafted ? 'blocked' : approved ? 'done' : 'todo', count: drafted },
    { state: pushStale ? 'blocked' : wpOn && x.lastPush && x.lastPush.ok ? 'done' : 'todo', count: pushStale ? 1 : 0 },
    { state: reported ? 'done' : 'todo', count: 0 },
  ];
  return { st, items, drafted, approved, pushStale, reported, planned, setupBad, setupDone };
}
const CS_FIX = { basics: 'Finish the basics', site: 'Connect the website', gsc: 'Connect Search Console', gbp: 'Link the Business Profile', rep: 'Link the reviews', facts: 'Finish the business facts', aims: 'Add searches to win' };
function csNext(c) {
  const s = csStepStates(c), bad = s.items.filter(i => i.counted && i.state === 'bad');
  if (!s.setupDone && bad.length) return { label: CS_FIX[bad[0].key] || 'Finish setup', js: `showPTab(1);csScrollTo('su2-${['basics', 'site', 'facts', 'aims'].includes(bad[0].key) ? bad[0].key : 'conn'}')` };
  if (!s.planned) return { label: 'Build the plan', js: 'csBuild()' };
  const waiting = (PK.topics || []).filter(t => t.status === 'queued' && !t.topicOk && !(typeof ctInTray === 'function' && ctInTray(t))).length;
  if (waiting) return { label: `Approve ${waiting} topic${waiting > 1 ? 's' : ''}`, js: 'showPTab(3)' };
  if (s.drafted) return { label: `Review ${s.drafted} draft${s.drafted > 1 ? 's' : ''}`, js: 'showPTab(3)' };
  if (s.pushStale) return { label: 'Schedule posts', js: 'schedulePostsOnSite()' };
  if (bad.length) return { label: CS_FIX[bad[0].key] || 'Finish setup', js: `showPTab(1);csScrollTo('su2-conn')` };
  if (!s.reported) return { label: 'Build this month\'s report', js: 'showPTab(5)' };
  return { label: 'Check the calendar', js: `showPTab(2);csScrollTo('cal-client')` };
}
function csScrollTo(id) { setTimeout(() => { const el = document.getElementById(id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 120); }

// ── styles ─────────────────────────────────────────────────────────────────
function csStyles() {
  if (document.getElementById('cs-css')) return;
  const s = document.createElement('style'); s.id = 'cs-css';
  s.textContent = `
  #v-package.v2 .pkg-hero,#v-package.v2 #ptabs{display:none}
  #v-package.v2 #ptab-1>.howto,#v-package.v2 #ptab-1>.gen-row,#v-package.v2 #ptab-1>.section-h{display:none}
  .cs-head{font-family:'Manrope',system-ui,sans-serif;display:flex;gap:16px;align-items:flex-start;flex-wrap:wrap;margin:4px 0 16px}
  .cs-head .t{flex:1;min-width:280px}
  .cs-head h1{margin:0;font-size:30px;font-weight:800;letter-spacing:-.01em;color:var(--s-head);line-height:1.15;text-transform:none;border:0;padding:0}
  .cs-chips{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;align-items:center}
  .cs-chip{display:inline-flex;gap:6px;align-items:center;border-radius:999px;padding:4px 11px;font-size:12.5px;font-weight:700;background:var(--s-sunk);color:var(--s-mut);white-space:nowrap}
  .cs-chip.ok{background:var(--s-tint-green);color:var(--s-green-text)} .cs-chip.warn{background:var(--s-tint-warn);color:var(--s-warn-text)} .cs-chip.bad{background:var(--s-tint-crit);color:#C0392B} .cs-chip.blue{background:var(--s-tint-blue);color:var(--s-blue-text)}
  .cs-chip.click{cursor:pointer} .cs-chip.click:hover{filter:brightness(.97)}
  .cs-chip .dot{width:7px;height:7px;border-radius:50%;background:currentColor}
  .cs-act{display:flex;gap:8px;align-items:center;position:relative}
  .cs-next{border:0;border-radius:999px;padding:12px 22px;font:inherit;font-weight:700;font-size:14.5px;background:#629AD0;color:#fff;cursor:pointer;display:inline-flex;gap:10px;align-items:center;box-shadow:0 2px 0 rgba(44,72,99,.25);transition:background .2s,transform .15s}
  .cs-next:hover{background:#4F88BF} .cs-next:hover i{transform:translateX(3px)} .cs-next i{transition:transform .2s}
  .cs-next small{font-weight:600;opacity:.8;margin-right:-2px}
  .cs-more{border:0;border-radius:999px;width:42px;height:42px;background:var(--s-card);box-shadow:inset 0 0 0 1.5px var(--s-border);color:var(--s-ink);cursor:pointer;font-size:16px}
  .cs-menu{position:absolute;right:0;top:48px;z-index:60;background:var(--s-card);border:1px solid var(--s-border);border-radius:16px;box-shadow:0 20px 40px -14px rgba(15,27,40,.35);padding:6px;min-width:250px;animation:csIn .18s both}
  .cs-menu button,.cs-menu a{display:flex;gap:10px;align-items:center;width:100%;border:0;background:none;text-align:left;font:inherit;font-size:13.5px;color:var(--s-ink);padding:9px 12px;border-radius:10px;cursor:pointer;text-decoration:none}
  .cs-menu button:hover,.cs-menu a:hover{background:var(--s-sunk)} .cs-menu i{width:16px;text-align:center;color:var(--s-mut)} .cs-menu hr{border:0;border-top:1px solid var(--s-border);margin:4px 6px}
  .cs-steps{display:flex;align-items:stretch;gap:0;background:var(--s-card);border:1px solid var(--s-border);border-radius:20px;padding:8px;margin:0 0 20px;font-family:'Manrope',system-ui,sans-serif;overflow-x:auto}
  .cs-step{flex:1;min-width:150px;border:0;background:none;border-radius:14px;padding:10px 12px;display:flex;gap:11px;align-items:center;cursor:pointer;text-align:left;font:inherit;color:var(--s-mut);transition:background .2s}
  .cs-step:hover{background:var(--s-sunk)}
  .cs-step .n{width:30px;height:30px;border-radius:999px;flex:none;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:13px;border:2px solid var(--s-border);background:var(--s-card);color:var(--s-mut);transition:all .3s;position:relative}
  .cs-step .l{font-size:14px;line-height:1.2} .cs-step .l b{font-weight:800;color:var(--s-ink)} .cs-step .l small{display:block;font-size:11.5px;color:var(--s-mut);margin-top:2px}
  .cs-step.done .n{background:#A2D29C;border-color:#A2D29C;color:#1B3145}
  .cs-step.blocked .n{border-color:#E1483B;color:#C0392B;background:var(--s-tint-crit)}
  .cs-step.on{background:var(--s-tint-blue)} .cs-step.on .n{background:#629AD0;border-color:#629AD0;color:#fff;box-shadow:0 0 0 5px rgba(98,154,208,.2)}
  .cs-step .badge{position:absolute;top:-6px;right:-8px;min-width:18px;height:18px;border-radius:99px;background:#E1483B;color:#fff;font-size:10.5px;font-weight:800;display:flex;align-items:center;justify-content:center;padding:0 4px}
  .cs-sep{width:18px;flex:none;align-self:center;height:2px;background:var(--s-border);border-radius:2px}
  .su2{display:grid;grid-template-columns:230px minmax(0,1fr);gap:26px;align-items:start;font-family:'Manrope',system-ui,sans-serif}
  .su2-nav{position:sticky;top:76px;background:var(--s-card);border:1px solid var(--s-border);border-radius:20px;padding:10px}
  .su2-nav h5{margin:4px 8px 8px;font-size:11px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#629AD0}
  .su2-nav button{display:flex;gap:10px;align-items:center;width:100%;border:0;background:none;border-radius:12px;padding:9px 10px;font:inherit;font-size:13.5px;font-weight:600;color:var(--s-ink);cursor:pointer;text-align:left}
  .su2-nav button:hover{background:var(--s-sunk)}
  .su2-nav .tk{width:22px;height:22px;border-radius:99px;flex:none;display:flex;align-items:center;justify-content:center;font-size:11px;border:2px solid var(--s-border);color:var(--s-mut)}
  .su2-nav .tk.ok{background:#A2D29C;border-color:#A2D29C;color:#1B3145} .su2-nav .tk.bad{border-color:#E1483B;color:#C0392B} .su2-nav .tk.wait{border-color:#F4C26B;color:#B7791F}
  .su2-sec{scroll-margin-top:80px;margin:0 0 26px}
  .su2-sec>h3{margin:0 0 4px;font-size:22px;font-weight:500;letter-spacing:-.01em;color:var(--s-head)} .su2-sec>h3 strong{font-weight:800}
  .su2-sec>p.lead{margin:0 0 12px;color:var(--s-mut);font-size:14px}
  .su2-card{background:var(--s-card);border:1px solid var(--s-border);border-radius:22px;padding:18px 20px;box-shadow:0 1px 0 rgba(44,72,99,.04),0 8px 24px -12px rgba(44,72,99,.12)}
  .su2-site{display:flex;gap:16px;align-items:flex-start}
  .cs-diag{margin:8px 0 12px;padding:10px 14px;border-radius:12px;background:var(--s-tint-warn);color:var(--s-ink);font-size:13.5px;line-height:1.5} .cs-diag i{color:var(--s-warn-text);margin-right:4px} .cs-diag .fx{margin-top:4px;color:var(--s-ink)}
  .su2-site .big{width:46px;height:46px;border-radius:14px;display:flex;align-items:center;justify-content:center;font-size:20px;flex:none}
  .su2-site.ok .big{background:var(--s-tint-green);color:var(--s-green-text)} .su2-site.wait .big{background:var(--s-tint-warn);color:var(--s-warn-text)} .su2-site.bad .big{background:var(--s-sunk);color:var(--s-mut)} .su2-site.manual .big{background:var(--s-tint-blue);color:var(--s-blue-text)} .su2-site.todo .big{background:var(--s-sunk);color:var(--s-mut)}
  .su2-site h4{margin:0 0 4px;font-size:16.5px;font-weight:800;color:var(--s-head)} .su2-site p{margin:0 0 10px;color:var(--s-mut);font-size:14px}
  .su2-facts{display:flex;gap:14px;flex-wrap:wrap;font-size:12.5px;color:var(--s-mut);border-top:1px solid var(--s-border);padding-top:10px;margin-top:12px}
  .su2-facts b{color:var(--s-ink);font-weight:700}
  .su2-btn{border:0;border-radius:999px;padding:9px 16px;font:inherit;font-weight:700;font-size:13px;background:#629AD0;color:#fff;cursor:pointer;display:inline-flex;gap:8px;align-items:center}
  .su2-btn.ghost{background:var(--s-card);color:var(--s-ink);box-shadow:inset 0 0 0 1.5px var(--s-border)} .su2-btn.ghost:hover{box-shadow:inset 0 0 0 1.5px #629AD0}
  .su2-btn.sm{padding:6px 12px;font-size:12px}
  .su2-rows{list-style:none;margin:0;padding:0}
  .su2-rows li{display:grid;grid-template-columns:36px minmax(0,1fr) auto;gap:12px;align-items:center;padding:12px 4px;border-top:1px solid var(--s-border)}
  .su2-rows li:first-child{border-top:0}
  .su2-rows .ic{width:36px;height:36px;border-radius:11px;display:flex;align-items:center;justify-content:center;background:var(--s-sunk);color:var(--s-mut)}
  .su2-rows li.ok .ic{background:var(--s-tint-green);color:var(--s-green-text)} .su2-rows li.bad .ic{background:var(--s-tint-crit);color:#C0392B} .su2-rows li.wait .ic{background:var(--s-tint-warn);color:var(--s-warn-text)}
  .su2-rows b{display:block;font-size:14px;color:var(--s-head)} .su2-rows .tx{font-size:13px;color:var(--s-ink)} .su2-rows .mt{font-size:12px;color:var(--s-mut);margin-top:2px}
  .su2-rows li.bad .mt.age{color:#C0392B;font-weight:700}
  .su2-rows .acts{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}
  .su2-more{margin-top:10px;border:1px solid var(--s-border);border-radius:16px;background:var(--s-sunk);overflow:hidden}
  .su2-more summary{cursor:pointer;font-size:14px;font-weight:700;color:var(--s-head);padding:14px 18px;list-style:none;display:flex;align-items:center;gap:10px} .su2-more summary::-webkit-details-marker{display:none}
  .su2-more summary:hover{background:var(--s-tint-blue)}
  .su2-more summary::after{content:"\\f078";font-family:"Font Awesome 6 Free";font-weight:900;font-size:11px;margin-left:auto;color:var(--s-mut);transition:transform .2s} .su2-more[open] summary::after{transform:rotate(180deg)}
  .su2-more[open]>div{padding:4px 18px 18px;border-top:1px solid var(--s-border);background:var(--s-card)}
  /* V5.82.0: the older forms inside Setup, in the new design */
  .su2 .section-h{display:flex;justify-content:flex-end;align-items:center;margin:0 0 4px;border:0;padding:0}
  .su2 .section-h h2,.su2 .section-h .ln{display:none}
  .su2 .section-h .tag{font-size:12.5px;font-weight:700;color:var(--s-mut);background:var(--s-sunk);border:1px solid var(--s-border);border-radius:999px;padding:5px 12px;text-transform:none;letter-spacing:0}
  .su2 .bf-sec{background:var(--s-card);border:1px solid var(--s-border);border-radius:18px;padding:20px 22px;margin-top:14px}
  .su2 .bf-sec h4{font-size:15px;font-weight:800;letter-spacing:0;text-transform:none;color:var(--s-head);margin:0 0 14px}
  .su2 .bf-sec h4 span{font-size:13px}
  .su2 .bf-grid{grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:16px 18px}
  .su2 :is(.bf-field label,.ds-field label,.ifield label){font-size:13px;font-weight:700;letter-spacing:0;text-transform:none;color:var(--s-ink);white-space:normal;overflow:visible}
  .su2 :is(.bf-field input,.bf-field textarea,.bf-field select,.bf-kwrow input,.ds-field input,.ifield input,.ifield select){font:inherit;font-size:14.5px;line-height:1.4;padding:11px 14px;border:1.5px solid var(--s-border);border-radius:12px;background:var(--s-card);color:var(--s-ink);box-shadow:none;width:100%;box-sizing:border-box}
  .su2 :is(.bf-field input,.bf-field textarea,.bf-kwrow input,.ds-field input,.ifield input,.ifield select):focus{outline:none;border-color:#629AD0;box-shadow:0 0 0 4px rgba(98,154,208,.16)}
  .su2 :is(.bf-field input.bf-sug,.bf-kwrow input.bf-sug){border-color:#D9A93E;background:var(--s-tint-warn)}
  .su2 .bf-field textarea{line-height:1.55;min-height:96px;resize:vertical}
  .su2 .bf-actions{align-items:center;gap:12px;flex-wrap:wrap}
  .su2 .bf-actions .wmeta{font-size:13px;color:var(--s-mut)}
  .su2 :is(.ds-save,.tbtn){border-radius:999px!important;padding:9px 16px!important;font:inherit!important;font-size:13px!important;font-weight:700!important;display:inline-flex;gap:7px;align-items:center}
  .su2 .tbtn{border:1.5px solid var(--s-border)!important;background:var(--s-card)!important;color:var(--s-ink)!important}
  .su2 .tbtn:hover{border-color:#629AD0!important}
  .su2 .bf-count{font-size:12.5px}
  .su2 .wmeta{font-size:13px;line-height:1.5}
  .su2 .bf-kwrow{grid-template-columns:26px minmax(0,1fr) auto minmax(0,1fr);gap:10px;margin-bottom:10px}
  .su2 .intake{background:none;border:0;padding:0;margin-top:16px}
  .su2 .tiers{gap:10px;margin-top:2px}
  .su2 .tsel{border:1.5px solid var(--s-border)!important;border-radius:14px!important;padding:12px 10px!important;background:var(--s-card)!important;color:var(--s-ink)!important;font-weight:700;font-size:14px}
  .su2 .tsel small{display:block;font-weight:600;color:var(--s-mut);margin-top:2px}
  .su2 .tsel:hover{border-color:#629AD0!important}
  .su2 .tsel.on{background:var(--s-tint-blue)!important;border-color:#629AD0!important;color:var(--s-head)!important;box-shadow:inset 0 0 0 1px #629AD0}
  .su2 .tsel.on small{color:var(--s-blue-text)}
  .su2 #addon-row label{font-size:13.5px!important;font-weight:600!important;text-transform:none!important;letter-spacing:0!important;color:var(--s-ink)!important;line-height:1.4}
  .su2 #addon-row label input{accent-color:#629AD0;width:16px;height:16px;flex:none}
  .su2 #addon-row .wmeta{font-size:13px;color:var(--s-mut)}
  .su2-bar{position:sticky;bottom:0;z-index:20;margin:10px -4px 0;padding:12px 18px;background:color-mix(in srgb,var(--s-card) 92%,transparent);backdrop-filter:blur(12px);border:1px solid var(--s-border);border-radius:20px;display:flex;gap:14px;align-items:center;font-family:'Manrope',system-ui,sans-serif;box-shadow:0 -10px 30px -20px rgba(44,72,99,.35)}
  .su2-bar .pg{flex:1;display:flex;gap:12px;align-items:center;font-size:13.5px;font-weight:700;color:var(--s-ink)}
  .su2-bar .pg div{flex:0 1 240px;height:8px;background:var(--s-sunk);border-radius:99px;overflow:hidden} .su2-bar .pg i{display:block;height:100%;background:linear-gradient(90deg,#629AD0,#A2D29C);border-radius:99px;transition:width .5s}
  .su2-bar .pg small{color:var(--s-mut);font-weight:600}
  #su2-basics-card .intake{background:none;border:0;padding:0;margin:0}
  #su2-basics-card .ifield input{border:1px solid var(--s-border);background:var(--s-card);color:var(--s-ink)}
  .su2-contract{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:0 0 14px}
  .su2-contract div{background:var(--s-sunk);border-radius:14px;padding:10px 12px} .su2-contract b{display:block;font-size:11px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--s-mut)} .su2-contract span{font-size:14px;font-weight:700;color:var(--s-head)}
  .su2-site a.su2-link{display:inline-flex;gap:6px;align-items:center;font-size:13px;font-weight:700;color:var(--s-blue-text);text-decoration:none} .su2-site a.su2-link:hover{text-decoration:underline}
  .su2-bar .pg>span{white-space:nowrap}
  body:not(.sh-off) #su2-basics-card .tsel{border-color:var(--s-border);border-radius:14px}
  @media (max-width:640px){.su2-bar{flex-wrap:wrap;gap:10px;padding:12px 14px;margin:10px 0 0}.su2-bar .pg{flex:1 1 100%;flex-wrap:wrap;gap:8px 12px}.su2-bar .pg div{flex:1 1 120px}.su2-bar .pg small{flex:1 1 100%;font-size:12px;line-height:1.4}.su2-bar .cs-next{flex:1 1 100%;justify-content:center;padding:11px 16px;font-size:14px}.cs-head .t{min-width:0}.cs-head h1{font-size:26px}.su2-site{gap:12px}.su2-site .big{width:40px;height:40px;font-size:17px}#su2-basics-card .intake div[style*="grid-template-columns"]{grid-template-columns:minmax(0,1fr)!important}#su2-basics-card .tiers{flex-wrap:wrap}.su2-card{padding:16px}}
  @keyframes csIn{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:none}}
  @media (max-width:1000px){.su2{grid-template-columns:minmax(0,1fr)}.su2-nav{position:static;display:flex;overflow-x:auto;gap:4px}.su2-nav h5{display:none}.su2-nav button{white-space:nowrap;width:auto}.su2-contract{grid-template-columns:1fr 1fr}.su2-rows li{grid-template-columns:36px 1fr}.su2-rows .acts{grid-column:2;justify-content:flex-start}}
  `;
  document.head.appendChild(s);
}

// ── header + stepper ───────────────────────────────────────────────────────
function csRender() {
  const c = activeClient; if (!c || OFFLINE) return;
  csStyles();
  const view = document.getElementById('v-package'); if (!view) return;
  view.classList.add('v2');
  let head = document.getElementById('cs-head');
  if (!head) {
    head = document.createElement('div'); head.id = 'cs-head';
    const steps = document.createElement('div'); steps.id = 'cs-steps';
    const hero = view.querySelector('.pkg-hero');
    view.insertBefore(head, hero); view.insertBefore(steps, document.getElementById('ptabs'));
  }
  csMountSetup();
  csPaint();
  // fill in live signals, then repaint
  const cid = c.id;
  Promise.all([csLoadExtra(c), csCheckWp(c)]).then(() => { if (activeClient && activeClient.id === cid) csPaint(); }).catch(e => console.warn('client shell', e));
}
function csPaint() {
  const c = activeClient; if (!c) return;
  const head = document.getElementById('cs-head'), steps = document.getElementById('cs-steps'); if (!head || !steps) return;
  const g = (typeof groupOf === 'function' && groupOf(c)) || {};
  const s = csStepStates(c), nx = csNext(c), wp = CS.wp[c.id], plat = csIv(c).site_platform || '';
  const m = c.engagement_start_date && typeof calMonthOf === 'function' ? calMonthOf(c.engagement_start_date, Date.now()) : null;
  const len = typeof contractLengthOf === 'function' ? contractLengthOf(c) : null;
  const endDays = c.contract_end_date && !c.contract_is_evergreen ? Math.round((Date.parse(c.contract_end_date) - Date.now()) / 864e5) : null;
  const monthCls = endDays != null && endDays < 0 ? 'bad' : endDays != null && endDays <= 45 ? 'warn' : '';
  const owner = (typeof userById === 'function' && userById(c.strategist_id)) || null;
  let sitePill;
  if (wp && wp.connected) sitePill = csStale(wp) ? `<span class="cs-chip warn click" onclick="showPTab(1);csScrollTo('su2-site')"><span class="dot"></span>Connector out of date</span>` : `<span class="cs-chip ok click" onclick="showPTab(1);csScrollTo('su2-site')"><span class="dot"></span>Website connected</span>`;
  else if (plat && plat !== 'wordpress' && plat !== 'fourge') sitePill = `<span class="cs-chip blue click" onclick="showPTab(1);csScrollTo('su2-site')"><span class="dot"></span>Manual hand-off (${esc(csPlatName(plat))})</span>`;
  else if (!wp && c.wp_api_key) sitePill = `<span class="cs-chip"><i class="fa-solid fa-circle-notch fa-spin"></i> Checking the site</span>`;
  else sitePill = `<span class="cs-chip click" onclick="showPTab(1);csScrollTo('su2-site')"><span class="dot"></span>Website not connected</span>`;
  head.innerHTML = `<div class="cs-head"><div class="t"><div style="font-size:12px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#629AD0;margin-bottom:6px">${esc(g.name || '')}</div>
      <h1>${esc(c.name || c.url)}</h1>
      <div class="cs-chips"><span class="cs-chip">${esc(c.url || '')}</span><span class="cs-chip blue">${esc(typeof planLabel === 'function' ? planLabel(c.tier) : c.tier || '')}</span>
        ${m ? `<span class="cs-chip ${monthCls}" title="${endDays != null ? (endDays >= 0 ? `Ends in ${endDays} days` : `Ended ${-endDays} days ago`) : 'Evergreen'}">Month ${m}${len ? ' of ' + len : ''}</span>` : ''}
        ${sitePill}
        <span class="cs-chip"><i class="fa-regular fa-user"></i> ${esc(owner ? owner.name : 'No strategist')}</span>
        ${c.status && c.status !== 'active' ? `<span class="cs-chip bad">${esc(c.status === 'paused' ? 'Paused' : c.status)}</span>` : ''}</div></div>
    <div class="cs-act"><button class="cs-next" onclick="${nx.js}"><small>Next:</small> ${esc(nx.label)} <i class="fa-solid fa-arrow-right"></i></button>
      <button class="cs-more" onclick="csMenu(event)" aria-label="More"><i class="fa-solid fa-ellipsis"></i></button>
      ${CS.menuOpen ? csMenuHtml(c) : ''}</div></div>`;
  const cur = typeof _ptab !== 'undefined' ? _ptab : 1;
  const month = new Date().toLocaleDateString('en-US', { month: 'long' });
  steps.innerHTML = `<div class="cs-steps" role="tablist">${CS_TABS.map((t, i) => { const st = s.st[i];
    const sub = i === 0 ? (s.setupBad ? `${s.setupBad} to fix` : s.setupDone ? 'Done' : 'In progress') : i === 1 ? (s.planned ? 'Plan built' : 'Not built yet') : i === 2 ? (s.drafted ? `${s.drafted} to review · ${month}` : month) : i === 3 ? (s.pushStale ? 'Approved, not sent' : (wp && wp.connected) ? 'Up to date' : 'Hand-off') : (s.reported ? `Built for ${month}` : `${month} report`);
    return `${i ? '<span class="cs-sep"></span>' : ''}<button class="cs-step ${st.state}${cur === t.n ? ' on' : ''}" role="tab" aria-selected="${cur === t.n}" onclick="showPTab(${t.n})"><span class="n">${st.state === 'done' && cur !== t.n ? '<i class="fa-solid fa-check"></i>' : t.n}${st.count ? `<span class="badge">${st.count}</span>` : ''}</span><span class="l"><b>${t.verb}</b> ${t.rest}<small>${esc(sub)}</small></span></button>`; }).join('')}
    <button class="cs-step${cur === 'all' ? ' on' : ''}" style="flex:0 0 auto;min-width:0" title="Every section on one page" onclick="showPTab('all')"><span class="n" style="border-style:dashed"><i class="fa-solid fa-bars"></i></span></button></div>`;
  csPaintSetup(s);
}
function csMenuHtml(c) {
  return `<div class="cs-menu" onclick="event.stopPropagation()">
    <button onclick="csMenu();openIntakeWizard()"><i class="fa-solid fa-headset"></i> Client intake</button>
    <button onclick="csMenu();openGuide()"><i class="fa-solid fa-list-check"></i> Guided setup</button>
    <button onclick="csMenu();openEditModal('${esc(c.id)}')"><i class="fa-solid fa-file-signature"></i> Change contract or plan</button>
    <hr>
    <button onclick="csMenu();schedulePostsOnSite()"><i class="fa-solid fa-paper-plane"></i> Schedule posts on the site</button>
    <button onclick="csMenu();downloadCampaignDoc()"><i class="fa-solid fa-file-lines"></i> Download campaign doc</button>
    <button onclick="csMenu();downloadDeployPackage()"><i class="fa-solid fa-file-arrow-down"></i> Download deploy file</button>
    <button onclick="csMenu();downloadCitationPack()"><i class="fa-solid fa-address-card"></i> Download citation pack</button>
    ${(c.trello_card_id || (CS.extra[c.id] || {}).trello_card_id) ? `<a href="https://trello.com/c/${esc(c.trello_card_id || CS.extra[c.id].trello_card_id)}" target="_blank" rel="noopener" onclick="csMenu()"><i class="fa-brands fa-trello"></i> Open Trello card</a>` : ''}
    <hr>
    <button onclick="csMenu();deployPackage()"><i class="fa-solid fa-circle-check"></i> Mark the package deployed</button>
    <button onclick="csMenu();showPTab('all')"><i class="fa-solid fa-bars"></i> Full overview (every section)</button></div>`;
}
function csMenu(e) {
  if (e) e.stopPropagation();
  CS.menuOpen = !CS.menuOpen && !!e;
  csPaint();
  if (CS.menuOpen) setTimeout(() => document.addEventListener('click', csMenuAway, { once: true }), 0);
}
function csMenuAway() { if (CS.menuOpen) { CS.menuOpen = false; csPaint(); } }
async function csBuild() {
  showPTab(1);
  if (typeof generatePackage === 'function') { try { await generatePackage(); } catch (e) { showToast('Build failed: ' + e.message, true); } }
  CS.extra[activeClient.id] = null; csRender();
}

// ── setup screen ───────────────────────────────────────────────────────────
// Built once: the new sections, with the existing panels moved inside them.
function csMountSetup() {
  const tab = document.getElementById('ptab-1'); if (!tab || document.getElementById('su2')) return;
  const wrap = document.createElement('div'); wrap.id = 'su2';
  wrap.innerHTML = `<div class="su2"><nav class="su2-nav" id="su2-nav"></nav><div>
      <section class="su2-sec" id="su2-basics"><h3><strong>Basics</strong> and contract</h3><p class="lead">Website, market, plan and contract. Changing the plan only re-plans future work that isn't written yet.</p><div class="su2-card" id="su2-basics-card"></div></section>
      <section class="su2-sec" id="su2-site"><h3><strong>Website</strong> connection</h3><p class="lead">One status, one button. Nobody needs a WordPress login.</p><div class="su2-card" id="su2-site-card"></div></section>
      <section class="su2-sec" id="su2-conn"><h3><strong>Connections</strong></h3><p class="lead">Everything else the work needs. Requests waiting more than 14 days turn red and show on My Day.</p>
        <div class="su2-card"><ul class="su2-rows" id="su2-rows"></ul>
          <details class="su2-more" id="su2-more-gsc"><summary>Search Console and data details</summary><div id="su2-gsc-slot"></div></details>
          <details class="su2-more" id="su2-more-rep"><summary>Reviews and Business Profile listing</summary><div id="su2-rep-slot"></div></details>
          <details class="su2-more" id="su2-more-llo"><summary>Listings (Advice Local)</summary><div id="su2-llo-slot"></div></details></div></section>
      <section class="su2-sec" id="su2-facts"><h3><strong>Business</strong> facts</h3><p class="lead">These go into the schema, the citation pack and every listing. Amber fields were read off the website: check them.</p><div id="su2-facts-slot"></div></section>
      <section class="su2-sec" id="su2-aims"><h3>What we're <strong>aiming</strong> for</h3><p class="lead">The searches to win and pages to build drive every topic. Notes are seen by the whole team.</p><div id="su2-aims-slot"></div></section>
      <div class="su2-bar" id="su2-bar"></div></div></div>`;
  tab.insertBefore(wrap, tab.firstChild);
  const move = (id, slot) => { const el = typeof id === 'string' ? document.getElementById(id) : id; const to = document.getElementById(slot); if (el && to) to.appendChild(el); };
  move(tab.querySelector(':scope > .intake'), 'su2-basics-card');
  move('campaign-controls', 'su2-basics-card');
  move('access-panel', 'su2-gsc-slot'); move('datasrc', 'su2-gsc-slot');
  move('rep-client', 'su2-rep-slot');
  move('llo', 'su2-llo-slot');
  move('bizfacts', 'su2-facts-slot');
  move('content-targets', 'su2-aims-slot'); move('client-notes', 'su2-aims-slot'); move('kickoff-submit', 'su2-aims-slot');
}
function csOpenMore(which) { const d = document.getElementById('su2-more-' + which); if (d) { d.open = true; setTimeout(() => d.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80); } }
function csPaintSetup(s) {
  const c = activeClient; if (!c || !document.getElementById('su2')) return;
  const items = s.items, counted = items.filter(i => i.counted), done = counted.filter(i => i.state === 'ok').length;
  const secState = k => { const map = { basics: ['basics'], site: ['site'], conn: ['gsc', 'gbp', 'rep'], facts: ['facts'], aims: ['aims'] }[k];
    const its = items.filter(i => map.includes(i.key)); return its.every(i => i.state === 'ok') ? 'ok' : its.some(i => i.state === 'bad') ? 'bad' : 'wait'; };
  const nav = document.getElementById('su2-nav');
  if (nav) nav.innerHTML = `<h5>Setup</h5>${[['basics', 'Basics'], ['site', 'Website'], ['conn', 'Connections'], ['facts', 'Business facts'], ['aims', 'Searches to win']].map(([k, l]) => { const st = secState(k);
    return `<button onclick="csScrollTo('su2-${k}')"><span class="tk ${st}">${st === 'ok' ? '<i class="fa-solid fa-check"></i>' : st === 'bad' ? '!' : '<i class="fa-solid fa-ellipsis"></i>'}</span>${l}</button>`; }).join('')}`;
  // basics: contract facts
  const bc = document.getElementById('su2-basics-card');
  if (bc) {
    let cf = document.getElementById('su2-contract');
    if (!cf) { cf = document.createElement('div'); cf.id = 'su2-contract'; bc.insertBefore(cf, bc.firstChild); }
    const len = typeof contractLengthOf === 'function' ? contractLengthOf(c) : null;
    const m = c.engagement_start_date && typeof calMonthOf === 'function' ? calMonthOf(c.engagement_start_date, Date.now()) : null;
    cf.innerHTML = `<div class="su2-contract"><div><b>Plan</b><span>${esc(typeof planLabel === 'function' ? planLabel(c.tier) : c.tier || '')}${(c.addons || []).length ? ' + ' + esc(c.addons.join(', ')) : ''}</span></div>
      <div><b>Contract</b><span>${c.contract_is_evergreen ? 'Evergreen' : len ? len + ' months' : 'Not set'}</span></div>
      <div><b>Started</b><span>${c.engagement_start_date ? esc(csDate(c.engagement_start_date + 'T12:00:00Z')) : 'Not set'}${m ? ` · month ${m}` : ''}</span></div>
      <div><b>Ends</b><span>${c.contract_is_evergreen ? 'No end date' : c.contract_end_date ? esc(csDate(c.contract_end_date + 'T12:00:00Z')) : 'Not set'}</span></div></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin:0 0 14px"><button class="su2-btn ghost sm" onclick="openEditModal('${esc(c.id)}')"><i class="fa-solid fa-pen"></i> Change contract or plan</button><button class="su2-btn ghost sm" onclick="openIntakeWizard()"><i class="fa-solid fa-headset"></i> Client intake</button></div>`;
  }
  // website connection card
  const sc = document.getElementById('su2-site-card');
  if (sc) sc.innerHTML = csSiteCard(c);
  // connections
  const rows = document.getElementById('su2-rows');
  if (rows) rows.innerHTML = items.filter(i => ['gsc', 'gbp', 'rep', 'llo', 'ga4', 'trello'].includes(i.key)).map(i => csRow(c, i)).join('');
  // bottom bar
  const bar = document.getElementById('su2-bar');
  if (bar) {
    const reqs = items.filter(i => i.required), reqOk = reqs.every(i => i.state === 'ok' || (i.key === 'site' && i.decided));
    const waitingN = counted.filter(i => i.state !== 'ok').length;
    const built = PK && PK.audit;
    bar.innerHTML = `<div class="pg"><span>Setup ${done} of ${counted.length} done</span><div><i style="width:${Math.round(100 * done / counted.length)}%"></i></div>${!reqOk ? `<small>Needed first: ${esc(reqs.filter(i => !(i.state === 'ok' || (i.key === 'site' && i.decided))).map(i => i.label.toLowerCase()).join(', '))}</small>` : ''}</div>
      <button class="cs-next" ${reqOk || built ? '' : 'disabled style="opacity:.5;cursor:not-allowed"'} onclick="csBuild()">${built ? 'Rebuild the plan' : waitingN ? `Build the plan anyway <small style="opacity:.85">(${waitingN} waiting)</small>` : 'Build the plan'} <i class="fa-solid fa-arrow-right"></i></button>`;
  }
}
function csSiteCard(c) {
  const wp = CS.wp[c.id], iv = csIv(c), plat = iv.site_platform || '', conn = csConn(c), host = String(c.url || '').replace(/^https?:\/\//, '');
  const facts = wp && wp.connected ? `<div class="su2-facts"><span>Platform <b>${wp.platform === 'fourge' ? 'Fourge' : 'WordPress'}</b></span><span>${wp.platform === 'fourge' ? 'Fourge' : 'Connector'} <b>${esc(wp.version || '?')}</b></span>${wp.seo_plugin ? `<span>SEO plugin <b>${esc(wp.seo_plugin)}</b></span>` : ''}<span>Checked <b>${esc(csDate(wp.at))}</b></span></div>` : plat ? `<div class="su2-facts"><span>Platform <b>${esc(csPlatName(plat))}</b> (from the intake)</span></div>` : '';
  const platSel = `<select class="su2-btn ghost sm" style="appearance:auto" onchange="csSetPlatform(this.value)"><option value="">${plat ? 'Change platform…' : 'What is it built on?'}</option>${['wordpress', 'squarespace', 'wix', 'shopify', 'fourge', 'other'].map(p => `<option value="${p}">${csPlatName(p)}</option>`).join('')}</select>`;
  if (!wp && c.wp_api_key) return `<div class="su2-site todo"><span class="big"><i class="fa-solid fa-circle-notch fa-spin"></i></span><div><h4>Checking ${esc(host)}…</h4><p>Asking the site's connector if it's there and up to date.</p></div></div>`;
  if (wp && wp.connected && !csStale(wp)) return `<div class="su2-site ok"><span class="big"><i class="fa-solid fa-circle-check"></i></span><div style="flex:1"><h4>Connected</h4><p>We can publish, schedule and apply fixes on ${esc(host)}. Moving dates on the calendar updates the site too.</p><a href="#" class="su2-link" onclick="event.preventDefault();csRecheck()"><i class="fa-solid fa-rotate"></i> Test the connection again</a>${facts}</div></div>`;
  if (wp && wp.connected) return `<div class="su2-site wait"><span class="big"><i class="fa-solid fa-arrows-rotate"></i></span><div style="flex:1"><h4>Connector is out of date (${esc(wp.version || '?')})</h4><p>Publishing still works. On our servers it updates itself through Fortified 44i (latest is ${CS_LATEST_CONNECTOR}). If it's still old tomorrow, tell Scott.</p><button class="su2-btn ghost sm" onclick="csRecheck()"><i class="fa-solid fa-rotate"></i> Check again</button>${facts}</div></div>`;
  if (plat === 'fourge') return csFourgeCard(c, wp, host, platSel);
  if (plat && plat !== 'wordpress') return `<div class="su2-site manual"><span class="big"><i class="fa-solid fa-hand"></i></span><div style="flex:1"><h4>Built on ${esc(csPlatName(plat))}: manual hand-off</h4><p>You get copy-ready text and a reminder for each piece instead of one-click publishing. Dates on the calendar still move the reminders.</p>${platSel}${facts}</div></div>`;
  const r = conn.site && conn.site.requested_at ? conn.site : null;
  const age = r ? csDays(r.requested_at) : null;
  return `<div class="su2-site bad"><span class="big"><i class="fa-solid fa-plug"></i></span><div style="flex:1"><h4>Not connected yet</h4>${csDiag(wp)}
    <p>${plat === 'wordpress' || c.wp ? 'On our servers, the connector installs itself through Fortified 44i (SiteVitals) and then shows as connected here. If the client hosts the site themselves, send their web person the request.' : 'Tell us what the site is built on. WordPress sites get one-click publishing; others get a hand-off checklist.'}</p>
    ${r && r.skipped ? `<p style="color:var(--s-warn-text);font-weight:700">Skipped for now by ${esc(r.by || 'us')} on ${esc(csDate(r.requested_at))}: their site is still being built. Content goes out as a hand-off until it's connected.</p>` : ''}    ${r && !r.skipped ? `<p style="color:${age > 14 ? '#C0392B' : 'var(--s-warn-text)'};font-weight:700">Request sent ${esc(csDate(r.requested_at))} by ${esc(r.by || 'us')} · waiting ${age} day${age === 1 ? '' : 's'}</p>` : ''}
    <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="su2-btn" onclick="csCopy('site')"><i class="fa-regular fa-copy"></i> Copy request for their web person</button>
      ${r ? `<button class="su2-btn ghost" onclick="csSetConn('site',null)">${r.skipped ? 'Undo skip' : 'Clear'}</button>` : `<button class="su2-btn ghost" onclick="csMark('site')">I've sent it</button><button class="su2-btn ghost" onclick="csSkipSite()" title="Their site isn't ready (being built or moved). Setup moves on; content goes out as a hand-off until the connector is in."><i class="fa-solid fa-forward"></i> Skip for now</button>`}
      <button class="su2-btn ghost" onclick="csRecheck()"${CS.checking === c.id ? ' disabled' : ''}>${CS.checking === c.id ? '<i class="fa-solid fa-circle-notch fa-spin"></i> Checking the site…' : '<i class="fa-solid fa-rotate"></i> Check again'}</button>${platSel}</div>${facts}</div></div>`;
}
function csRow(c, i) {
  const conn = csConn(c), r = conn[i.key] && conn[i.key].requested_at;
  const acts = [];
  if (i.key === 'gsc') { if (i.state !== 'ok') { acts.push(`<button class="su2-btn sm" onclick="csOpenMore('gsc')">Set up</button>`); acts.push(`<button class="su2-btn ghost sm" onclick="csCopy('gsc')"><i class="fa-regular fa-copy"></i> Copy request</button>`); } else acts.push(`<button class="su2-btn ghost sm" onclick="csOpenMore('gsc')">Details</button>`); }
  if (i.key === 'gbp') { acts.push(`<button class="su2-btn ${i.state === 'ok' ? 'ghost ' : ''}sm" onclick="csOpenMore('rep')">${i.state === 'ok' ? 'Details' : 'Find the listing'}</button>`); if (i.state !== 'ok') acts.push(`<button class="su2-btn ghost sm" onclick="csCopy('gbp')"><i class="fa-regular fa-copy"></i> Copy manager invite</button>`); }
  if (i.key === 'rep') acts.push(`<button class="su2-btn ${i.state === 'ok' ? 'ghost ' : ''}sm" onclick="csOpenMore('rep')">${i.state === 'ok' ? 'Details' : 'Link it'}</button>`);
  if (i.key === 'llo') acts.push(`<button class="su2-btn ghost sm" onclick="csOpenMore('llo')">${i.state === 'ok' ? 'Sync now' : 'Open'}</button>`);
  if (i.key === 'ga4' && i.state !== 'ok') { acts.push(`<button class="su2-btn ghost sm" onclick="csCopy('ga4')"><i class="fa-regular fa-copy"></i> Copy request</button>`); acts.push(`<button class="su2-btn ghost sm" onclick="csGa4Received()">Mark received</button>`); }
  const tc = c.trello_card_id || (CS.extra[c.id] || {}).trello_card_id;
  if (i.key === 'trello' && tc) acts.push(`<a class="su2-btn ghost sm" href="https://trello.com/c/${esc(tc)}" target="_blank" rel="noopener">Open card</a>`);
  if (['gsc', 'gbp', 'ga4'].includes(i.key) && i.state !== 'ok') acts.push(r ? `<button class="su2-btn ghost sm" onclick="csSetConn('${i.key}',null)" title="Clear the request date">Clear</button>` : `<button class="su2-btn ghost sm" onclick="csMark('${i.key}')">Mark requested</button>`);
  const ownerTxt = { us: 'Us', client: 'Client', 'their web person': 'Their web person', 'Fortified 44i': 'Automatic' }[i.owner] || i.owner || '';
  return `<li class="${i.state}"><span class="ic"><i class="${i.icon.startsWith('fa-brands') ? i.icon : 'fa-solid ' + i.icon}"></i></span><div style="min-width:0"><b>${esc(i.label)}</b><div class="tx">${esc(i.text)}</div>
    <div class="mt ${i.meta ? 'age' : ''}">${i.meta ? esc(i.meta) : ownerTxt ? 'Owner: ' + esc(ownerTxt) : ''}</div></div><div class="acts">${acts.join('')}</div></li>`;
}
async function csRecheck() {
  const c = activeClient; if (!c) return; CS.wp[c.id] = undefined; CS.extra[c.id] = null; CS.checking = c.id; csPaint();
  await Promise.all([csCheckWp(c, true), csLoadExtra(c, true)]); CS.checking = null; csPaint();
  const w = CS.wp[c.id] || {};
  if (w.connected) showToast(`Connected: ${host0(c)} answered.`, false, true);
  else showToast(`Not connected: ${w.reason || 'the site did not answer'}`, true);
}
// what the last check found and what to do about it (shown on the site card)
function csDiag(wp) {
  if (!wp || wp.connected || !wp.reason || wp.reason === 'no key') return '';
  return `<div class="cs-diag"><div><i class="fa-solid fa-stethoscope"></i> <b>Last check${wp.at ? ' ' + esc(csDate(wp.at)) : ''}:</b> ${esc(wp.reason)}</div>${wp.fix ? `<div class="fx"><b>What to do:</b> ${esc(wp.fix)}</div>` : ''}</div>`;
}
// The client's own web team is still building the site: move on without it.
function csSkipSite() { csSetConn('site', { requested_at: new Date().toISOString(), by: me.name, skipped: true }); showToast('Skipped for now. Content goes out as a hand-off until the site is connected; press Check again any time.', false, true); }
function csMark(key) { csSetConn(key, { requested_at: new Date().toISOString(), by: me.name }); }
// Fourge sites connect with the SEO package key generated in the site's own
// Fourge admin (never shown again there; we only ever show its last 4).
function csFourgeCard(c, wp, host, platSel) {
  const failed = wp && !wp.connected && c.wp_api_key ? csDiag(wp) || `<p style="color:#C0392B;font-weight:700">${esc(wp.reason || 'The site did not accept the key.')}</p>` : csDiag(wp);
  const have = c.wp_api_key ? `<p class="cs-fk-have"><i class="fa-solid fa-key"></i> Key on file ····${esc(String(c.wp_api_key).slice(-4))}</p>` : '';
  return `<div class="su2-site ${failed ? 'wait' : 'bad'}"><span class="big"><i class="fa-solid fa-plug"></i></span><div style="flex:1"><h4>${c.wp_api_key ? 'Fourge site: key not working' : 'Fourge site: add its key'}</h4>
    <p>Fourge sites take everything from here (posts, schedules, SEO fixes) once the site's SEO package key is saved. In the site's Fourge admin, go to <b>SEO Platform: Import package</b>, then <b>Automated delivery</b>, and press <b>Generate / rotate key</b> (super admins only). Paste it below. It's shown once there, so paste it straight in.</p>
    ${failed}${have}
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><input id="cs-fk" type="password" autocomplete="off" placeholder="Paste the SEO package key" style="flex:1;min-width:220px;padding:9px 12px;border:1px solid var(--s-border);border-radius:999px;background:var(--s-card);color:var(--s-ink)" onkeydown="if(event.key==='Enter')csSaveSiteKey()">
      <button class="su2-btn" onclick="csSaveSiteKey()"><i class="fa-solid fa-key"></i> ${c.wp_api_key ? 'Replace key' : 'Save key'}</button></div>
    <div style="margin-top:10px">${platSel}</div></div></div>`;
}
async function csSaveSiteKey() {
  const c = activeClient; if (!c) return;
  const el = document.getElementById('cs-fk'), key = (el && el.value || '').trim();
  if (!key) { showToast('Paste the key first', true); return; }
  if (!/^[A-Za-z0-9_-]{24,200}$/.test(key)) { showToast('That doesn\'t look like a Fourge key (letters and numbers, 48 long).', true); return; }
  const { error } = await sb.from('clients').update({ wp_api_key: key }).eq('id', c.id);
  if (el) el.value = '';
  if (error) { showToast('Could not save: ' + error.message, true); return; }
  c.wp_api_key = key; const gc = (typeof groupClients !== 'undefined' ? groupClients : []).find(x => x.id === c.id); if (gc) gc.wp_api_key = key;
  showToast('Key saved. Checking the site…', false, true);
  await csRecheck();
  const w = CS.wp[c.id]; showToast(w && w.connected ? `Connected to ${host0(c)}. Publishing works from here now.` : `Saved, but the site didn't accept it: ${(w && w.reason) || 'unknown problem'}`, !(w && w.connected), !!(w && w.connected));
}
const host0 = c => String((c && c.url) || '').replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
async function csSetPlatform(p) {
  if (!p) return;
  const c = activeClient; if (!c) return;
  c._intake = { ...(c._intake || {}), site_platform: p };
  const { error } = await sb.from('clients').update({ intake: c._intake }).eq('id', c.id);
  if (error) { showToast('Could not save: ' + error.message, true); return; }
  showToast(`Platform set to ${csPlatName(p)}`, false, true);
  csPaint();
}
async function csGa4Received() {
  const c = activeClient; if (!c) return;
  const { error } = await sb.from('clients').update({ ga4_connected: true }).eq('id', c.id);
  if (error) { showToast('Could not save: ' + error.message, true); return; }
  c.ga4 = true; if (CS.extra[c.id]) CS.extra[c.id].ga4_connected = true;
  csSetConn('ga4', null);
}
// copy-ready requests (the client or their web person can act on these alone)
function csCopy(key) {
  const c = activeClient || {}, host = String(c.url || '').replace(/^https?:\/\//, ''), acct = 'yourdigitalgroup@gmail.com';
  const T = {
    site: `Hi! We're starting SEO work on ${host}. To publish content and apply SEO fixes without needing a WordPress login, we use a small plugin, the SEO Platform Connector.\n\nCould you install it? Download: https://raw.githubusercontent.com/YourDigitalGroup/seo-platform/main/wp-plugin/dist/seo-platform-connector-${CS_LATEST_CONNECTOR}.zip\nIn WordPress: Plugins > Add New > Upload Plugin > choose the file > Install > Activate. That's it: it connects itself to our platform.\n\nIt only adds SEO data and the posts we schedule; it never changes the design. Thanks!`,
    gsc: `Hi! To track how ${host} shows up on Google, could you add us to Google Search Console?\n\n1. Go to https://search.google.com/search-console and open the ${host} property.\n2. Settings > Users and permissions > Add user.\n3. Enter ${acct} and choose "Owner".\n\nThat's all. Thanks!`,
    gbp: `Hi! Could you add us as a manager on your Google Business Profile? It lets us post updates and keep your listing accurate.\n\n1. Open your Business Profile (search your business name on Google while signed in).\n2. Menu (three dots) > Business Profile settings > Managers > Add.\n3. Enter ${acct} and choose "Manager".\n\nThanks!`,
    ga4: `Hi! Could you give us access to Google Analytics for ${host}?\n\n1. Go to https://analytics.google.com and open the property.\n2. Admin > Property access management > + > Add users.\n3. Enter ${acct} with the "Viewer" role.\n\nThanks!`,
  };
  try { navigator.clipboard.writeText(T[key]); showToast('Copied. Paste it into an email to the client.', false, true); }
  catch (_) { showToast('Could not copy', true); }
  if (key !== 'site' && !csConn(c)[key]) csMark(key);
}

// keep the stepper in step with the tab
if (typeof showPTab === 'function') {
  const _csShowPTab = showPTab;
  showPTab = function (n) { _csShowPTab(n); if (typeof activeClient !== 'undefined' && activeClient && document.getElementById('cs-steps')) csPaint(); };
}
