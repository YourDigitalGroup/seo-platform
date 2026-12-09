// ════════════════════════════════════════════════════════════
//  ACCOUNT SETUP FLOW (console V5.54.0)
//  1. Client-call intake wizard for account managers (Peggy, Carol, Shania):
//     one question group per screen, with what to ask the client, why it
//     matters, and what's required before moving on. Saves as you type into
//     clients.intake (the same facts the Setup tab shows).
//  2. Handoff: picks the strategist, records who handed off, and emails the
//     strategist a link straight into the guided setup (notify-handoff).
//  3. Guided setup for the strategist: each step checks the real state of
//     the account (facts, connections, audit, approvals, dates, site push).
//  4. Schedule posts: one click sends the approved content (each piece dated
//     on the campaign calendar) and the SEO fixes to the client's WordPress
//     through the SEO Platform Connector (publish-wp package mode). Nobody
//     logs in to the site.
//  Loaded after the main console script and uses its globals (sb, me, PK,
//  activeClient, showToast, esc, buildDeployPackage, contentSchedule…).
// ════════════════════════════════════════════════════════════
const SF_VERSION = '5.55.0';
const SF = { mode: null, step: 0, saveTimer: null, wp: null, wpChecking: false, lastPush: null, busy: false };

const SF_GOALS = [
  ['calls', 'More phone calls', 'fa-phone'],
  ['leads', 'More form leads or quote requests', 'fa-envelope-open-text'],
  ['bookings', 'More booked appointments', 'fa-calendar-check'],
  ['visits', 'More store or office visits', 'fa-store'],
  ['awareness', 'Be the go-to name locally', 'fa-bullhorn'],
  ['hiring', 'Hire people', 'fa-user-plus'],
  ['other', 'Something else', 'fa-ellipsis'],
];
const SF_VOICES = [
  ['friendly', 'Friendly and local', 'Neighborly, warm, first names. "We\'ve served Sioux Falls families since 2009."'],
  ['expert', 'Expert and technical', 'Confident, precise, explains the why. Good for trades, legal, medical, finance.'],
  ['premium', 'Premium and polished', 'Refined, fewer exclamation points, quality over price.'],
  ['plain', 'Plain and no-nonsense', 'Short sentences, straight answers, no fluff.'],
];
const SF_PLATFORMS = [['wordpress', 'WordPress'], ['squarespace', 'Squarespace'], ['wix', 'Wix'], ['shopify', 'Shopify'], ['fourge', 'Fourge CMS'], ['other', 'Other / not sure']];
const SF_ACCESS = [['have', 'We already have access'], ['requested', 'Asked the client today'], ['none', 'They don\'t have one']];

// ── the account-manager wizard: sections (left rail) made of small screens ──
// One or two questions per screen, one line to say to the client, then Next.
const SF_AM_STEPS = [
  { id: 'start', title: 'Before you start', icon: 'fa-flag-checkered', screens: [
    { q: 'Is this the right client and contract?', why: 'Check this before the call. Everything after this saves as you type, so you can stop and come back any time.',
      ask: '"Thanks for making time. This takes about 20 minutes. I\'ll ask about the business, your goals, and what you want to show up for on Google."',
      req: [], body: () => sfScrClient() },
    { q: 'Who are you talking to?', ask: '"Who\'s the best person for us to work with day to day?"', req: ['contact_name'],
      body: () => sfGrid(sfIn('contact_name', 'Their name', { req: true, ph: 'e.g. Dana Miller' }) + sfIn('contact_role', 'Their role', { ph: 'Owner, office manager, marketing lead' })) },
    { q: 'How do we reach them?', ask: '"What\'s the best email and phone number for you directly?"', req: [],
      body: () => sfGrid(sfIn('contact_email', 'Email', { ph: 'dana@business.com', type: 'email' }) + sfIn('contact_phone', 'Direct phone', { ph: '(605) 555-0134' })) },
  ] },
  { id: 'basics', title: 'Business basics', icon: 'fa-address-card', screens: [
    { q: 'What phone number should customers call?', why: 'The phone, address and hours have to match Google and every directory exactly. Mismatches cost rankings.',
      ask: '"What number should customers call? Is that the same one that\'s on Google?"', req: ['phone'],
      body: () => sfGrid(sfIn('phone', 'Public phone number', { req: true, ph: '(605) 555-0134', hint: 'Exactly as it appears on Google.' }) + sfIn('email', 'Public email (optional)', { ph: 'office@business.com' })) },
    { q: 'What\'s the address customers see?', ask: '"What\'s the exact address? Is there a suite number?"', req: ['street', 'city', 'state', 'zip'], body: () => sfScrAddress() },
    { q: 'What are their hours?', ask: '"What are your hours? Any days you\'re closed or open late?"', req: ['hours'],
      body: () => sfGrid(sfIn('hours', 'Hours', { req: true, wide: true, ph: 'Mon-Fri 8am-5pm, Sat 9am-noon, closed Sunday', hint: 'Include the days they\'re closed.' })) },
  ] },
  { id: 'business', title: 'What they do', icon: 'fa-briefcase', screens: [
    { q: 'How would they describe the business?', why: 'The audit, the plan and every article are built from this. Specific beats general.',
      ask: '"In a couple of sentences, how would you describe the business to a new customer?"', req: ['description'], body: () => sfScrDescription() },
    { q: 'What\'s their Google category?', ask: '"What category is your Google Business Profile listed under?"', req: ['category_primary'],
      body: () => sfGrid(sfCategoryField() + sfIn('year_established', 'Year established (optional)', { ph: '2016' })) },
    { q: 'What services do they offer?', ask: '"What services do you offer? Which ones do you want more of?"', req: ['services'],
      body: () => sfGrid(sfIn('services', 'Services', { req: true, area: true, rows: 5, wide: true, ph: 'One per line. Most important first.', hint: 'Put the ones they want more of at the top.' })) },
    { q: 'Where do they work?', ask: '"Which towns or areas do you serve? Anywhere you don\'t want work from?"', req: ['service_areas'],
      body: () => sfGrid(sfIn('service_areas', 'Areas they serve', { req: true, area: true, rows: 4, wide: true, ph: 'Cities, counties or ZIPs, one per line', hint: 'If there are areas they don\'t want, write "not: …" on its own line.' })) },
  ] },
  { id: 'goals', title: 'Goals', icon: 'fa-bullseye', screens: [
    { q: 'What do they want most?', why: 'The strategist plans the whole campaign around this.',
      ask: '"If we could only fix one thing, what would you want more of?"', req: ['goal_primary'], auto: 'goal_primary',
      body: () => sfCards('goal_primary', SF_GOALS, true) },
    { q: 'What does success look like in 90 days?', ask: '"If this goes really well, what\'s different for your business three months from now?"', req: ['success_90d'],
      body: () => sfGrid(sfIn('success_90d', 'In their words', { req: true, area: true, wide: true, ph: 'e.g. "10 more furnace calls a week before winter"', hint: 'Write it the way they say it. Numbers are great if they have them.' })) },
    { q: 'Who is their best customer?', ask: '"Who\'s your best customer? Who do you want more of?"', req: [],
      body: () => sfGrid(sfIn('ideal_customer', 'Best customer', { area: true, wide: true, ph: 'e.g. homeowners 35-65 with older homes, property managers' }) + sfIn('priority_services', 'Services to push hardest', { area: true, wide: true, ph: 'Most profitable or most wanted' })) },
    { q: 'Any busy or slow seasons?', ask: '"Are there times of year you\'re slammed, or slow and want more work?"', req: [],
      body: () => sfGrid(sfIn('seasonality', 'Seasons', { area: true, wide: true, ph: 'e.g. slow Jan-Feb, slammed in May' }) + sfIn('goal_detail', 'Anything else about their goals', { area: true, wide: true, ph: 'A new location, a service launch, a target number…' })) },
  ] },
  { id: 'keywords', title: 'Searches to win', icon: 'fa-magnifying-glass', screens: [
    { q: 'What would a customer type into Google?', why: 'Every blog, page and Google post is written to win these first. Service plus town works best.',
      ask: '"If you were a customer looking for you, what would you type into Google? Which towns?"', req: ['kw_min3'], body: () => sfScrKeywords() },
    { q: 'Any specific pages they want?', ask: '"Is there a service or town you want its own page for?"', req: [],
      body: () => sfGrid(sfIn('landing_targets', 'Pages (optional)', { area: true, wide: true, rows: 4, ph: 'One per line, e.g. Furnace Repair Sioux Falls, SD', hint: 'Only if the client asks. The strategist plans the rest.' })) },
  ] },
  { id: 'competitors', title: 'Competitors and credibility', icon: 'fa-trophy', screens: [
    { q: 'Who are their competitors?', why: 'The audit benchmarks against the competitors they name first.',
      ask: '"Who do you lose jobs to? Who shows up above you on Google?"', req: ['competitors'],
      body: () => sfGrid(sfIn('competitors', 'Competitors', { req: true, area: true, rows: 4, wide: true, ph: 'One per line: a business name or website', hint: 'Even one helps.' })) },
    { q: 'Who is the face of the business?', ask: '"Who\'s the owner or the person customers know?"', req: [],
      body: () => sfGrid(sfIn('owner', 'Owner or public face', { ph: 'Name, title' }) + sfIn('license', 'License number (if any)', {})) },
    { q: 'What makes them credible?', ask: '"Any licenses, certifications, awards or associations we should mention?"', req: [],
      body: () => sfGrid(sfIn('credentials', 'Credentials and awards', { area: true, wide: true, ph: 'Licenses, certifications, awards, years in business' }) + sfIn('associations', 'Associations and memberships', { area: true, wide: true, ph: 'Chamber, trade groups, BBB' })) },
  ] },
  { id: 'voice', title: 'Voice and approvals', icon: 'fa-comments', screens: [
    { q: 'How should the content sound?', why: 'So the content sounds like them and nobody is surprised by what goes live.',
      ask: '"How do you want to come across: friendly, expert, premium, or plain-spoken?"', req: ['voice'], auto: 'voice',
      body: () => sfCards('voice', SF_VOICES, false) },
    { q: 'Anything to always say, or never say?', ask: '"Anything we should always mention? Anything we should never say or promise?"', req: [],
      body: () => sfGrid(sfIn('must_mention', 'Always mention', { area: true, wide: true, ph: 'e.g. family-owned, 24/7 emergency service, free estimates' }) + sfIn('avoid', 'Never say or promise', { area: true, wide: true, ph: 'e.g. no prices, don\'t name competitors, never say "cheapest"' })) },
    { q: 'Who approves content?', ask: '"Who should see the content before it goes live?"', req: ['approver_name'],
      body: () => sfGrid(sfIn('approver_name', 'Name', { req: true }) + sfIn('approver_email', 'Email', { type: 'email', ph: 'name@business.com' })) },
    { q: 'How do they want to approve?', ask: '"Do you want to see each piece, or just the first month, or trust us to run with it?"', req: ['approval_pref'], auto: 'approval_pref',
      body: () => sfCards('approval_pref', SF_APPROVALS, false) },
  ] },
  { id: 'access', title: 'Access', icon: 'fa-key', screens: [
    { q: 'What is the website built on?', why: 'Without access the strategist can\'t publish, verify or report.',
      ask: '"What is your website built on? Who takes care of it?"', req: ['site_platform'], body: () => sfScrPlatform() },
    { q: 'Can we manage their Google Business Profile?', ask: '"Who manages your Google Business Profile? Can you add us as a manager today?"', req: ['access_gbp'], body: () => sfScrGbp() },
    { q: 'Search Console and Analytics?', ask: '"Do you have Google Search Console or Google Analytics set up?"', req: [],
      body: () => `<div style="display:flex;flex-direction:column;gap:14px"><div class="sf-f w"><label>Google Search Console</label>${sfCards('access_gsc', SF_ACCESS, false)}</div>
        <div class="sf-f w"><label>Google Analytics (GA4)</label>${sfCards('access_ga4', SF_ACCESS, false)}</div></div>
        <div style="margin-top:14px">${sfGrid(sfIn('access_notes', 'Access notes (optional)', { area: true, wide: true, ph: 'Anything you couldn\'t get, who to follow up with' }))}</div>` },
  ] },
  { id: 'handoff', title: 'Review and hand off', icon: 'fa-handshake', screens: [
    { q: 'Anything missing?', why: 'A quick check before the strategist takes over. Click any section to fill a gap.',
      ask: '"Here\'s what happens next: your strategist reviews this, builds the plan, and you\'ll see the first content for approval."', req: [], body: () => sfScrReview() },
    { q: 'Hand it to the strategist', ask: '', req: [], body: () => sfScrHandoff() },
  ] },
];
const SF_APPROVALS = [
  ['trust', 'Our strategist approves', 'Content goes live on schedule. The client sees it in the monthly report.'],
  ['first_month', 'Client reviews month 1, then we take it', 'Most common. Builds trust, then gets out of the way.'],
  ['every_piece', 'Client reviews every piece', 'Slower. Posts wait until the client signs off.'],
];

// ── the strategist's guided setup ──────────────────────────────────────────
const SF_ST_STEPS = [
  { id: 'read', title: 'Read the handoff', icon: 'fa-envelope-open' },
  { id: 'facts', title: 'Check the business facts', icon: 'fa-address-card' },
  { id: 'connect', title: 'Connect the site and Google', icon: 'fa-plug' },
  { id: 'build', title: 'Build the plan', icon: 'fa-wand-magic-sparkles' },
  { id: 'plan', title: 'Review the plan', icon: 'fa-route' },
  { id: 'content', title: 'Approve month-1 content', icon: 'fa-file-pen' },
  { id: 'calendar', title: 'Check the dates', icon: 'fa-calendar-days' },
  { id: 'publish', title: 'Schedule posts on the site', icon: 'fa-paper-plane' },
  { id: 'done', title: 'Finish', icon: 'fa-flag-checkered' },
];

// ── state helpers ──────────────────────────────────────────────────────────
const sfIv = () => (activeClient && activeClient._intake) || {};
const sfSug = () => ((PK && PK.raw) || {}).intake_suggested || {};
const sfSetup = () => { const c = activeClient; if (!c) return {}; if (!c.setup || typeof c.setup !== 'object') c.setup = {}; return c.setup; };
const sfVal = k => { const iv = sfIv(); return String(iv[k] != null && iv[k] !== '' ? iv[k] : '').trim(); };
const sfKwCount = () => { const iv = sfIv(); let n = 0; for (let i = 1; i <= 40; i++) if (String(iv['kw' + i] || '').trim()) n++; return n; };
const sfUserName = id => { const u = (typeof userById === 'function') && userById(id); return u ? u.name : ''; };
const sfFmt = iso => { try { return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Chicago' }); } catch (_) { return ''; } };
const sfFmtLong = iso => { try { return new Date(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'America/Chicago' }); } catch (_) { return ''; } };
const sfIsAM = () => me && (me.role === 'am' || me.role === 'admin');
const sfIsStrat = () => me && (me.role === 'strategist' || me.role === 'admin');

function sfReqMissing(step) {
  const iv = sfIv(), miss = [];
  const req = step.screens ? step.screens.reduce((a, x) => a.concat(x.req || []), []) : (step.req || []);
  req.forEach(k => {
    if (k === 'kw_min3') { if (sfKwCount() < 3) miss.push('at least 3 searches'); return; }
    if (k === 'street' && iv.no_storefront === 'yes') return;
    if (!String(iv[k] || '').trim()) miss.push(SF_LABELS[k] || k);
  });
  return miss;
}
const SF_LABELS = {
  contact_name: 'client contact name', phone: 'phone', street: 'street address', city: 'city', state: 'state', zip: 'ZIP', hours: 'hours',
  description: 'business description', category_primary: 'primary Google category', services: 'services', service_areas: 'service areas',
  goal_primary: 'main goal', success_90d: 'what success looks like', competitors: 'at least one competitor',
  voice: 'voice', approver_name: 'who approves content', approval_pref: 'how they want to approve', site_platform: 'website platform', access_gbp: 'Business Profile access',
};

// Save: merge into clients.intake (the Setup tab's Business Facts read the
// same keys; their form is re-rendered from it when the wizard closes).
function sfSet(k, v, quiet) {
  const c = activeClient; if (!c) return;
  c._intake = { ...(c._intake || {}), [k]: v };
  sfQueueSave();
  if (!quiet) sfRefreshChrome();
}
function sfQueueSave() {
  clearTimeout(SF.saveTimer);
  const st = document.getElementById('sf-save'); if (st) st.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Saving';
  SF.saveTimer = setTimeout(sfSaveNow, 600);
}
async function sfSaveNow() {
  clearTimeout(SF.saveTimer); SF.saveTimer = null;
  const c = activeClient; if (!c || OFFLINE) return;
  const { error } = await sb.from('clients').update({ intake: c._intake || {} }).eq('id', c.id);
  const st = document.getElementById('sf-save');
  if (st) st.innerHTML = error ? '<i class="fa-solid fa-triangle-exclamation"></i> Not saved' : '<i class="fa-solid fa-check"></i> Saved';
  if (error) showToast('Could not save: ' + error.message, true);
}
async function sfSaveSetup(patch) {
  const c = activeClient; if (!c || OFFLINE) return false;
  const cur = sfSetup();
  const next = { ...cur };
  Object.keys(patch).forEach(k => { next[k] = (patch[k] && typeof patch[k] === 'object' && !Array.isArray(patch[k])) ? { ...(cur[k] || {}), ...patch[k] } : patch[k]; });
  c.setup = next;
  const gc = (typeof groupClients !== 'undefined') && groupClients.find(x => x.id === c.id); if (gc && gc !== c) gc.setup = next;
  const { error } = await sb.from('clients').update({ setup: next }).eq('id', c.id);
  if (error) { showToast('Could not save setup progress: ' + error.message, true); return false; }
  return true;
}
async function sfInvoke(fn, payload) {
  const { data, error } = await sb.functions.invoke(fn, { body: payload });
  if (error) {
    let msg = error.message || 'request failed';
    try { if (error.context) { const b = await error.context.json(); msg = b.detail || b.error || msg; } } catch (_) {}
    if (/Failed to send|404/i.test(msg)) msg = fn + ' function not deployed';
    throw new Error(msg);
  }
  if (data && data.error) throw new Error(data.detail || data.error);
  return data;
}
async function sfEnsureIntake() {
  const c = activeClient; if (!c || OFFLINE) return;
  if (c._intake === undefined || c.setup === undefined) {
    const { data } = await sb.from('clients').select('intake, setup').eq('id', c.id).maybeSingle();
    if (c._intake === undefined) c._intake = (data && data.intake) || {};
    c.setup = (data && data.setup) || {};
  }
}

// ── overlay shell ──────────────────────────────────────────────────────────
function sfStyles() {
  if (document.getElementById('sf-css')) return;
  const s = document.createElement('style'); s.id = 'sf-css';
  s.textContent = `
  .sf-ov{position:fixed;inset:0;background:rgba(15,27,40,.55);z-index:900;display:flex;align-items:stretch;justify-content:center;padding:24px}
  .sf-box{background:var(--s-card);color:var(--s-ink);width:100%;max-width:1080px;border-radius:20px;box-shadow:var(--shadow-xl);display:grid;grid-template-columns:270px 1fr;overflow:hidden;max-height:calc(100vh - 48px)}
  .sf-rail{background:#2C4863;color:#fff;padding:22px 16px;overflow:auto}
  .sf-rail h3{font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#A9CFEC;margin:0 0 4px;font-weight:700}
  .sf-rail .sf-cl{font-size:17px;font-weight:800;line-height:1.25;margin-bottom:18px;word-break:break-word}
  .sf-st{display:flex;gap:10px;align-items:center;padding:9px 10px;border-radius:12px;cursor:pointer;font-size:13.5px;color:#DCE7F2;border:0;background:none;width:100%;text-align:left}
  .sf-st:hover{background:rgba(255,255,255,.08)} .sf-st.on{background:#fff;color:#2C4863;font-weight:700}
  .sf-st .sf-n{width:24px;height:24px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:800;background:rgba(255,255,255,.14);flex:none}
  .sf-st.on .sf-n{background:#629AD0;color:#fff} .sf-st.ok .sf-n{background:#A2D29C;color:#1B3145}
  .sf-st.warn .sf-n{background:#F4C26B;color:#1B3145}
  .sf-main{display:flex;flex-direction:column;min-height:0}
  .sf-top{display:flex;align-items:center;gap:12px;padding:18px 24px;border-bottom:1px solid var(--s-border)}
  .sf-top .sf-prog{flex:1;height:6px;background:var(--s-sunk);border-radius:99px;overflow:hidden}
  .sf-top .sf-prog i{display:block;height:100%;background:#629AD0;border-radius:99px;transition:width .3s}
  .sf-save{font-size:12px;color:var(--s-mut);white-space:nowrap}
  .sf-x{border:0;background:var(--s-sunk);color:var(--s-ink);width:34px;height:34px;border-radius:50%;font-size:15px}
  .sf-body{padding:22px 28px 10px;overflow:auto;flex:1}
  .sf-box{font-family:'Manrope',system-ui,sans-serif}
  .sf-body h2{font-family:inherit;font-size:24px;font-weight:800;margin:0 0 6px;color:var(--s-ink);text-transform:none;letter-spacing:-.01em;border:0;padding:0}
  .sf-why{color:var(--s-mut);font-size:14.5px;margin:0 0 16px;max-width:720px}
  .sf-ask{background:var(--s-tint-blue);border-radius:14px;padding:12px 16px;margin:0 0 20px}
  .sf-ask b{display:block;font-size:11px;letter-spacing:.07em;text-transform:uppercase;color:var(--s-blue-text);margin-bottom:4px}
  .sf-ask div{font-size:14px;margin:3px 0;color:var(--s-ink)}
  .sf-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px 18px}
  .sf-f{display:flex;flex-direction:column;gap:5px} .sf-f.w{grid-column:1/-1}
  .sf-f label{font-size:13px;font-weight:700;color:var(--s-ink)} .sf-f label .rq{color:#E1483B;margin-left:3px}
  .sf-f label small{font-weight:500;color:var(--s-mut);margin-left:6px}
  .sf-f input,.sf-f textarea,.sf-f select{font:inherit;font-size:14px;padding:10px 12px;border:1.5px solid var(--s-border);border-radius:12px;background:var(--s-card);color:var(--s-ink);width:100%;box-sizing:border-box}
  .sf-f input:focus,.sf-f textarea:focus,.sf-f select:focus{outline:none;border-color:#629AD0;box-shadow:var(--ring)}
  .sf-f .sf-hint{font-size:12px;color:var(--s-mut)}
  .sf-f .sf-sugg{font-size:12px;color:var(--s-warn-text)}
  .sf-f.miss input,.sf-f.miss textarea{border-color:#F4C26B}
  .sf-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:10px}
  .sf-card{border:1.5px solid var(--s-border);border-radius:14px;padding:12px 14px;background:var(--s-card);color:var(--s-ink);text-align:left;font-size:14px;display:flex;gap:10px;align-items:flex-start}
  .sf-card i{color:#629AD0;margin-top:2px} .sf-card small{display:block;color:var(--s-mut);font-size:12px;margin-top:3px}
  .sf-card.on{border-color:#629AD0;background:var(--s-tint-blue);font-weight:700}
  .sf-kw{display:grid;grid-template-columns:1fr 200px 34px;gap:8px;margin-bottom:8px}
  .sf-kw button{border:0;background:var(--s-sunk);border-radius:10px;color:var(--s-mut)}
  .sf-chips{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 4px}
  .sf-chip{border:1px dashed #629AD0;background:none;color:var(--s-blue-text);border-radius:99px;padding:4px 10px;font-size:12.5px}
  .sf-chip:hover{background:var(--s-tint-blue)}
  .sf-foot{display:flex;align-items:center;gap:10px;padding:14px 24px;border-top:1px solid var(--s-border);background:var(--s-card)}
  .sf-foot .sf-missing{flex:1;font-size:13px;color:var(--s-warn-text)}
  .sf-btn{border:0;border-radius:99px;padding:11px 22px;font-weight:700;font-size:14px;background:#629AD0;color:#fff;display:inline-flex;gap:8px;align-items:center}
  .sf-btn:disabled{opacity:.5;cursor:not-allowed}
  .sf-btn.ghost{background:var(--s-sunk);color:var(--s-ink)} .sf-btn.navy{background:#2C4863} .sf-btn.mint{background:#A2D29C;color:#1B3145}
  .sf-sum{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:10px;margin:0 0 18px}
  .sf-sumc{border:1px solid var(--s-border);border-radius:14px;padding:12px 14px}
  .sf-sumc h4{margin:0 0 6px;font-size:13px;display:flex;gap:8px;align-items:center}
  .sf-sumc p{margin:2px 0;font-size:13px;color:var(--s-mut)} .sf-sumc a{font-size:12.5px;cursor:pointer;color:var(--s-blue-text)}
  .sf-one{max-width:760px}
  .sf-box.sharing .sf-why,.sf-box.sharing .sf-ask,.sf-box.sharing .sf-hint,.sf-box.sharing .sf-sugg,.sf-box.sharing .sf-missing{display:none!important}
  .sf-tog{border:1.5px solid var(--s-border);background:var(--s-card);color:var(--s-ink);border-radius:99px;padding:6px 12px;font-size:12.5px;font-weight:700;display:inline-flex;gap:6px;align-items:center;white-space:nowrap}
  .sf-tog.on{background:#2C4863;border-color:#2C4863;color:#fff} .sf-tog.coach{border-color:#629AD0;color:var(--s-blue-text)} .sf-tog.coach.on{background:#A2D29C;border-color:#A2D29C;color:#1B3145}
  @media (max-width:900px){.sf-save{display:none}}
  .sf-sec{font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--s-blue-text);margin:4px 0 8px}
  .sf-sec span{color:var(--s-mut);font-weight:600}
  .sf-one h2{font-size:28px;line-height:1.2;margin-bottom:10px}
  .sf-mut{color:var(--s-mut)} .sf-ok{color:#3E8E41} .sf-bad{color:#C0392B} .sf-wait{color:#B7791F}
  .sf-chk{display:flex;flex-direction:column;gap:10px;margin:0 0 18px}
  .sf-row{display:flex;gap:12px;align-items:flex-start;border:1px solid var(--s-border);border-radius:14px;padding:12px 14px}
  .sf-row>i{font-size:18px;margin-top:2px;width:20px;text-align:center}
  .sf-row b{display:block;font-size:14px} .sf-row span{font-size:13px;color:var(--s-mut)}
  .sf-row .sf-act{margin-left:auto;display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end}
  .sf-mini{border:0;border-radius:99px;padding:7px 14px;font-weight:700;font-size:12.5px;background:var(--s-sunk);color:var(--s-ink);white-space:nowrap}
  .sf-mini.pri{background:#629AD0;color:#fff}
  .sf-note{background:var(--s-sunk);border-radius:14px;padding:12px 14px;margin:0 0 16px;font-size:14px;white-space:pre-wrap}
  .sf-list{margin:0 0 16px;padding:0;list-style:none;border:1px solid var(--s-border);border-radius:14px;overflow:hidden}
  .sf-list li{display:flex;gap:10px;padding:9px 14px;border-top:1px solid var(--s-border);font-size:13.5px}
  .sf-list li:first-child{border-top:0} .sf-list li em{margin-left:auto;font-style:normal;color:var(--s-mut);white-space:nowrap}
  .sf-q{border-left:3px solid #629AD0;padding:6px 12px;margin:6px 0;font-size:13.5px}
  .sf-q small{color:var(--s-mut);display:block}
  #setup-banner .sfb{display:flex;align-items:center;gap:14px;flex-wrap:wrap;background:var(--s-card);border:1px solid var(--s-border);border-radius:16px;padding:12px 16px;margin:0 0 14px;box-shadow:var(--shadow-sm)}
  #setup-banner .sfb.todo{border-color:#629AD0;background:var(--s-tint-blue)}
  #setup-banner .sfb i.big{font-size:20px;color:#629AD0}
  #setup-banner .sfb b{font-size:14.5px} #setup-banner .sfb span{font-size:13px;color:var(--s-mut)}
  #setup-banner .sfb .sp{flex:1}
  .sf-res li.sk{color:#C0392B}
  @media (max-width:760px){.sf-box{grid-template-columns:1fr}.sf-rail{display:none}.sf-grid{grid-template-columns:1fr}.sf-kw{grid-template-columns:1fr 1fr 34px}.sf-ov{padding:0}.sf-box{border-radius:0;max-height:100vh}}
  `;
  document.head.appendChild(s);
}
function sfClose() {
  if (SF.saveTimer) sfSaveNow();
  const o = document.getElementById('sf-ov'); if (o) o.remove();
  SF.mode = null;
  if (SF.coachWin) sfRenderCoach();
  document.removeEventListener('keydown', sfKey);
  // the Setup tab's Business Facts form reads the same intake: redraw it
  try { if (typeof renderBizFacts === 'function') renderBizFacts(); } catch (_) {}
  sfRenderBanner();
}
function sfKey(e) { if (e.key === 'Escape') sfClose(); }
function sfOpenShell() {
  sfStyles();
  let o = document.getElementById('sf-ov');
  if (!o) {
    o = document.createElement('div'); o.id = 'sf-ov'; o.className = 'sf-ov';
    o.addEventListener('mousedown', e => { if (e.target === o) sfClose(); });
    document.body.appendChild(o);
    document.addEventListener('keydown', sfKey);
  }
  return o;
}

// ════════════════════════════════════════════════════════════
//  1. INTAKE WIZARD (account managers)
// ════════════════════════════════════════════════════════════
const SF_TOTAL = () => SF_AM_STEPS.reduce((n, s) => n + s.screens.length, 0);
const SF_POS = () => SF_AM_STEPS.slice(0, SF.step).reduce((n, s) => n + s.screens.length, 0) + SF.sub;
async function openIntakeWizard(step, sub) {
  const c = activeClient; if (!c) { showToast('Open a client first', true); return; }
  if (OFFLINE) { showToast('The setup wizard needs the live console', true); return; }
  try { if (typeof bfFlush === 'function') await bfFlush(); } catch (_) {}
  await sfEnsureIntake();
  const su = sfSetup(), am = su.am || {};
  SF.mode = 'intake';
  SF.step = Math.max(0, Math.min(SF_AM_STEPS.length - 1, step != null ? step : Number(am.step || 0)));
  SF.sub = Math.max(0, Math.min(SF_AM_STEPS[SF.step].screens.length - 1, sub != null ? sub : (step != null ? 0 : Number(am.sub || 0))));
  if (!am.started_at) sfSaveSetup({ am: { started_at: new Date().toISOString(), started_by: me.id, step: SF.step, sub: SF.sub } });
  sfRenderIntake();
}
function sfIntakeMove(step, sub) {
  if (SF.saveTimer) sfSaveNow();
  SF.step = Math.max(0, Math.min(SF_AM_STEPS.length - 1, step));
  SF.sub = Math.max(0, Math.min(SF_AM_STEPS[SF.step].screens.length - 1, sub || 0));
  const su = sfSetup(); if (!su.am || !su.am.done_at) sfSaveSetup({ am: { step: SF.step, sub: SF.sub } });
  sfRenderIntake();
  const b = document.querySelector('.sf-body'); if (b) b.scrollTop = 0;
}
function sfNext() {
  const sec = SF_AM_STEPS[SF.step];
  if (SF.sub < sec.screens.length - 1) sfIntakeMove(SF.step, SF.sub + 1);
  else if (SF.step < SF_AM_STEPS.length - 1) sfIntakeMove(SF.step + 1, 0);
}
function sfBack() {
  if (SF.sub > 0) sfIntakeMove(SF.step, SF.sub - 1);
  else if (SF.step > 0) sfIntakeMove(SF.step - 1, SF_AM_STEPS[SF.step - 1].screens.length - 1);
}
function sfGo(n) {
  if (SF.mode === 'intake') { sfIntakeMove(n, 0); return; }
  if (SF.saveTimer) sfSaveNow();
  SF.step = Math.max(0, Math.min(SF_ST_STEPS.length - 1, n));
  sfSaveSetup({ strat: { step: SF.step } }); sfRenderGuide();
  const b = document.querySelector('.sf-body'); if (b) b.scrollTop = 0;
}
function sfSectionDone(s) { return s.id !== 'handoff' && !sfReqMissing(s).length; }
function sfRefreshChrome() {
  // update the rail ticks, the footer and the Next button without re-rendering
  // the fields (keeps the cursor where it is)
  if (SF.mode !== 'intake') return;
  SF_AM_STEPS.forEach((s, i) => {
    const el = document.getElementById('sf-st-' + i); if (!el) return;
    const ok = i !== SF.step && sfSectionDone(s);
    el.classList.toggle('ok', ok);
    const n = el.querySelector('.sf-n'); if (n) n.innerHTML = ok ? '<i class="fa-solid fa-check"></i>' : String(i + 1);
  });
  const scr = SF_AM_STEPS[SF.step].screens[SF.sub];
  const miss = sfScreenMissing(scr);
  const m = document.getElementById('sf-missing');
  if (m) m.innerHTML = miss.length ? `<i class="fa-solid fa-circle-info"></i> Still needed: ${esc(miss.join(', '))}` : '';
  if (SF.coachWin) { clearTimeout(SF.coachT); SF.coachT = setTimeout(sfRenderCoach, 400); }
  const nb = document.getElementById('sf-next');
  if (nb) { nb.classList.toggle('ghost', !!miss.length); nb.innerHTML = miss.length ? 'Skip for now <i class="fa-solid fa-arrow-right"></i>' : 'Next <i class="fa-solid fa-arrow-right"></i>'; }
}
function sfScreenMissing(scr) { return sfReqMissing({ req: scr.req || [] }); }

// ── screen bodies ──────────────────────────────────────────────────────────
const sfGrid = html => `<div class="sf-grid">${html}</div>`;
function sfScrClient() {
  const c = activeClient || {};
  const contract = c.contract_is_evergreen ? 'Evergreen (no end date)'
    : [c.engagement_start_date ? 'Starts ' + sfFmt(c.engagement_start_date + 'T12:00:00Z') : '', c.contract_end_date ? 'ends ' + sfFmt(c.contract_end_date + 'T12:00:00Z') : '', (c.contract_length_months || '') + ' months'].filter(Boolean).join(', ');
  return `<div class="sf-sum">
      <div class="sf-sumc"><h4><i class="fa-solid fa-building"></i> Client</h4><p><b>${esc(c.name || '')}</b></p><p>${esc(c.url || '')}</p><p>${esc(c.market || '')}</p></div>
      <div class="sf-sumc"><h4><i class="fa-solid fa-file-signature"></i> Plan and contract</h4><p>${esc(typeof planLabel === 'function' ? planLabel(c.tier) : (c.tier || ''))}</p><p>${esc(contract)}</p>
        ${typeof openEditModal === 'function' ? `<a onclick="sfClose();openEditModal('${esc(c.id)}')">Something wrong? Edit it</a>` : ''}</div>
    </div><div class="sf-hint">Looks right? Click Next.</div>`;
}
function sfScrAddress() {
  const sab = sfIv().no_storefront === 'yes';
  return sfGrid(`${sfIn('street', 'Street address', { req: !sab, ph: '769 W State Route 22', wide: true })}
    <div class="sf-f w"><label style="font-weight:500;display:flex;gap:8px;align-items:center"><input type="checkbox" style="width:auto" ${sab ? 'checked' : ''} onchange="sfSet('no_storefront',this.checked?'yes':'');sfRenderIntake()"> They go to their customers and don't show an address publicly</label></div>
    ${sfIn('city', 'City', { req: true })}${sfIn('state', 'State', { req: true, ph: 'SD' })}${sfIn('zip', 'ZIP', { req: true })}`);
}
function sfScrDescription() {
  const d = sfVal('description') || String(sfSug().description || '');
  return sfGrid(sfIn('description', 'Business description', { req: true, area: true, rows: 5, wide: true,
    ph: 'What they do, who they serve, what makes them different, how long they\'ve been at it.',
    hint: `Aim for 250 to 750 characters. <b id="sf-desclen">${d.length}</b> so far.` }));
}
function sfScrKeywords() {
  const ideas = sfKwIdeas();
  return `<div class="sf-hint" style="margin-bottom:8px">Left: what they'd type. Right: where. Get at least 3. The strategist can refine them later.</div>
    <div id="sf-kwrows">${sfKwRows()}</div>
    <div><button type="button" class="sf-mini" onclick="sfKwAdd()"><i class="fa-solid fa-plus"></i> Add another</button> <span class="sf-hint">${sfKwCount()} entered</span></div>
    ${ideas.length ? `<div class="sf-hint" style="margin-top:12px">Ideas from their services. Click to add:</div><div class="sf-chips">${ideas.map(x => `<button type="button" class="sf-chip" data-kw="${esc(x.kw)}" data-loc="${esc(x.loc)}" onclick="sfKwUse(this.dataset.kw,this.dataset.loc)"><i class="fa-solid fa-plus"></i> ${esc(x.kw)}${x.loc ? ' · ' + esc(x.loc) : ''}</button>`).join('')}</div>` : ''}`;
}
function sfScrPlatform() {
  const c = activeClient || {};
  const wp = !!(c.wp && c.wp_api_key);
  const plat = sfVal('site_platform') || (wp ? 'wordpress' : '');
  if (wp && !sfVal('site_platform')) setTimeout(() => sfSet('site_platform', 'wordpress'), 0);
  return `${wp ? sfRow('ok', 'WordPress, already connected', 'The SEO connector is on this site. Content can be scheduled from the platform with no logins.', '') + '<div style="height:12px"></div>' : ''}
    <div class="sf-cards">${SF_PLATFORMS.map(o => `<button type="button" class="sf-card${plat === o[0] ? ' on' : ''}" onclick="sfPick('site_platform','${o[0]}')"><div>${esc(o[1])}</div></button>`).join('')}</div>
    ${plat && plat !== 'wordpress' && plat !== 'fourge' ? '<div class="sf-hint" style="margin-top:8px">Not WordPress: content is placed by hand. The strategist gets a reminder for each piece.</div>' : ''}
    ${plat === 'wordpress' && !wp ? '<div class="sf-hint" style="margin-top:8px">WordPress sites on our hosting get the connector automatically through Fortified 44i.</div>' : ''}
    <div style="margin-top:14px">${sfGrid(sfIn('site_manager', 'Who takes care of the website? (optional)', { wide: true, ph: 'Us, or their web person (name, email)' }))}</div>`;
}
function sfScrGbp() {
  return `${sfCards('access_gbp', SF_ACCESS, false)}
    <div class="sf-note" style="margin-top:16px"><b>What to tell the client</b>
Open your Business Profile, then Menu, Business Profile settings, Managers, Add. Enter yourdigitalgroup@gmail.com as a Manager.
For Search Console and Analytics: add yourdigitalgroup@gmail.com as a user with Full access.
<button type="button" class="sf-mini" style="margin-top:8px" onclick="sfCopyAccess()"><i class="fa-regular fa-copy"></i> Copy these instructions for your follow-up email</button></div>`;
}
function sfScrReview() {
  const steps = SF_AM_STEPS.filter(s => s.id !== 'handoff');
  return `<div class="sf-sum">${steps.map((s, i) => {
    const miss = sfReqMissing(s);
    return `<div class="sf-sumc"><h4><i class="fa-solid ${miss.length ? 'fa-circle-exclamation sf-wait' : 'fa-circle-check sf-ok'}"></i> ${esc(s.title)}</h4>
      <p>${miss.length ? 'Missing: ' + esc(miss.join(', ')) : 'Complete'}</p><a onclick="sfIntakeMove(${i},0)">${miss.length ? 'Fill it in' : 'Review'}</a></div>`;
  }).join('')}</div>
  <div class="sf-hint">${steps.reduce((n, s) => n + sfReqMissing(s).length, 0) ? 'You can hand off with gaps. The strategist sees what\'s missing and can ask you.' : 'Everything required is in. Nice work.'}</div>`;
}
function sfScrHandoff() {
  const c = activeClient || {}, su = sfSetup();
  const def = (typeof defaultSpecialist === 'function') ? defaultSpecialist(c) : null;
  const cur = c.strategist_id || (def && def.id) || '';
  const done = su.am && su.am.done_at;
  return `${done ? sfRow('ok', `Handed off to ${esc((su.handoff && su.handoff.to_name) || sfUserName(c.strategist_id) || 'the strategist')} on ${esc(sfFmtLong(su.am.done_at))}`, 'You can still edit anything. Handing off again re-sends the email.', '') + '<div style="height:14px"></div>' : ''}
    <div class="sf-grid">
      <div class="sf-f"><label for="sf-strat">Strategist<span class="rq">*</span></label>
        <select id="sf-strat">${(STRATEGISTS || []).map(s => `<option value="${esc(s.id)}"${s.id === cur ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
        <div class="sf-hint">They get an email with a link to their guided setup.</div></div>
      <div></div>
      <div class="sf-f w"><label for="sf-note">Anything they should know? <small>optional</small></label>
        <textarea id="sf-note" rows="4" placeholder="e.g. Owner is detail-oriented and wants to see month 1 first. They lost a lot of calls to ABC Heating last winter." oninput="SF.note=this.value">${esc(SF.note != null ? SF.note : ((su.am && su.am.note) || ''))}</textarea></div>
    </div>`;
}
function sfCopyAccess() {
  const t = 'To give 44i access:\n\n1. Google Business Profile: open your profile, then Menu > Business Profile settings > Managers > Add, and enter yourdigitalgroup@gmail.com as a Manager.\n2. Google Search Console and Google Analytics: add yourdigitalgroup@gmail.com as a user with Full access.\n\nThanks!';
  try { navigator.clipboard.writeText(t); showToast('Copied. Paste it into your follow-up email.', false, true); } catch (_) { showToast('Could not copy', true); }
}
function sfRenderIntake() {
  const o = sfOpenShell(), c = activeClient || {};
  const sec = SF_AM_STEPS[SF.step], scr = sec.screens[SF.sub];
  const lastSec = SF.step === SF_AM_STEPS.length - 1, lastScr = lastSec && SF.sub === sec.screens.length - 1;
  const pos = SF_POS() + 1, total = SF_TOTAL();
  o.innerHTML = `<div class="sf-box${SF.sharing ? ' sharing' : ''}" role="dialog" aria-modal="true" aria-label="Client setup">
    <nav class="sf-rail"><h3>Client setup</h3><div class="sf-cl">${esc(c.name || c.url || '')}</div>
      ${SF_AM_STEPS.map((x, i) => { const ok = i !== SF.step && sfSectionDone(x); return `<button type="button" class="sf-st${i === SF.step ? ' on' : ''}${ok ? ' ok' : ''}" id="sf-st-${i}" onclick="sfGo(${i})">
        <span class="sf-n">${ok ? '<i class="fa-solid fa-check"></i>' : i + 1}</span>${esc(x.title)}</button>`; }).join('')}
    </nav>
    <section class="sf-main">
      <div class="sf-top"><span style="font-size:13px;font-weight:700;white-space:nowrap">${pos} of ${total}</span><div class="sf-prog"><i style="width:${Math.round(100 * (pos - 1) / (total - 1))}%"></i></div>
        <span class="sf-save" id="sf-save"><i class="fa-solid fa-check"></i> Saves as you type</span>
        <button class="sf-tog${SF.sharing ? ' on' : ''}" onclick="sfSetSharing(${SF.sharing ? 'false' : 'true'})" title="Hides every tip and hint on this form, so it's safe to show the client"><i class="fa-solid ${SF.sharing ? 'fa-eye-slash' : 'fa-eye'}"></i> ${SF.sharing ? 'Screen-share safe' : 'Tips showing'}</button>
        <button class="sf-tog coach${SF.coachWin ? ' on' : ''}" onclick="sfOpenCoach()" title="Open the private tips in their own window. It follows this form screen by screen."><i class="fa-solid fa-user-secret"></i> ${SF.coachWin ? 'Coach open' : 'Call coach'}</button>
        <button class="sf-x" onclick="sfClose()" aria-label="Close" title="Close (you can come back any time)"><i class="fa-solid fa-xmark"></i></button></div>
      <div class="sf-body sf-one">
        <div class="sf-sec"><i class="fa-solid ${sec.icon}"></i> ${esc(sec.title)} <span>· ${SF.sub + 1} of ${sec.screens.length}</span></div>
        <h2>${esc(scr.q)}</h2>
        ${scr.why ? `<p class="sf-why">${esc(scr.why)}</p>` : ''}
        ${scr.ask ? `<div class="sf-ask"><b><i class="fa-solid fa-headset"></i> Say to the client</b><div>${esc(scr.ask)}</div></div>` : ''}
        ${scr.body()}
      </div>
      <div class="sf-foot">
        ${SF.step > 0 || SF.sub > 0 ? `<button class="sf-btn ghost" onclick="sfBack()"><i class="fa-solid fa-arrow-left"></i> Back</button>` : ''}
        <span class="sf-missing" id="sf-missing"></span>
        ${lastScr ? `<button class="sf-btn navy" id="sf-handoff" onclick="sfHandoff()"><i class="fa-solid fa-paper-plane"></i> Hand off to strategist</button>`
                  : `<button class="sf-btn" id="sf-next" onclick="sfNext()">Next <i class="fa-solid fa-arrow-right"></i></button>`}
      </div>
    </section></div>`;
  const desc = document.getElementById('sf-description');
  if (desc) desc.addEventListener('input', () => { const n = document.getElementById('sf-desclen'); if (n) n.textContent = desc.value.length; });
  // Enter in a one-line answer moves on, like a conversation
  o.querySelectorAll('.sf-body input:not([type=checkbox])').forEach(inp => inp.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && inp.id !== 'sf-catname' && !/^sf-kwl?\d+$/.test(inp.id)) { e.preventDefault(); sfNext(); }
  }));
  sfRefreshChrome();
  if (SF.coachWin) sfRenderCoach();
  const first = o.querySelector('.sf-body input:not([type=checkbox]),.sf-body textarea'); if (first && !first.value) first.focus();
}

// field builders (values come from the saved intake, else the site scrape)
function sfIn(k, label, opt) {
  opt = opt || {};
  const iv = sfIv(), sug = sfSug();
  const saved = iv[k] != null && String(iv[k]).trim() !== '';
  const v = saved ? iv[k] : (sug[k] || '');
  const fromSite = !saved && sug[k];
  const rq = opt.req ? '<span class="rq">*</span>' : '';
  const sm = opt.small ? `<small>${esc(opt.small)}</small>` : '';
  const miss = opt.req && !saved && !fromSite ? ' miss' : '';
  const ctl = opt.area
    ? `<textarea id="sf-${k}" rows="${opt.rows || 3}" placeholder="${esc(opt.ph || '')}" oninput="sfSet('${k}',this.value)">${esc(v)}</textarea>`
    : `<input id="sf-${k}" value="${esc(v)}" placeholder="${esc(opt.ph || '')}" ${opt.type ? `type="${opt.type}"` : ''} oninput="sfSet('${k}',this.value)">`;
  // a scraped value counts once confirmed: save it the first time the step renders
  if (fromSite) setTimeout(() => { if (!String(sfIv()[k] || '').trim()) sfSet(k, sug[k]); }, 0);
  return `<div class="sf-f${opt.wide ? ' w' : ''}${miss}"><label for="sf-${k}">${esc(label)}${rq}${sm}</label>${ctl}
    ${fromSite ? '<div class="sf-sugg"><i class="fa-solid fa-globe"></i> Read off their website. Confirm it with the client.</div>' : ''}
    ${opt.hint ? `<div class="sf-hint">${opt.hint}</div>` : ''}</div>`;
}
function sfCards(k, opts, withIcons) {
  const v = sfVal(k);
  return `<div class="sf-cards">${opts.map(o => `<button type="button" class="sf-card${v === o[0] ? ' on' : ''}" onclick="sfPick('${k}','${o[0]}')">
    ${withIcons && o[2] && o[2].startsWith('fa-') ? `<i class="fa-solid ${o[2]}"></i>` : ''}<div>${esc(o[1])}${o[2] && !o[2].startsWith('fa-') ? `<small>${esc(o[2])}</small>` : ''}</div></button>`).join('')}</div>`;
}
function sfPick(k, v) {
  sfSet(k, v, true); sfSaveNow();
  if (SF.mode !== 'intake') { sfRenderGuide(); return; }
  sfRenderIntake();
  // a one-choice question moves on by itself, like a conversation
  const scr = SF_AM_STEPS[SF.step].screens[SF.sub];
  if (scr && scr.auto === k) setTimeout(() => { if (SF.mode === 'intake' && SF_AM_STEPS[SF.step].screens[SF.sub] === scr) sfNext(); }, 450);
}
function sfCategoryField() {
  const id = sfVal('category_primary') || String(sfSug().category_primary || '');
  const name = id && typeof GBP_NAMES !== 'undefined' ? (GBP_NAMES.get(id) || id) : '';
  if (!document.getElementById('sf-cats') && typeof GBP_CATEGORIES !== 'undefined') {
    const dl = document.createElement('datalist'); dl.id = 'sf-cats';
    dl.innerHTML = GBP_CATEGORIES.map(x => `<option value="${esc(x[1])}">`).join('');
    document.body.appendChild(dl);
  }
  return `<div class="sf-f${id ? '' : ' miss'}"><label for="sf-catname">Primary Google category<span class="rq">*</span><small>exactly as Google lists it</small></label>
    <input id="sf-catname" list="sf-cats" value="${esc(name)}" placeholder="Start typing, e.g. Roofing contractor" onchange="sfCatPick(this.value)">
    <div class="sf-hint">Ask: "What category is your Google Business Profile listed under?" If they don't know, pick the closest match to their main service.</div></div>`;
}
function sfCatPick(name) {
  const hit = (typeof GBP_CATEGORIES !== 'undefined') && GBP_CATEGORIES.find(x => x[1].toLowerCase() === String(name).trim().toLowerCase());
  if (!hit) { if (String(name).trim()) showToast('Pick a category from the list so it matches Google exactly', true); return; }
  sfSet('category_primary', hit[0]);
}
function sfKwRows() {
  const iv = sfIv(), sug = sfSug();
  let n = 5; for (let i = 6; i <= 40; i++) if (String(iv['kw' + i] || '').trim() || String(iv['kwl' + i] || '').trim()) n = i;
  if (SF.kwRows && SF.kwRows > n) n = SF.kwRows;
  const rows = [];
  for (let i = 1; i <= n; i++) {
    const kv = iv['kw' + i] != null && iv['kw' + i] !== '' ? iv['kw' + i] : (sug['kw' + i] || '');
    const lv = iv['kwl' + i] != null && iv['kwl' + i] !== '' ? iv['kwl' + i] : (sug['kwl' + i] || '');
    rows.push(`<div class="sf-kw"><input id="sf-kw${i}" value="${esc(kv)}" placeholder="${i === 1 ? 'e.g. emergency furnace repair' : 'search ' + i}" oninput="sfSet('kw${i}',this.value)">
      <input id="sf-kwl${i}" value="${esc(lv)}" placeholder="town, state or ZIP" oninput="sfSet('kwl${i}',this.value)">
      <button type="button" title="Clear" onclick="sfKwClear(${i})"><i class="fa-solid fa-xmark"></i></button></div>`);
  }
  return rows.join('');
}
function sfKwClear(i) { sfSet('kw' + i, '', true); sfSet('kwl' + i, ''); sfRenderIntake(); }
function sfKwAdd() { SF.kwRows = Math.min(40, (SF.kwRows || 5) + 1); for (let i = 6; i <= 40; i++) if (String(sfIv()['kw' + i] || '').trim()) SF.kwRows = Math.max(SF.kwRows, i + 1); sfRenderIntake(); }
function sfKwIdeas() {
  const iv = sfIv();
  const svcs = String(iv.services || '').split(/[,;\n]+/).map(s => s.trim()).filter(Boolean).slice(0, 6);
  const town = String(iv.city || '').trim() || String((activeClient && activeClient.market) || '').split(',')[0].trim();
  const have = new Set(); for (let i = 1; i <= 40; i++) if (iv['kw' + i]) have.add(String(iv['kw' + i]).toLowerCase().trim());
  return svcs.filter(s => !have.has(s.toLowerCase())).map(s => ({ kw: s.toLowerCase(), loc: town }));
}
function sfKwUse(kw, loc) {
  const iv = sfIv(); let i = 1; while (i <= 40 && String(iv['kw' + i] || '').trim()) i++;
  if (i > 40) return;
  sfSet('kw' + i, kw, true); sfSet('kwl' + i, loc || ''); SF.kwRows = Math.max(SF.kwRows || 5, i);
  sfRenderIntake();
}

async function sfHandoff() {
  if (SF.busy) return;
  const c = activeClient; if (!c) return;
  const sel = document.getElementById('sf-strat'), pid = sel && sel.value;
  if (!pid) { showToast('Pick the strategist first (add one in Team & access if the list is empty)', true); return; }
  const note = (document.getElementById('sf-note') || {}).value || '';
  const b = document.getElementById('sf-handoff'); SF.busy = true; if (b) { b.disabled = true; b.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Handing off'; }
  try {
    await sfSaveNow();
    if (c.strategist_id !== pid) {
      const { error } = await sb.from('clients').update({ strategist_id: pid, assigned_by: me.id, assigned_at: new Date().toISOString() }).eq('id', c.id);
      if (error) throw new Error(error.message);
      c.strategist_id = pid; const gc = groupClients.find(x => x.id === c.id); if (gc) gc.strategist_id = pid;
    }
    const now = new Date().toISOString(), toName = sfUserName(pid);
    await sfSaveSetup({ am: { done_at: now, done_by: me.id, done_by_name: me.name, note: note.trim(), step: SF_AM_STEPS.length - 1, sub: SF_AM_STEPS[SF_AM_STEPS.length - 1].screens.length - 1 },
      handoff: { to: pid, to_name: toName, at: now, by_name: me.name } });
    let mailed = '';
    try { const r = await sfInvoke('notify-handoff', { action: 'handoff', client_id: c.id }); mailed = r && r.ok ? ` and emailed ${toName}` : ` (email not sent: ${(r && r.error) || 'unknown'})`; }
    catch (e) { mailed = ` (email not sent: ${e.message})`; }
    SF.note = null;
    showToast(`Handed off to ${toName}${mailed}.`, /not sent/.test(mailed), !/not sent/.test(mailed));
    if (typeof renderStratLine === 'function') try { renderStratLine(); } catch (_) {}
    sfClose();
  } catch (e) { showToast('Hand-off failed: ' + e.message, true); }
  finally { SF.busy = false; if (b) { b.disabled = false; b.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Hand off to strategist'; } }
}

// ════════════════════════════════════════════════════════════
//  CALL COACH (V5.55.0): the private tips, in their own window
//  A small always-on-top window (Chrome/Edge Document Picture-in-Picture;
//  a regular pop-up elsewhere) that follows the intake screen by screen and
//  can drive it (Back / Next). It isn't part of the console tab or window,
//  so when the account manager shares the TAB (Meet: Present > A tab) or the
//  browser WINDOW (Zoom), the client never sees it. Screen-share safe mode
//  strips every tip and hint from the form itself.
// ════════════════════════════════════════════════════════════
SF.sharing = (() => { try { return localStorage.getItem('sf-sharing') === '1'; } catch (_) { return false; } })();
SF.coachWin = null;
function sfSetSharing(on) {
  SF.sharing = !!on;
  try { localStorage.setItem('sf-sharing', on ? '1' : '0'); } catch (_) {}
  if (SF.mode === 'intake') sfRenderIntake();
}
const SF_COACH_CSS = `
  *{box-sizing:border-box} body{margin:0;font-family:'Manrope',system-ui,sans-serif;background:#F4F6F9;color:#1F2933;font-size:14px;line-height:1.5}
  .h{background:#2C4863;color:#fff;padding:12px 16px 14px;position:sticky;top:0;z-index:2}
  .h .tag{display:inline-flex;gap:6px;align-items:center;font-size:11px;font-weight:700;letter-spacing:.07em;text-transform:uppercase;color:#A2D29C}
  .h .cl{font-size:12px;color:#C3D4E5;margin-top:2px}
  .h .sec{font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#A9CFEC;margin-top:10px}
  .h h1{font-size:18px;line-height:1.25;margin:2px 0 0;font-weight:800}
  .b{padding:12px 14px 90px}
  .card{background:#fff;border:1px solid #E3E6EA;border-radius:14px;padding:11px 13px;margin:0 0 10px}
  .card h2{font-size:11px;font-weight:800;letter-spacing:.07em;text-transform:uppercase;margin:0 0 6px;display:flex;gap:7px;align-items:center}
  .card p,.card li{margin:4px 0;font-size:14px} .card ul{margin:0;padding-left:18px}
  .say{background:#E8F1FA;border-color:#C9DDF1} .say h2{color:#2F6FA8} .say p{font-size:15px;font-weight:600;color:#1B3145}
  .listen h2{color:#3E8E41} .probe h2{color:#629AD0} .avoid h2{color:#C0392B} .ifs h2{color:#B7791F} .why h2{color:#51708D}
  .if b{display:block;font-size:13px} .if span{display:block;font-size:13.5px;color:#3C4A5C;margin-bottom:6px}
  .miss{background:#FFF7E6;border:1px solid #F4C26B;color:#8A5A00;border-radius:12px;padding:8px 12px;font-size:13px;margin:0 0 10px}
  .next{font-size:12.5px;color:#6B7280;margin:4px 2px}
  .f{position:fixed;left:0;right:0;bottom:0;display:flex;gap:8px;padding:10px 12px;background:#fff;border-top:1px solid #E3E6EA}
  .f button{flex:1;border:0;border-radius:99px;padding:10px 12px;font:inherit;font-weight:700;font-size:14px;cursor:pointer;background:#629AD0;color:#fff;display:inline-flex;gap:8px;align-items:center;justify-content:center}
  .f button.g{background:#EEF1F4;color:#1F2933;flex:0 0 auto}
  .f button:disabled{opacity:.45;cursor:default}
  .closed{padding:40px 20px;text-align:center;color:#6B7280}`;
async function sfOpenCoach() {
  if (SF.coachWin && !SF.coachWin.closed) { try { SF.coachWin.focus(); } catch (_) {} return; }
  let w = null;
  try {
    if (window.documentPictureInPicture && window.documentPictureInPicture.requestWindow) {
      w = await window.documentPictureInPicture.requestWindow({ width: 420, height: 680 });
    }
  } catch (e) { console.warn('coach pip', e); w = null; }
  if (!w) w = window.open('', 'sf-coach', 'popup,width=440,height=720');
  if (!w) { showToast('Your browser blocked the pop-out. Allow pop-ups for this site and try again.', true); return; }
  SF.coachWin = w;
  const d = w.document;
  d.title = 'Call coach';
  d.head.innerHTML = `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <link href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;600;700;800&display=swap" rel="stylesheet">
    <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css"><style>${SF_COACH_CSS}</style>`;
  w.addEventListener('pagehide', () => { if (SF.coachWin === w) { SF.coachWin = null; if (SF.mode === 'intake') sfRenderIntake(); } });
  if (!SF.sharing) sfSetSharing(true);
  sfRenderCoach();
  if (SF.mode === 'intake') sfRenderIntake();
  showToast('Call coach is open. On the call, share the TAB (Meet: Present > A tab) or the browser WINDOW (Zoom), not your whole screen.', false, true);
}
function sfCoachClose() { if (SF.coachWin && !SF.coachWin.closed) { try { SF.coachWin.close(); } catch (_) {} } SF.coachWin = null; }
function sfRenderCoach() {
  const w = SF.coachWin; if (!w || w.closed) { SF.coachWin = null; return; }
  const d = w.document, c = activeClient || {};
  if (SF.mode !== 'intake') {
    d.body.innerHTML = `<div class="h"><span class="tag"><i class="fa-solid fa-headset"></i> Call coach · only you see this</span><div class="cl">${esc(c.name || '')}</div></div>
      <div class="closed">The setup form is closed.<br>Open it again and this window picks up where you are.</div>`;
    return;
  }
  const sec = SF_AM_STEPS[SF.step], scr = sec.screens[SF.sub];
  const co = (typeof SF_COACH !== 'undefined' && SF_COACH[SF.step] && SF_COACH[SF.step].screens[SF.sub]) || {};
  const list = (arr, cls, icon, title) => arr && arr.length ? `<div class="card ${cls}"><h2><i class="fa-solid ${icon}"></i> ${title}</h2>${cls === 'say' ? arr.map(x => `<p>${esc(x)}</p>`).join('') : `<ul>${arr.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`}</div>` : '';
  const miss = sfScreenMissing(scr);
  // what comes next (so you can bridge to it naturally)
  let nx = null;
  if (SF.sub < sec.screens.length - 1) nx = sec.screens[SF.sub + 1].q;
  else if (SF.step < SF_AM_STEPS.length - 1) nx = SF_AM_STEPS[SF.step + 1].title + ': ' + SF_AM_STEPS[SF.step + 1].screens[0].q;
  const first = SF.step === 0 && SF.sub === 0, last = SF.step === SF_AM_STEPS.length - 1 && SF.sub === sec.screens.length - 1;
  d.body.innerHTML = `<div class="h"><span class="tag"><i class="fa-solid fa-user-secret"></i> Call coach · only you see this</span><div class="cl">${esc(c.name || '')} · ${SF_POS() + 1} of ${SF_TOTAL()}</div>
      <div class="sec">${esc(sec.title)} · ${SF.sub + 1} of ${sec.screens.length}</div><h1>${esc(scr.q)}</h1></div>
    <div class="b">
      ${miss.length ? `<div class="miss"><i class="fa-solid fa-circle-info"></i> Still needed: ${esc(miss.join(', '))}</div>` : ''}
      ${list(co.say || (scr.ask ? [scr.ask] : []), 'say', 'fa-comment-dots', 'Say')}
      ${list(co.listen, 'listen', 'fa-ear-listen', 'Listen for')}
      ${list(co.probe, 'probe', 'fa-magnifying-glass', 'If the answer is vague')}
      ${co.ifs && co.ifs.length ? `<div class="card ifs"><h2><i class="fa-solid fa-signs-post"></i> If…</h2>${co.ifs.map(x => `<div class="if"><b>${esc(x[0])}</b><span>${esc(x[1])}</span></div>`).join('')}</div>` : ''}
      ${list(co.avoid, 'avoid', 'fa-triangle-exclamation', 'Watch out')}
      ${co.why ? `<div class="card why"><h2><i class="fa-solid fa-lightbulb"></i> Why it matters</h2><p>${esc(co.why)}</p></div>` : ''}
      ${nx ? `<div class="next"><i class="fa-solid fa-arrow-turn-down"></i> Up next: ${esc(nx)}</div>` : ''}
    </div>
    <div class="f"><button class="g" id="cb" ${first ? 'disabled' : ''}><i class="fa-solid fa-arrow-left"></i></button>
      <button id="cn" ${last ? 'disabled' : ''}>${last ? 'Last screen' : (miss.length ? 'Skip for now' : 'Next')} <i class="fa-solid fa-arrow-right"></i></button></div>`;
  // handlers run in the console window (inline onclick would look in this one)
  const cb = d.getElementById('cb'), cn = d.getElementById('cn');
  if (cb) cb.addEventListener('click', () => sfBack());
  if (cn) cn.addEventListener('click', () => sfNext());
  try { w.scrollTo(0, 0); } catch (_) {}
}

// ════════════════════════════════════════════════════════════
//  2. GUIDED SETUP (strategists)
// ════════════════════════════════════════════════════════════
async function openGuide(step) {
  const c = activeClient; if (!c) { showToast('Open a client first', true); return; }
  if (OFFLINE) { showToast('The guided setup needs the live console', true); return; }
  await sfEnsureIntake();
  const su = sfSetup();
  SF.mode = 'guide';
  if (SF.lastPushFor !== c.id) { SF.lastPush = null; SF.lastPushFor = c.id; }
  if (SF.wpFor !== c.id) { SF.wp = null; SF.wpFor = c.id; }
  if (!su.strat || !su.strat.opened_at) sfSaveSetup({ strat: { opened_at: new Date().toISOString(), opened_by: me.id } });
  SF.step = step != null ? step : sfFirstOpenStep();
  sfRenderGuide();
  sfCheckWp();
  sfLoadLastPush();
}
function sfChecks() { const su = sfSetup(); return (su.strat && su.strat.checks) || {}; }
async function sfMark(key, on) {
  const ch = { ...sfChecks() }; if (on) ch[key] = new Date().toISOString(); else delete ch[key];
  await sfSaveSetup({ strat: { checks: ch } });
  sfRenderGuide();
}
const SF_MONTH1 = () => {
  const ids = new Set((PK.campaign || []).filter(d => (d.month_offset || 1) === 1 && d.topic_id).map(d => d.topic_id));
  const all = PK.topics || [];
  const m1 = ids.size ? all.filter(t => ids.has(t._id)) : all;
  return m1.filter(t => t.status !== 'retired');
};
function sfStepState(id) {
  const c = activeClient || {}, su = sfSetup(), ch = sfChecks();
  const plat = sfVal('site_platform');
  const nonWp = plat && plat !== 'wordpress';
  switch (id) {
    case 'read': return ch.read ? 'ok' : 'todo';
    case 'facts': return ch.facts ? 'ok' : ((typeof intakeMissing === 'function' && intakeMissing().length) ? 'warn' : 'todo');
    case 'connect': {
      const wpOk = (SF.wp && SF.wp.connected) || ch.connect_manual || nonWp;
      return wpOk && c.gsc ? 'ok' : (wpOk || c.gsc ? 'warn' : 'todo');
    }
    case 'build': {
      if (!PK.audit) return 'todo';
      const handed = su.am && su.am.done_at;
      return (!handed || String(PK.audit.run_at || '') >= String(handed) || ch.build) ? 'ok' : 'warn';
    }
    case 'plan': return ch.plan ? 'ok' : 'todo';
    case 'content': {
      const m1 = SF_MONTH1(), appr = m1.filter(t => t.status === 'approved').length;
      if (!m1.length) return 'todo';
      return appr && !m1.some(t => t.status === 'drafted') ? 'ok' : (appr ? 'warn' : 'todo');
    }
    case 'calendar': return ch.calendar ? 'ok' : 'todo';
    case 'publish': return (SF.lastPush && SF.lastPush.ok) || ch.publish_manual ? 'ok' : 'todo';
    case 'done': return su.strat && su.strat.done_at ? 'ok' : 'todo';
  }
  return 'todo';
}
function sfFirstOpenStep() {
  const su = sfSetup();
  if (su.strat && su.strat.step != null) return Number(su.strat.step);
  const i = SF_ST_STEPS.findIndex(s => sfStepState(s.id) !== 'ok'); return i < 0 ? SF_ST_STEPS.length - 1 : i;
}
async function sfCheckWp() {
  const c = activeClient; if (!c || SF.wpChecking) return;
  if (!c.wp_api_key) { SF.wp = { connected: false, reason: 'no connector key yet' }; if (SF.mode === 'guide') sfRenderGuide(); return; }
  SF.wpChecking = true; if (SF.mode === 'guide') sfRenderGuide();
  let res;
  try { res = await sfInvoke('publish-wp', { client_id: c.id, check: true }); }
  catch (e) { res = { connected: false, reason: e.message }; }
  if (activeClient === c) { SF.wp = res; SF.wpFor = c.id; }
  SF.wpChecking = false;
  if (SF.mode === 'guide' && activeClient === c) sfRenderGuide();
}
async function sfLoadLastPush() {
  const c = activeClient; if (!c || OFFLINE) return;
  const { data } = await sb.from('site_pushes').select('pushed_at, ok, scheduled, published, applied, skipped, error').eq('client_id', c.id).order('pushed_at', { ascending: false }).limit(1).maybeSingle();
  if (activeClient !== c) return;
  SF.lastPush = data || null;
  if (SF.mode === 'guide') sfRenderGuide();
  sfRenderBanner();
}
function sfToTab(n, target) {
  sfClose();
  if (typeof showPTab === 'function') showPTab(n);
  if (target) setTimeout(() => { const el = document.getElementById(target); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 250);
}
function sfRow(state, title, sub, actions) {
  const ic = state === 'ok' ? 'fa-circle-check sf-ok' : state === 'bad' ? 'fa-circle-xmark sf-bad' : state === 'wait' ? 'fa-circle-notch fa-spin sf-wait' : state === 'warn' ? 'fa-circle-exclamation sf-wait' : 'fa-circle sf-mut';
  return `<div class="sf-row"><i class="fa-solid ${ic}"></i><div><b>${title}</b>${sub ? `<span>${sub}</span>` : ''}</div>${actions ? `<div class="sf-act">${actions}</div>` : ''}</div>`;
}
function sfGuideBody(s) {
  const c = activeClient || {}, iv = sfIv(), su = sfSetup(), ch = sfChecks();
  const amName = (su.am && su.am.done_by_name) || 'the account manager';
  const markBtn = (key, label) => ch[key]
    ? `<button class="sf-mini" onclick="sfMark('${key}',false)"><i class="fa-solid fa-rotate-left"></i> Undo</button>`
    : `<button class="sf-mini pri" onclick="sfMark('${key}',true)"><i class="fa-solid fa-check"></i> ${esc(label)}</button>`;
  if (s.id === 'read') {
    const goal = (SF_GOALS.find(g => g[0] === iv.goal_primary) || [])[1] || '';
    const kws = []; for (let i = 1; i <= 40; i++) if (iv['kw' + i]) kws.push(iv['kw' + i] + (iv['kwl' + i] ? ' · ' + iv['kwl' + i] : ''));
    const voice = (SF_VOICES.find(v => v[0] === iv.voice) || [])[1] || '';
    const appr = { trust: 'Our strategist approves', first_month: 'Client reviews month 1, then we take it', every_piece: 'Client reviews every piece' }[iv.approval_pref] || '';
    const qs = (su.questions || []);
    const missing = SF_AM_STEPS.filter(x => x.id !== 'handoff').reduce((a, x) => a.concat(sfReqMissing(x)), []);
    return `${su.am && su.am.done_at ? `<p class="sf-why"><b>${esc(amName)}</b> handed this account to you on ${esc(sfFmtLong(su.am.done_at))}.</p>` : `<div class="sf-row" style="margin-bottom:14px"><i class="fa-solid fa-circle-exclamation sf-wait"></i><div><b>The account manager hasn't finished the intake yet</b><span>You can start, but goals and searches may be missing.</span></div><div class="sf-act"><button class="sf-mini" onclick="sfClose();openIntakeWizard()">Open the intake</button></div></div>`}
      ${su.am && su.am.note ? `<div class="sf-note"><b>Note from ${esc(amName)}</b>\n${esc(su.am.note)}</div>` : ''}
      <div class="sf-sum">
        <div class="sf-sumc"><h4><i class="fa-solid fa-bullseye"></i> Goal</h4><p><b>${esc(goal || 'Not set')}</b></p><p>${esc(iv.success_90d || '')}</p><p>${esc(iv.goal_detail || '')}</p></div>
        <div class="sf-sumc"><h4><i class="fa-solid fa-user"></i> Best customer</h4><p>${esc(iv.ideal_customer || 'Not set')}</p><p>${iv.priority_services ? 'Push: ' + esc(iv.priority_services) : ''}</p><p>${iv.seasonality ? 'Seasons: ' + esc(iv.seasonality) : ''}</p></div>
        <div class="sf-sumc"><h4><i class="fa-solid fa-magnifying-glass"></i> Searches to win (${kws.length})</h4>${kws.slice(0, 6).map(k => `<p>${esc(k)}</p>`).join('') || '<p>None yet</p>'}${kws.length > 6 ? `<p>+${kws.length - 6} more</p>` : ''}</div>
        <div class="sf-sumc"><h4><i class="fa-solid fa-comments"></i> Voice and approval</h4><p>${esc(voice || 'Not set')}</p><p>${esc(appr)}</p><p>${iv.approver_name ? 'Approver: ' + esc(iv.approver_name) : ''}</p>${iv.avoid ? `<p>Avoid: ${esc(iv.avoid)}</p>` : ''}</div>
        <div class="sf-sumc"><h4><i class="fa-solid fa-user-tie"></i> Client contact</h4><p>${esc(iv.contact_name || 'Not set')}${iv.contact_role ? ', ' + esc(iv.contact_role) : ''}</p><p>${esc(iv.contact_email || '')}</p><p>${esc(iv.contact_phone || '')}</p></div>
        <div class="sf-sumc"><h4><i class="fa-solid fa-key"></i> Access</h4><p>Site: ${esc((SF_PLATFORMS.find(p => p[0] === iv.site_platform) || [])[1] || 'Not set')}</p><p>Business Profile: ${esc((SF_ACCESS.find(a => a[0] === iv.access_gbp) || [])[1] || 'Not set')}</p>${iv.access_notes ? `<p>${esc(iv.access_notes)}</p>` : ''}</div>
      </div>
      ${missing.length ? `<div class="sf-hint" style="margin-bottom:12px"><i class="fa-solid fa-circle-exclamation sf-wait"></i> Missing from the intake: ${esc(missing.join(', '))}</div>` : ''}
      ${qs.length ? `<div style="margin-bottom:14px"><b style="font-size:13px">Questions</b>${qs.map(q => `<div class="sf-q">${esc(q.text)}<small>${esc(q.from_name || '')}, ${esc(sfFmtLong(q.at))}</small></div>`).join('')}</div>` : ''}
      <div class="sf-f w" style="margin-bottom:12px"><label for="sf-ask">Something unclear? Ask ${esc(amName)}</label><textarea id="sf-ask" rows="2" placeholder="e.g. Do they still want work in Brandon, or only Sioux Falls?"></textarea>
        <div><button class="sf-mini" style="margin-top:6px" onclick="sfAsk()"><i class="fa-solid fa-paper-plane"></i> Send question</button></div></div>
      <div>${markBtn('read', 'I\'ve read the handoff')}</div>`;
  }
  if (s.id === 'facts') {
    const miss = typeof intakeMissing === 'function' ? intakeMissing() : [];
    const cat = iv.category_primary ? ((typeof GBP_NAMES !== 'undefined' && GBP_NAMES.get(iv.category_primary)) || iv.category_primary) : '';
    return `<p class="sf-why">These feed the schema on the site, the citation pack and every directory listing. They must match Google exactly.</p>
      <ul class="sf-list">
        <li><b>Name</b><em>${esc(c.name || '')}</em></li>
        <li><b>Phone</b><em>${esc(iv.phone || 'missing')}</em></li>
        <li><b>Address</b><em>${esc([iv.no_storefront === 'yes' ? '(hidden, service-area business)' : iv.street, iv.city, iv.state, iv.zip].filter(Boolean).join(', ') || 'missing')}</em></li>
        <li><b>Hours</b><em>${esc(iv.hours || 'missing')}</em></li>
        <li><b>Primary category</b><em>${esc(cat || 'missing')}</em></li>
        <li><b>Services</b><em>${esc(String(iv.services || 'missing').slice(0, 80))}</em></li>
      </ul>
      ${miss.length ? sfRow('warn', 'Required facts missing: ' + esc(miss.join(', ')), 'Fill them in on the Setup tab or ask the account manager.', '') : ''}
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="sf-mini" onclick="sfToTab(1,'bizfacts')"><i class="fa-solid fa-pen"></i> Open Business Facts</button>${markBtn('facts', 'Facts are right')}</div>`;
  }
  if (s.id === 'connect') {
    const plat = iv.site_platform || '';
    const nonWp = plat && plat !== 'wordpress';
    let wpRow;
    if (nonWp) wpRow = sfRow('ok', 'Website: ' + esc((SF_PLATFORMS.find(p => p[0] === plat) || [])[1] || plat), 'Not WordPress, so content is placed by hand. You\'ll get a reminder email for each piece.', '');
    else if (SF.wpChecking) wpRow = sfRow('wait', 'Checking the website connection', '', '');
    else if (SF.wp && SF.wp.connected) wpRow = sfRow('ok', 'Website connected', `SEO Platform Connector ${esc(SF.wp.version || '')} answered. Posts can be scheduled from here with no WordPress login.`, `<button class="sf-mini" onclick="sfCheckWp()">Check again</button>`);
    else wpRow = sfRow(ch.connect_manual ? 'ok' : 'bad', 'Website not connected yet', esc((SF.wp && SF.wp.reason) || '') + '. On our hosting the connector installs itself through Fortified 44i (SiteVitals) within a day. Otherwise upload it once from the Fixes &amp; Deploy tab.',
      `<button class="sf-mini" onclick="sfCheckWp()">Check again</button>${ch.connect_manual ? '' : `<button class="sf-mini" onclick="sfMark('connect_manual',true)">Skip for now</button>`}`);
    return `<p class="sf-why">The connector lets the platform schedule posts and SEO fixes on the site. Search Console lets you verify, submit sitemaps and report.</p>
      <div class="sf-chk">${wpRow}
        ${sfRow(c.gsc ? 'ok' : 'bad', 'Google Search Console', c.gsc ? 'Connected.' : 'Not connected. Connect it under Platform Access.', c.gsc ? '' : `<button class="sf-mini pri" onclick="sfToTab(1,'access-panel')">Open Platform Access</button>`)}
        ${sfRow(c.gbp ? 'ok' : 'warn', 'Google Business Profile', c.gbp ? 'Connected.' : `Not connected. Access: ${esc((SF_ACCESS.find(a => a[0] === iv.access_gbp) || [])[1] || 'unknown')}.`, c.gbp ? '' : `<button class="sf-mini" onclick="sfToTab(1,'access-panel')">Open Platform Access</button>`)}
        ${sfRow(c.ga4 ? 'ok' : 'warn', 'Google Analytics', c.ga4 ? 'Connected.' : 'Optional, but reports are better with it.', '')}
      </div>`;
  }
  if (s.id === 'build') {
    const handed = su.am && su.am.done_at;
    const stale = PK.audit && handed && String(PK.audit.run_at || '') < String(handed);
    return `<p class="sf-why">One button runs the audit, finds competitors and gaps, writes the fixes and drafts the first content, using everything from the intake.</p>
      <div class="sf-chk">
        ${PK.audit ? sfRow(stale && !ch.build ? 'warn' : 'ok', `Package built ${esc(sfFmtLong(PK.audit.run_at))}`,
          stale && !ch.build ? 'It was built before the intake was finished. Rebuild so the goals and searches shape the plan.' : 'Audit, plan and drafts are ready.',
          stale && !ch.build ? `<button class="sf-mini pri" onclick="sfBuild()">Rebuild with the intake</button><button class="sf-mini" onclick="sfMark('build',true)">Keep it</button>` : `<button class="sf-mini" onclick="sfBuild()">Rebuild</button>`)
          : sfRow('todo', 'Not built yet', 'Takes a few minutes. You can close this and come back.', `<button class="sf-mini pri" onclick="sfBuild()"><i class="fa-solid fa-wand-magic-sparkles"></i> Build the package</button>`)}
      </div>`;
  }
  if (s.id === 'plan') {
    return `<p class="sf-why">Read what the audit found and what the plan does about it, month by month. Nothing to implement here: just make sure it fits the goal (${esc((SF_GOALS.find(g => g[0] === iv.goal_primary) || [])[1] || 'not set')}).</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="sf-mini" onclick="sfToTab(2)"><i class="fa-solid fa-route"></i> Open Audit &amp; Plan</button>${markBtn('plan', 'The plan fits')}</div>`;
  }
  if (s.id === 'content') {
    const m1 = SF_MONTH1(), appr = m1.filter(t => t.status === 'approved'), drafted = m1.filter(t => t.status === 'drafted'), queued = m1.filter(t => t.status !== 'approved' && t.status !== 'drafted');
    return `<p class="sf-why">Read each month-1 piece, fix anything off, and approve it. Only approved pieces are ever sent to the site. ${iv.approval_pref === 'every_piece' || iv.approval_pref === 'first_month' ? '<b>This client wants to review month 1 before it goes live.</b>' : ''}</p>
      <div class="sf-chk">${sfRow(appr.length && !drafted.length ? 'ok' : 'warn', `${appr.length} of ${m1.length} approved`, `${drafted.length} drafted and waiting for you${queued.length ? `, ${queued.length} not written yet` : ''}.`, `<button class="sf-mini pri" onclick="sfToTab(3,'queue')"><i class="fa-solid fa-file-pen"></i> Open Content</button>`)}</div>
      ${drafted.length ? `<ul class="sf-list">${drafted.slice(0, 8).map(t => `<li>${esc(t.title)}<em>${esc(t.kind)}</em></li>`).join('')}</ul>` : ''}`;
  }
  if (s.id === 'calendar') {
    const sch = typeof contentSchedule === 'function' ? contentSchedule() : {};
    const rows = (PK.topics || []).filter(t => sch[t._id || t.title]).map(t => ({ t, d: sch[t._id || t.title] })).sort((a, b) => a.d.localeCompare(b.d));
    return `<p class="sf-why">Each approved piece publishes itself on its date, spread across its campaign month. Dates lock once set, so they won't slide.</p>
      ${rows.length ? `<ul class="sf-list">${rows.slice(0, 14).map(r => `<li>${esc(r.t.title)}<em>${esc(sfFmtLong(r.d))}</em></li>`).join('')}${rows.length > 14 ? `<li><em style="margin-left:0">+${rows.length - 14} more</em></li>` : ''}</ul>` : '<div class="sf-hint" style="margin-bottom:12px">Nothing approved yet, so nothing is on the calendar.</div>'}
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="sf-mini" onclick="sfToTab(3,'queue')">Change dates on the Content tab</button>${markBtn('calendar', 'Dates look right')}</div>`;
  }
  if (s.id === 'publish') {
    const plat = iv.site_platform || '';
    const nonWp = plat && plat !== 'wordpress';
    const lp = SF.lastPush;
    const appr = (PK.topics || []).filter(t => t.status === 'approved' && t.body && t.kind !== 'gbp_post').length;
    if (nonWp) return `<p class="sf-why">This site isn't WordPress, so pieces are placed by hand. Each one shows up in your Monday email and an hour before it's due, with a link to copy it.</p>
      <div>${markBtn('publish_manual', 'Got it')}</div>`;
    return `<p class="sf-why">Sends the approved content and the SEO fixes to the site. Each post is scheduled for its date and publishes itself. Nobody logs in to WordPress. Design changes still happen on the site.</p>
      <div class="sf-chk">
        ${sfRow(SF.wp && SF.wp.connected ? 'ok' : 'bad', SF.wp && SF.wp.connected ? 'Site connected' : 'Site not connected yet', SF.wp && SF.wp.connected ? '' : 'Finish step 3 first, or download the deploy file from the Fixes &amp; Deploy tab and import it once.', '')}
        ${lp ? sfRow(lp.ok ? 'ok' : 'bad', lp.ok ? `Last sent ${esc(sfFmtLong(lp.pushed_at))}` : `Last attempt failed ${esc(sfFmtLong(lp.pushed_at))}`,
          lp.ok ? `${lp.scheduled} scheduled, ${lp.published} published now, ${lp.applied} changes applied${lp.skipped ? `, ${lp.skipped} skipped` : ''}.` : esc(lp.error || ''), '') : ''}
      </div>
      <button class="sf-btn" ${appr ? '' : 'disabled'} onclick="schedulePostsOnSite()"><i class="fa-solid fa-paper-plane"></i> Schedule ${appr} approved piece${appr === 1 ? '' : 's'} on the site</button>
      <div class="sf-hint" style="margin-top:8px">Approve more later and press it again: posts already on the site are updated in place, never duplicated.</div>`;
  }
  if (s.id === 'done') {
    const left = SF_ST_STEPS.filter(x => x.id !== 'done' && sfStepState(x.id) !== 'ok');
    return `${left.length ? `<div class="sf-hint" style="margin-bottom:12px">Not done yet: ${left.map(x => `<a style="cursor:pointer;color:var(--s-blue-text)" onclick="sfGo(${SF_ST_STEPS.indexOf(x)})">${esc(x.title)}</a>`).join(', ')}</div>` : ''}
      <p class="sf-why">From here, the platform runs the month: posts publish themselves, you get a Monday email with the week's manual work, and a reminder an hour before anything is due.</p>
      ${su.strat && su.strat.done_at ? sfRow('ok', `Setup finished ${esc(sfFmtLong(su.strat.done_at))}`, '', '') : `<button class="sf-btn mint" onclick="sfFinish()"><i class="fa-solid fa-flag-checkered"></i> Finish setup</button>`}`;
  }
  return '';
}
function sfRenderGuide() {
  const o = sfOpenShell(), c = activeClient || {};
  const s = SF_ST_STEPS[SF.step];
  const states = SF_ST_STEPS.map(x => sfStepState(x.id));
  const pct = Math.round(100 * states.filter(x => x === 'ok').length / SF_ST_STEPS.length);
  const ae = document.activeElement && document.activeElement.id === 'sf-ask' ? document.getElementById('sf-ask').value : null;
  o.innerHTML = `<div class="sf-box" role="dialog" aria-modal="true" aria-label="Guided setup">
    <nav class="sf-rail"><h3>Guided setup</h3><div class="sf-cl">${esc(c.name || c.url || '')}</div>
      ${SF_ST_STEPS.map((x, i) => `<button type="button" class="sf-st${i === SF.step ? ' on' : ''}${states[i] === 'ok' ? ' ok' : states[i] === 'warn' ? ' warn' : ''}" onclick="sfGo(${i})">
        <span class="sf-n">${states[i] === 'ok' ? '<i class="fa-solid fa-check"></i>' : i + 1}</span>${esc(x.title)}</button>`).join('')}
    </nav>
    <section class="sf-main">
      <div class="sf-top"><span style="font-size:13px;font-weight:700">Step ${SF.step + 1} of ${SF_ST_STEPS.length}</span><div class="sf-prog"><i style="width:${pct}%"></i></div>
        <span class="sf-save">${pct}% done</span><button class="sf-x" onclick="sfClose()" aria-label="Close" title="Close (progress is kept)"><i class="fa-solid fa-xmark"></i></button></div>
      <div class="sf-body"><h2><i class="fa-solid ${s.icon}" style="color:#629AD0;margin-right:8px"></i>${esc(s.title)}</h2>${sfGuideBody(s)}</div>
      <div class="sf-foot">
        ${SF.step > 0 ? `<button class="sf-btn ghost" onclick="sfGo(${SF.step - 1})"><i class="fa-solid fa-arrow-left"></i> Back</button>` : ''}
        <span class="sf-missing"></span>
        ${SF.step < SF_ST_STEPS.length - 1 ? `<button class="sf-btn" onclick="sfGo(${SF.step + 1})">Next <i class="fa-solid fa-arrow-right"></i></button>` : ''}
      </div>
    </section></div>`;
  if (ae != null) { const a = document.getElementById('sf-ask'); if (a) { a.value = ae; a.focus(); } }
}
async function sfAsk() {
  const ta = document.getElementById('sf-ask'), text = ta ? ta.value.trim() : '';
  if (!text) { showToast('Write the question first', true); return; }
  const c = activeClient; if (!c) return;
  const su = sfSetup();
  const qs = (su.questions || []).concat([{ at: new Date().toISOString(), from: me.id, from_name: me.name, text }]);
  await sfSaveSetup({ questions: qs });
  try { const r = await sfInvoke('notify-handoff', { action: 'question', client_id: c.id, text }); showToast(r && r.ok ? `Sent to ${r.to}` : 'Saved, but the email failed: ' + ((r && r.error) || ''), !(r && r.ok), !!(r && r.ok)); }
  catch (e) { showToast('Saved, but the email failed: ' + e.message, true); }
  if (ta) ta.value = '';
  sfRenderGuide();
}
async function sfBuild() {
  sfClose();
  if (typeof showPTab === 'function') showPTab(1);
  if (typeof generatePackage === 'function') {
    try { await generatePackage(); } catch (e) { showToast('Build failed: ' + e.message, true); }
  }
}
async function sfFinish() {
  await sfSaveSetup({ strat: { done_at: new Date().toISOString(), done_by: me.id } });
  showToast('Setup finished. The platform takes it from here.', false, true);
  sfClose();
}

// ════════════════════════════════════════════════════════════
//  3. SCHEDULE POSTS ON THE SITE (one click, no WordPress login)
// ════════════════════════════════════════════════════════════
async function schedulePostsOnSite() {
  const c = activeClient; if (!c || OFFLINE) return;
  if (SF.busy) return;
  if (!PK.audit) { showToast('Build the package first', true); return; }
  if (typeof assembleQA === 'function') {
    const q = assembleQA();
    if (q.blocking.length) { showToast(`Blocked: ${q.blocking.length} QA failure(s) must be fixed first. The campaign doc lists them.`, true); return; }
  }
  if (!c.wp_api_key) {
    showToast('This site has no connector yet. On our hosting it installs itself through Fortified 44i (SiteVitals); otherwise download the deploy file and import it once.', true); return;
  }
  const pkg = buildDeployPackage();
  const content = (pkg.content || []).filter(x => x.approved);
  const later = content.filter(x => x.status === 'schedule'), now = content.filter(x => x.status === 'publish');
  const fixes = (pkg.seo_meta || []).length + (pkg.schema || []).length + (pkg.og_tags || []).length;
  if (!content.length && !fixes) { showToast('Nothing approved to send yet. Approve content on the Content tab first.', true); return; }
  sfStyles();
  const o = sfOpenShell(); SF.mode = 'push';
  const site = String(c.url || '').replace(/^https?:\/\//, '');
  o.innerHTML = `<div class="sf-box" style="grid-template-columns:1fr;max-width:640px;height:auto;align-self:center" role="dialog" aria-modal="true" aria-label="Schedule posts">
    <section class="sf-main"><div class="sf-top"><b style="flex:1;font-size:15px"><i class="fa-solid fa-paper-plane" style="color:#629AD0"></i> Schedule posts on ${esc(site)}</b><button class="sf-x" onclick="sfClose()" aria-label="Close"><i class="fa-solid fa-xmark"></i></button></div>
    <div class="sf-body" id="sf-push-body">
      <ul class="sf-list">
        ${later.slice(0, 10).map(x => `<li><i class="fa-regular fa-calendar" style="color:#629AD0;margin-top:3px"></i>${esc(x.title)}<em>${esc(sfFmtLong(x.schedule))}</em></li>`).join('')}
        ${later.length > 10 ? `<li><em style="margin-left:0">+${later.length - 10} more scheduled</em></li>` : ''}
        ${now.map(x => `<li><i class="fa-solid fa-bolt" style="color:#E89923;margin-top:3px"></i>${esc(x.title)}<em>publishes now</em></li>`).join('')}
      </ul>
      <p class="sf-why" style="font-size:13.5px">${later.length} piece${later.length === 1 ? '' : 's'} scheduled on ${later.length === 1 ? 'its date' : 'their dates'}${now.length ? `, ${now.length} published now (landing pages)` : ''}${fixes ? `, plus ${fixes} SEO fix${fixes === 1 ? '' : 'es'} (titles, descriptions, schema)` : ''}. Same as Import &amp; apply in WordPress. No design changes. Pieces already on the site are updated, not duplicated.</p>
    </div>
    <div class="sf-foot"><button class="sf-btn ghost" onclick="sfClose()">Cancel</button><span class="sf-missing"></span><button class="sf-btn" id="sf-push-go" onclick="sfPushGo()"><i class="fa-solid fa-paper-plane"></i> Send to the site</button></div></section></div>`;
  SF.pushPkg = pkg;
}
async function sfPushGo() {
  const c = activeClient, pkg = SF.pushPkg; if (!c || !pkg || SF.busy) return;
  SF.busy = true;
  const b = document.getElementById('sf-push-go'); if (b) { b.disabled = true; b.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Sending (up to 2 minutes)'; }
  const body = document.getElementById('sf-push-body');
  try {
    const r = await sfInvoke('publish-wp', { client_id: c.id, package: pkg });
    const sched = (r.applied || []).filter(x => /^Scheduled "/.test(x));
    if (body) body.innerHTML = `${sfRow('ok', `Sent. ${r.scheduled} scheduled, ${r.published} published now, ${(r.applied || []).length} changes applied.`, 'Posts publish themselves on their dates. You\'ll see each one go live in the platform.', '')}
      ${sched.length ? `<ul class="sf-list sf-res" style="margin-top:12px">${sched.slice(0, 12).map(x => `<li>${esc(x.replace(/^Scheduled /, ''))}</li>`).join('')}</ul>` : ''}
      ${(r.skipped || []).length ? `<b style="font-size:13px">Skipped</b><ul class="sf-list sf-res">${r.skipped.slice(0, 10).map(x => `<li class="sk">${esc(x)}</li>`).join('')}</ul>` : ''}
      ${(r.manual || []).length ? `<div class="sf-hint">${r.manual.length} item${r.manual.length === 1 ? '' : 's'} still need a person (Business Profile posts, design fixes). They're on the Fixes &amp; Deploy tab.</div>` : ''}`;
    const f = document.querySelector('#sf-ov .sf-foot'); if (f) f.innerHTML = '<span class="sf-missing"></span><button class="sf-btn" onclick="sfClose()">Done</button>';
    showToast(`Sent to the site: ${r.scheduled} scheduled`, false, true);
    if (c.pkg_status !== 'deployed' && PK.package_id) { try { await sb.from('packages').update({ status: 'deployed' }).eq('id', PK.package_id); c.pkg_status = 'deployed'; } catch (_) {} }
  } catch (e) {
    if (body) body.innerHTML = sfRow('bad', 'Not sent', esc(e.message), '');
    const f = document.querySelector('#sf-ov .sf-foot'); if (f) f.innerHTML = '<span class="sf-missing"></span><button class="sf-btn ghost" onclick="sfClose()">Close</button>';
  } finally {
    SF.busy = false; SF.pushPkg = null;
    sfLoadLastPush();
  }
}

// ════════════════════════════════════════════════════════════
//  4. SETUP BANNER on the client page
// ════════════════════════════════════════════════════════════
function sfRenderBanner() {
  const el = document.getElementById('setup-banner'); if (!el) return;
  const c = activeClient;
  if (!c || OFFLINE || typeof me === 'undefined' || !me) { el.innerHTML = ''; return; }
  sfStyles();
  const su = (c.setup && typeof c.setup === 'object') ? c.setup : {};
  const am = su.am || {}, st = su.strat || {};
  const legacy = !am.started_at && !am.done_at && (c.created_at || 0) < Date.parse('2026-12-09T00:00:00Z');
  const lp = SF.lastPush && SF.lastPushFor === c.id ? SF.lastPush : null;
  const schedBtn = c.wp_api_key ? `<button class="sf-mini" onclick="schedulePostsOnSite()"><i class="fa-solid fa-paper-plane"></i> Schedule posts</button>` : '';
  const last = lp ? `<span>${lp.ok ? `Last sent to the site ${esc(sfFmtLong(lp.pushed_at))}` : `Last send failed ${esc(sfFmtLong(lp.pushed_at))}`}</span>` : '';
  let html = '';
  if (legacy) {
    html = `<div class="sfb"><i class="fa-solid fa-list-check big"></i><div><b>Setup</b><br><span>This client predates the setup wizard.</span></div><div class="sp"></div>
      ${last}<button class="sf-mini" onclick="openIntakeWizard()">Client intake</button><button class="sf-mini" onclick="openGuide()">Guided setup</button>${schedBtn}</div>`;
  } else if (!am.done_at) {
    const si = Math.min(SF_AM_STEPS.length - 1, Number(am.step || 0));
    const done = SF_AM_STEPS.filter(x => sfSectionDone(x)).length;
    html = `<div class="sfb todo"><i class="fa-solid fa-headset big"></i><div><b>Client intake: ${am.started_at ? `on "${esc(SF_AM_STEPS[si].title)}", ${done} of ${SF_AM_STEPS.length - 1} sections done` : 'not started'}</b><br><span>${am.started_at ? 'Started ' + esc(sfFmtLong(am.started_at)) + (sfUserName(am.started_by) ? ' by ' + esc(sfUserName(am.started_by)) : '') : 'Not started'}. The account manager fills this in on the client call, then hands off.</span></div><div class="sp"></div>
      ${sfIsAM() ? `<button class="sf-btn" onclick="openIntakeWizard()">${am.started_at ? 'Continue' : 'Start'} the intake <i class="fa-solid fa-arrow-right"></i></button>` : `<button class="sf-mini" onclick="openIntakeWizard()">View the intake</button><button class="sf-mini" onclick="openGuide()">Guided setup</button>`}</div>`;
  } else if (!st.done_at) {
    const n = (st.step != null ? Number(st.step) : 0) + 1;
    html = `<div class="sfb todo"><i class="fa-solid fa-handshake big"></i><div><b>Handed off by ${esc(am.done_by_name || 'the account manager')} ${esc(sfFmtLong(am.done_at))}${su.handoff && su.handoff.to_name ? ' to ' + esc(su.handoff.to_name) : ''}</b><br><span>${st.opened_at ? `Guided setup: step ${n} of ${SF_ST_STEPS.length}` : 'The strategist hasn\'t opened the guided setup yet.'}</span></div><div class="sp"></div>
      ${last}<button class="sf-mini" onclick="openIntakeWizard()">Intake</button>${sfIsStrat() ? `<button class="sf-btn" onclick="openGuide()">${st.opened_at ? 'Continue' : 'Start'} guided setup <i class="fa-solid fa-arrow-right"></i></button>` : `<button class="sf-mini" onclick="openGuide()">Guided setup</button>`}</div>`;
  } else {
    html = `<div class="sfb"><i class="fa-solid fa-circle-check big" style="color:#6FB56A"></i><div><b>Setup complete</b><br><span>Intake by ${esc(am.done_by_name || '')}, finished ${esc(sfFmtLong(st.done_at))}.</span></div><div class="sp"></div>
      ${last}<button class="sf-mini" onclick="openIntakeWizard()">Intake</button><button class="sf-mini" onclick="openGuide()">Guided setup</button>${schedBtn}</div>`;
  }
  el.innerHTML = html;
  if (!SF.lastPushFor || SF.lastPushFor !== c.id) { SF.lastPushFor = c.id; SF.lastPush = null; sfLoadLastPush(); }
}
