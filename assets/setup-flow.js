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
const SF_VERSION = '5.60.0';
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
const SF_ACCESS = [['have', 'Already set up for 44i'], ['requested', 'Invite on its way'], ['none', 'Don\'t have one yet']];

// ── the account-manager wizard: sections (top stepper) made of small screens ──
// One or two questions per screen, then Next. Everything on the form is
// written so the client can read it over a screen share ("you" = the
// client's business). The account manager's private notes are in the Call
// coach (press C twice), never on the form.
const SF_AM_STEPS = [
  { id: 'start', title: 'Before you start', icon: 'fa-flag-checkered', screens: [
    { q: 'Let\'s get you *set up*', why: 'This takes about 20 minutes. We\'ll cover your business, your goals, and what you want to show up for on Google. Everything saves as we go.',
      ask: 'First, a quick check that we have your plan right.', req: [], body: () => sfScrClient() },
    { q: 'Who\'s our main *contact*?', ask: 'Who\'s the best person for us to work with day to day?', req: ['contact_name'],
      body: () => sfGrid(sfIn('contact_name', 'Name', { req: true, ph: 'e.g. Dana Miller' }) + sfIn('contact_role', 'Role', { ph: 'Owner, office manager, marketing lead' })) },
    { q: 'How do we *reach* you?', ask: 'The best email and phone number for quick questions and approvals.', req: [],
      body: () => sfGrid(sfIn('contact_email', 'Email', { ph: 'dana@business.com', type: 'email' }) + sfIn('contact_phone', 'Direct phone', { ph: '(605) 555-0134' })) },
  ] },
  { id: 'basics', title: 'Business basics', icon: 'fa-address-card', screens: [
    { q: 'What *phone number* should customers call?', why: 'Your phone, address and hours need to match Google and every directory exactly. Small differences can cost you rankings.',
      ask: 'Is this the same number that\'s on your Google listing?', req: ['phone'],
      body: () => sfGrid(sfIn('phone', 'Phone number', { req: true, ph: '(605) 555-0134', hint: 'Exactly as it appears on Google.' }) + sfIn('email', 'Public email (optional)', { ph: 'office@business.com' })) },
    { q: 'What\'s the *address* customers see?', ask: 'Include a suite or unit number if you have one.', req: ['street', 'city', 'state', 'zip'], body: () => sfScrAddress() },
    { q: 'What are your *hours*?', ask: 'Include days you\'re closed and any late nights.', req: ['hours'],
      body: () => sfGrid(sfIn('hours', 'Hours', { req: true, wide: true, ph: 'Mon-Fri 8am-5pm, Sat 9am-noon, closed Sunday' })) },
  ] },
  { id: 'business', title: 'What you do', icon: 'fa-briefcase', screens: [
    { q: 'How would you *describe* your business?', why: 'Everything we write starts here. Specific beats general: "emergency furnace repair" says more than "HVAC".',
      ask: 'A couple of sentences, the way you\'d explain it to a new customer.', req: ['description'], body: () => sfScrDescription() },
    { q: 'What\'s your *Google category*?', ask: 'It\'s on your Google Business Profile. Not sure? Pick the closest match to your main service.', req: ['category_primary'],
      body: () => sfGrid(sfCategoryField() + sfIn('year_established', 'Year established (optional)', { ph: '2016' })) },
    { q: 'What *services* do you offer?', ask: 'Put the ones you want more of at the top.', req: ['services'],
      body: () => sfGrid(sfIn('services', 'Services', { req: true, area: true, rows: 5, wide: true, ph: 'One per line, most important first' })) },
    { q: '*Where* do you work?', ask: 'The towns or areas you serve. Anywhere you\'d rather not take work from? Add it as "not: …" on its own line.', req: ['service_areas'],
      body: () => sfGrid(sfIn('service_areas', 'Areas you serve', { req: true, area: true, rows: 4, wide: true, ph: 'Cities, counties or ZIPs, one per line' })) },
  ] },
  { id: 'goals', title: 'Goals', icon: 'fa-bullseye', screens: [
    { q: 'What do you want *most*?', why: 'We build your whole campaign around this.',
      ask: 'If we could only improve one thing, what would you want more of?', req: ['goal_primary'], auto: 'goal_primary',
      body: () => sfCards('goal_primary', SF_GOALS, true) },
    { q: 'What does success look like in *90 days*?', ask: 'Three months from now, if this is going really well, what\'s different? Numbers are great if you have them.', req: ['success_90d'],
      body: () => sfGrid(sfIn('success_90d', 'In your words', { req: true, area: true, wide: true, ph: 'e.g. 10 more furnace calls a week before winter' })) },
    { q: 'Who is your *best customer*?', ask: 'The kind of customer you\'d love more of, and the services you most want to grow.', req: [],
      body: () => sfGrid(sfIn('ideal_customer', 'Best customer', { area: true, wide: true, ph: 'e.g. homeowners with older homes, property managers' }) + sfIn('priority_services', 'Services to grow most', { area: true, wide: true, ph: 'Your most profitable or most wanted' })) },
    { q: 'Any busy or slow *seasons*?', ask: 'We plan content to go live before your busy season, when people start searching.', req: [],
      body: () => sfGrid(sfIn('seasonality', 'Seasons', { area: true, wide: true, ph: 'e.g. slow Jan-Feb, slammed in May' }) + sfIn('goal_detail', 'Anything else coming up?', { area: true, wide: true, ph: 'A new location, a service launch, a target number…' })) },
  ] },
  { id: 'keywords', title: 'Searches to win', icon: 'fa-magnifying-glass', screens: [
    { q: 'What would a customer *type into Google*?', why: 'Every blog, page and Google post we write aims to win these searches first. A service plus a town works best.',
      ask: 'Think like a customer who needs you. What would you search for, and where?', req: ['kw_min3'], body: () => sfScrKeywords() },
    { q: 'Any *specific pages* you want?', ask: 'A service or a town you\'d like its own page for. Optional: we plan the rest from our research.', req: [],
      body: () => sfGrid(sfIn('landing_targets', 'Pages (optional)', { area: true, wide: true, rows: 4, ph: 'One per line, e.g. Furnace Repair Sioux Falls, SD' })) },
  ] },
  { id: 'competitors', title: 'Competitors and credibility', icon: 'fa-trophy', screens: [
    { q: 'Who are your *competitors*?', why: 'We compare your business against these first: rankings, reviews and Google profile.',
      ask: 'Who do you lose jobs to? Who shows up above you on Google? Even one helps.', req: ['competitors'],
      body: () => sfGrid(sfIn('competitors', 'Competitors', { req: true, area: true, rows: 4, wide: true, ph: 'One per line: a business name or website' })) },
    { q: 'Who is the *face* of the business?', ask: 'The owner, or the person customers know by name. Google trusts businesses with a real expert behind them.', req: [],
      body: () => sfGrid(sfIn('owner', 'Owner or public face', { ph: 'Name, title' }) + sfIn('license', 'License number (if any)', {})) },
    { q: 'What makes you *credible*?', ask: 'Licenses, certifications, awards, memberships. We only mention what\'s real.', req: [],
      body: () => sfGrid(sfIn('credentials', 'Credentials and awards', { area: true, wide: true, ph: 'Licenses, certifications, awards, years in business' }) + sfIn('associations', 'Associations and memberships', { area: true, wide: true, ph: 'Chamber, trade groups, BBB' })) },
  ] },
  { id: 'voice', title: 'Voice and approvals', icon: 'fa-comments', screens: [
    { q: 'How should your content *sound*?', why: 'So everything we write sounds like you.',
      ask: 'Pick the one closest to how you talk to customers.', req: ['voice'], auto: 'voice',
      body: () => sfCards('voice', SF_VOICES, false) },
    { q: 'Anything to *always* say, or *never* say?', ask: 'Things like free estimates or 24/7 service. And anything you never want promised or mentioned.', req: [],
      body: () => sfGrid(sfIn('must_mention', 'Always mention', { area: true, wide: true, ph: 'e.g. family-owned, 24/7 emergency service, free estimates' }) + sfIn('avoid', 'Never say or promise', { area: true, wide: true, ph: 'e.g. no prices, don\'t name competitors, never say "cheapest"' })) },
    { q: 'Who *approves* content?', ask: 'The person who should see new content before it goes live.', req: ['approver_name'],
      body: () => sfGrid(sfIn('approver_name', 'Name', { req: true }) + sfIn('approver_email', 'Email', { type: 'email', ph: 'name@business.com' })) },
    { q: 'How would you like to *approve*?', ask: 'Most people review the first month, then let us run with it.', req: ['approval_pref'], auto: 'approval_pref',
      body: () => sfCards('approval_pref', SF_APPROVALS, false) },
  ] },
  { id: 'access', title: 'Access', icon: 'fa-key', screens: [
    { q: 'What is your *website* built on?', why: 'With access we can publish new content, verify your site with Google, and report results.',
      ask: 'And who takes care of it today?', req: ['site_platform'], body: () => sfScrPlatform() },
    { q: 'Can we manage your *Business Profile*?', ask: 'Adding us as a manager lets us post updates and photos for you. The steps are below.', req: ['access_gbp'], body: () => sfScrGbp() },
    { q: '*Search Console* and Analytics?', ask: 'These show which searches find you and what visitors do. Not sure? That\'s fine, we\'ll check.', req: [],
      body: () => `<div style="display:flex;flex-direction:column;gap:14px"><div class="sf-f w"><label>Google Search Console</label>${sfCards('access_gsc', SF_ACCESS, false)}</div>
        <div class="sf-f w"><label>Google Analytics (GA4)</label>${sfCards('access_ga4', SF_ACCESS, false)}</div></div>
        <div style="margin-top:14px">${sfGrid(sfIn('access_notes', 'Anything we should know about access? (optional)', { area: true, wide: true, ph: 'e.g. a previous agency set these up' }))}</div>` },
  ] },
  { id: 'handoff', title: 'Review and hand off', icon: 'fa-handshake', screens: [
    { q: 'Anything *missing*?', why: 'A quick look before your strategist takes over. Click any section to fill in a gap.',
      ask: 'Next, your strategist reviews all of this, builds your plan, and sends the first content for approval.', req: [], body: () => sfScrReview() },
    { q: 'Meet your *strategist*', ask: '', req: [], body: () => sfScrHandoff() },
  ] },
];
const SF_APPROVALS = [
  ['trust', 'Our team approves', 'Content goes live on schedule. You see all of it in your monthly report.'],
  ['first_month', 'You review month 1, then we take it', 'Most popular. You get comfortable, then we get out of your way.'],
  ['every_piece', 'You review every piece', 'Posts wait for your sign-off, so things move a little slower.'],
];

// ── the strategist's guided setup ──────────────────────────────────────────
const SF_ST_STEPS = [
  { id: 'read', title: '*Read* the handoff', icon: 'fa-envelope-open' },
  { id: 'facts', title: '*Check* the business facts', icon: 'fa-address-card' },
  { id: 'connect', title: '*Connect* the site and Google', icon: 'fa-plug' },
  { id: 'build', title: '*Build* the plan', icon: 'fa-wand-magic-sparkles' },
  { id: 'plan', title: '*Review* the plan', icon: 'fa-route' },
  { id: 'content', title: '*Approve* month-1 content', icon: 'fa-file-pen' },
  { id: 'calendar', title: '*Check* the dates', icon: 'fa-calendar-days' },
  { id: 'publish', title: '*Schedule* posts on the site', icon: 'fa-paper-plane' },
  { id: 'done', title: '*Finish*', icon: 'fa-flag-checkered' },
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
  contact_name: 'contact name', phone: 'phone', street: 'street address', city: 'city', state: 'state', zip: 'ZIP', hours: 'hours',
  description: 'business description', category_primary: 'primary Google category', services: 'services', service_areas: 'service areas',
  goal_primary: 'main goal', success_90d: 'what success looks like', competitors: 'at least one competitor',
  voice: 'voice', approver_name: 'who approves content', approval_pref: 'how you\'d like to approve', site_platform: 'website platform', access_gbp: 'Business Profile access',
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
  else if (typeof alKeywordsSoon === 'function') alKeywordsSoon(c);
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
// ── look: 44idigital.com (bright canvas, navy ink, blue + mint, pills) ──────
function sfStyles() {
  if (document.getElementById('sf-css')) return;
  const s = document.createElement('style'); s.id = 'sf-css';
  s.textContent = `
  .sf-ov{--w-bg:#F6F6F8;--w-card:#FFFFFF;--w-ink:#2C4863;--w-soft:#51708D;--w-quiet:#8499AB;--w-rule:#E6E8EC;--w-input:#D8D4CC;
    --w-blue:#629AD0;--w-blue-h:#4F88BF;--w-blue-t:#EAF2FA;--w-mint:#A2D29C;--w-mint-d:#4E9A46;--w-mint-t:#EAF5E8;--w-warn:#B7791F;--w-warn-t:#FDF4E3;--w-red:#C0392B;
    --w-sh-sm:0 1px 0 rgba(44,72,99,.04),0 4px 14px -4px rgba(44,72,99,.12);--w-sh:0 1px 0 rgba(44,72,99,.04),0 12px 32px -8px rgba(44,72,99,.14);--w-sh-lg:0 2px 0 rgba(44,72,99,.04),0 32px 64px -16px rgba(44,72,99,.22);
    --w-ease:cubic-bezier(.2,.7,.2,1);
    position:fixed;inset:0;z-index:900;font-family:'Manrope',system-ui,sans-serif;color:var(--w-ink);-webkit-font-smoothing:antialiased}
  body[data-theme="dark"] .sf-ov{--w-bg:#060C18;--w-card:#101828;--w-ink:#E6EDF5;--w-soft:#AFC0D1;--w-quiet:#7F93A8;--w-rule:rgba(255,255,255,.10);--w-input:rgba(255,255,255,.18);
    --w-blue-t:rgba(98,154,208,.16);--w-mint-t:rgba(162,210,156,.14);--w-warn-t:rgba(232,153,35,.14);--w-sh-sm:0 4px 14px -4px rgba(0,0,0,.4);--w-sh:0 12px 32px -8px rgba(0,0,0,.45);--w-sh-lg:0 32px 64px -16px rgba(0,0,0,.55)}
  .sf-ov.sf-modal{background:rgba(15,27,40,.45);display:flex;align-items:center;justify-content:center;padding:24px;backdrop-filter:blur(3px);animation:sfFade .2s var(--w-ease)}
  /* full-screen app */
  .sf-app{position:absolute;inset:0;background:var(--w-bg);display:flex;flex-direction:column;overflow:hidden;animation:sfAppIn .32s var(--w-ease)}
  .sf-app.closing{animation:sfAppOut .2s var(--w-ease) forwards}
  .sf-app::before,.sf-app::after{content:"";position:absolute;border-radius:50%;filter:blur(70px);opacity:.55;pointer-events:none;z-index:0}
  .sf-app::before{width:520px;height:520px;background:radial-gradient(circle,rgba(98,154,208,.28),transparent 70%);top:-180px;right:-120px}
  .sf-app::after{width:460px;height:460px;background:radial-gradient(circle,rgba(162,210,156,.26),transparent 70%);bottom:-200px;left:-140px}
  .sf-bar{position:relative;z-index:3;display:flex;align-items:center;gap:18px;padding:12px 28px;background:color-mix(in srgb,var(--w-card) 88%,transparent);backdrop-filter:blur(12px);border-bottom:1px solid var(--w-rule)}
  .sf-brand{display:flex;align-items:center;gap:12px;min-width:0;flex:0 1 260px}
  .sf-brand img{height:30px;width:auto;flex:none} .sf-brand .rev{display:none}
  body[data-theme="dark"] .sf-brand .pos{display:none} body[data-theme="dark"] .sf-brand .rev{display:block}
  .sf-brand div{min-width:0;border-left:1px solid var(--w-rule);padding-left:12px}
  .sf-brand small{display:block;font-size:10.5px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--w-blue)}
  .sf-brand b{display:block;font-size:14px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .sf-steps{flex:1;display:flex;align-items:center;justify-content:center;gap:0;min-width:0}
  .sf-dot{position:relative;border:0;background:none;padding:0;display:flex;align-items:center;cursor:pointer;color:var(--w-quiet);font:inherit}
  .sf-dot .d{width:28px;height:28px;border-radius:999px;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:800;border:2px solid var(--w-rule);background:var(--w-card);transition:all .35s var(--w-ease);flex:none}
  .sf-dot .l{max-width:0;overflow:hidden;white-space:nowrap;font-size:12.5px;font-weight:700;opacity:0;transition:max-width .45s var(--w-ease),opacity .3s,margin .45s var(--w-ease);margin-left:0}
  .sf-dot:hover .d{border-color:var(--w-blue);color:var(--w-blue)}
  .sf-dot.done .d{background:var(--w-mint);border-color:var(--w-mint);color:#1B3145}
  .sf-dot.warn .d{background:var(--w-warn-t);border-color:#F4C26B;color:var(--w-warn)}
  .sf-dot.on{color:var(--w-ink)} .sf-dot.on .d{background:var(--w-blue);border-color:var(--w-blue);color:#fff;box-shadow:0 0 0 6px rgba(98,154,208,.18)}
  .sf-dot.on .l{max-width:220px;opacity:1;margin-left:9px}
  .sf-dot.pop .d{animation:sfPop .5s var(--w-ease)}
  .sf-line{flex:0 1 34px;min-width:10px;height:2px;background:var(--w-rule);margin:0 6px;border-radius:2px;position:relative;overflow:hidden}
  .sf-line i{position:absolute;inset:0;background:var(--w-mint);transform:scaleX(0);transform-origin:left;transition:transform .5s var(--w-ease)}
  .sf-line.done i{transform:scaleX(1)}
  .sf-tools{display:flex;align-items:center;gap:8px;flex:0 1 auto;justify-content:flex-end}
  .sf-save{font-size:12px;color:var(--w-quiet);white-space:nowrap;transition:opacity .3s}
  .sf-tog{border:1.5px solid var(--w-rule);background:var(--w-card);color:var(--w-ink);border-radius:999px;padding:7px 13px;font:inherit;font-size:12.5px;font-weight:700;display:inline-flex;gap:7px;align-items:center;white-space:nowrap;cursor:pointer;transition:all .2s var(--w-ease)}
  .sf-tog:hover{border-color:var(--w-blue)} .sf-tog.on{background:var(--w-ink);border-color:var(--w-ink);color:var(--w-card)}
  .sf-tog.coach{border-color:var(--w-blue);color:var(--w-blue)} .sf-tog.coach.on{background:var(--w-mint);border-color:var(--w-mint);color:#1B3145}
  .sf-x{border:0;background:transparent;color:var(--w-soft);width:38px;height:38px;border-radius:999px;font-size:17px;cursor:pointer;transition:background .2s,transform .2s}
  .sf-x:hover{background:var(--w-blue-t);color:var(--w-ink);transform:rotate(90deg)}
  .sf-progline{position:relative;z-index:3;height:3px;background:transparent}
  .sf-progline i{display:block;height:100%;width:0;background:linear-gradient(90deg,var(--w-blue),var(--w-mint));border-radius:0 3px 3px 0;transition:width .6s var(--w-ease)}
  .sf-stage{position:relative;z-index:1;flex:1;overflow:auto;scroll-behavior:smooth}
  .sf-pane{max-width:1180px;margin:0 auto;padding:44px 40px 48px;display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:48px;align-items:start}
  .sf-pane.solo{grid-template-columns:minmax(0,1fr);max-width:820px}
  .sf-main2{min-width:0}
  .sf-eyebrow,.sf-sec{display:flex;gap:8px;align-items:center;font-size:12px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--w-blue);margin:0 0 14px}
  .sf-sec span,.sf-eyebrow span{color:var(--w-quiet)}
  .sf-h{font-family:inherit;font-size:44px;line-height:1.06;letter-spacing:-.02em;font-weight:500;margin:0 0 14px;color:var(--w-ink);text-transform:none;border:0;padding:0}
  .sf-h strong{font-weight:800;position:relative;white-space:nowrap;z-index:0}
  .sf-h strong::after{content:"";position:absolute;left:-4px;right:-6px;bottom:.06em;height:.26em;background:var(--w-mint);z-index:-1;transform:skewX(-12deg) scaleX(0);transform-origin:left;animation:sfHl .7s .25s var(--w-ease) forwards;border-radius:2px}
  .sf-why{color:var(--w-soft);font-size:17px;line-height:1.55;margin:0 0 22px;max-width:640px}
  .sf-ask{display:flex;gap:14px;align-items:flex-start;background:var(--w-card);border-radius:18px;padding:14px 18px;margin:0 0 22px;box-shadow:var(--w-sh-sm)}
  .sf-h + .sf-ask,.sf-h + .sf-card-main{margin-top:12px}
  .sf-ask .ic{width:34px;height:34px;border-radius:999px;background:var(--w-blue-t);color:var(--w-blue);display:flex;align-items:center;justify-content:center;flex:none}
  .sf-ask b{display:block;font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:var(--w-blue);margin:1px 0 3px}
  .sf-ask div div{font-size:15.5px;color:var(--w-ink);font-weight:600;line-height:1.45}
  .sf-card-main{background:var(--w-card);border-radius:24px;padding:28px;box-shadow:var(--w-sh)}
  /* fields */
  .sf-grid{display:grid;grid-template-columns:1fr 1fr;gap:18px 20px}
  .sf-f{display:flex;flex-direction:column;gap:7px} .sf-f.w{grid-column:1/-1}
  .sf-f label{font-size:14px;font-weight:700;color:var(--w-ink)} .sf-f label .rq{color:#DC2626;margin-left:3px}
  .sf-f label small{font-weight:500;color:var(--w-quiet);margin-left:6px}
  .sf-f input,.sf-f textarea,.sf-f select,.sf-kw input{font:inherit;font-size:16px;padding:13px 15px;border:1px solid var(--w-input);border-radius:12px;background:var(--w-card);color:var(--w-ink);width:100%;box-sizing:border-box;transition:border-color .2s,box-shadow .2s,background .2s}
  .sf-f textarea{resize:vertical;line-height:1.5}
  .sf-f input::placeholder,.sf-f textarea::placeholder,.sf-kw input::placeholder{color:var(--w-quiet)}
  .sf-f input:focus,.sf-f textarea:focus,.sf-f select:focus,.sf-kw input:focus{outline:none;border-color:var(--w-blue);box-shadow:0 0 0 4px rgba(98,154,208,.18)}
  .sf-f .sf-hint,.sf-hint{font-size:13px;color:var(--w-quiet)}
  .sf-f .sf-sugg{font-size:12.5px;color:var(--w-warn);display:flex;gap:6px;align-items:center}
  .sf-f.miss input,.sf-f.miss textarea{border-color:#F4C26B}
  .sf-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:12px}
  .sf-nc-sm{grid-template-columns:repeat(auto-fill,minmax(130px,1fr))} .sf-nc-sm .sf-card{padding:12px 14px;min-height:52px;align-items:center;box-sizing:border-box}
  .sf-nc-chk{display:flex;gap:10px;align-items:flex-start;font-size:14px;font-weight:600;line-height:1.4;color:var(--w-ink);margin-top:14px;cursor:pointer} .sf-nc-chk input{flex:none;width:18px;height:18px;margin:1px 0 0;accent-color:var(--w-blue)}
  .sf-nc-go .s{display:none} @media (max-width:640px){.sf-nc-go .l{display:none}.sf-nc-go .s{display:inline}}
  .sf-nc-more{margin-top:20px;border-top:1px solid var(--w-rule);padding-top:16px} .sf-nc-more summary{cursor:pointer;font-weight:700;font-size:14px;color:var(--w-blue);display:flex;gap:8px;align-items:center;list-style:none} .sf-nc-more summary::-webkit-details-marker{display:none}
  .sf-app[data-mode=new] .sf-dot{pointer-events:none} .sf-app[data-mode=new] #sf-nc-go:disabled{opacity:.5;cursor:not-allowed}
  .sf-side .sf-nc-next li{padding:11px 0} .sf-side .sf-nc-next li i{color:var(--w-blue)}
  .sf-side .sf-nc-next li>div{flex-direction:column;gap:3px;align-items:flex-start} .sf-side .sf-nc-next li b{color:var(--w-ink);font-weight:700;font-size:13.5px;white-space:normal} .sf-side .sf-nc-next li span{font-weight:500;color:var(--w-soft);text-align:left;white-space:normal;line-height:1.45}
  .sf-card{position:relative;border:1.5px solid var(--w-rule);border-radius:16px;padding:16px 16px;background:var(--w-card);color:var(--w-ink);text-align:left;font:inherit;font-size:15px;font-weight:600;display:flex;gap:12px;align-items:flex-start;cursor:pointer;box-shadow:var(--w-sh-sm);transition:transform .18s var(--w-ease),border-color .2s,background .2s,box-shadow .2s}
  .sf-card:hover{transform:translateY(-2px);border-color:var(--w-blue);box-shadow:var(--w-sh)}
  .sf-card:active{transform:scale(.98)}
  .sf-card i{color:var(--w-blue);margin-top:3px;font-size:16px} .sf-card small{display:block;color:var(--w-soft);font-size:12.5px;font-weight:500;margin-top:4px;line-height:1.4}
  .sf-card.on{border-color:var(--w-blue);background:var(--w-blue-t)}
  .sf-card.on::after{content:"\\f00c";font-family:"Font Awesome 6 Free";font-weight:900;position:absolute;top:10px;right:10px;width:22px;height:22px;border-radius:999px;background:var(--w-blue);color:#fff;font-size:11px;display:flex;align-items:center;justify-content:center;animation:sfPop .45s var(--w-ease)}
  .sf-kw{display:grid;grid-template-columns:1fr 220px 40px;gap:10px;margin-bottom:10px}
  .sf-kw button{border:0;background:var(--w-bg);border-radius:12px;color:var(--w-quiet);cursor:pointer;transition:all .2s} .sf-kw button:hover{color:var(--w-red);background:#FDECEC}
  .sf-chips{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0 4px}
  .sf-chip{border:1.5px dashed var(--w-blue);background:none;color:var(--w-blue);border-radius:999px;padding:6px 12px;font:inherit;font-size:13px;font-weight:600;cursor:pointer;transition:all .2s var(--w-ease)}
  .sf-chip:hover{background:var(--w-blue-t);border-style:solid;transform:translateY(-1px)}
  /* buttons */
  .sf-btn{border:0;border-radius:999px;padding:13px 26px;font:inherit;font-weight:700;font-size:15px;background:var(--w-blue);color:#fff;display:inline-flex;gap:10px;align-items:center;cursor:pointer;box-shadow:0 2px 0 rgba(44,72,99,.25);transition:background .2s,transform .15s,box-shadow .2s,opacity .2s}
  .sf-btn:hover{background:var(--w-blue-h)} .sf-btn:hover .fa-arrow-right{transform:translateX(3px)} .sf-btn .fa-arrow-right{transition:transform .2s var(--w-ease)}
  .sf-btn:active{transform:translateY(1px);box-shadow:0 1px 0 rgba(44,72,99,.25)}
  .sf-btn:disabled{opacity:.45;cursor:not-allowed}
  .sf-btn.ghost{background:transparent;color:var(--w-ink);box-shadow:inset 0 0 0 2px var(--w-ink)} .sf-btn.ghost:hover{background:var(--w-blue-t)}
  .sf-btn.skip{background:transparent;color:var(--w-soft);box-shadow:inset 0 0 0 1.5px var(--w-rule)} .sf-btn.skip:hover{color:var(--w-ink);box-shadow:inset 0 0 0 1.5px var(--w-blue)}
  .sf-btn.navy{background:var(--w-ink);color:var(--w-card)} .sf-btn.mint{background:var(--w-mint);color:#1B3145}
  .sf-mini{border:0;border-radius:999px;padding:8px 15px;font:inherit;font-weight:700;font-size:13px;background:var(--w-card);color:var(--w-ink);box-shadow:inset 0 0 0 1.5px var(--w-rule);white-space:nowrap;cursor:pointer;display:inline-flex;gap:7px;align-items:center;transition:all .2s var(--w-ease)}
  .sf-mini:disabled{opacity:.5;cursor:default}
  .sf-mini:hover{background:var(--w-blue-t);box-shadow:inset 0 0 0 1.5px var(--w-blue)} .sf-mini.pri{background:var(--w-blue);color:#fff;box-shadow:0 2px 0 rgba(44,72,99,.2)} .sf-mini.pri:hover{background:var(--w-blue-h)}
  /* footer */
  .sf-foot{position:relative;z-index:3;display:flex;align-items:center;gap:12px;padding:14px 28px;background:color-mix(in srgb,var(--w-card) 90%,transparent);backdrop-filter:blur(12px);border-top:1px solid var(--w-rule)}
  .sf-foot .in{max-width:1160px;margin:0 auto;width:100%;display:flex;align-items:center;gap:12px;padding:0 12px}
  .sf-missing{flex:1;font-size:13.5px;color:var(--w-warn);display:flex;gap:7px;align-items:center}
  .sf-enter{font-size:12px;color:var(--w-quiet);white-space:nowrap} .sf-enter kbd{font:inherit;font-weight:700;border:1px solid var(--w-rule);border-bottom-width:2px;border-radius:6px;padding:1px 6px;background:var(--w-card);color:var(--w-soft)}
  /* side card */
  .sf-side{position:sticky;top:0;background:var(--w-card);border-radius:24px;padding:20px 20px 16px;box-shadow:var(--w-sh)}
  .sf-side h4{margin:0 0 2px;font-size:12px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--w-blue)}
  .sf-side .nm{font-size:18px;font-weight:800;margin:0 0 14px;line-height:1.25}
  .sf-side ul{list-style:none;margin:0;padding:0}
  .sf-side li{display:grid;grid-template-columns:16px 1fr;gap:9px;padding:7px 0;border-top:1px solid var(--w-rule);font-size:13px;align-items:start;transition:background .3s}
  .sf-side li>div{display:flex;gap:10px;justify-content:space-between;align-items:baseline;min-width:0}
  .sf-side li:first-child{border-top:0}
  .sf-side li i{margin-top:3px;font-size:12px;color:var(--w-rule)} .sf-side li.ok i{color:var(--w-mint-d)}
  .sf-side li b{font-size:12.5px;font-weight:600;color:var(--w-soft);white-space:nowrap}
  .sf-side li span{color:var(--w-ink);font-weight:700;text-align:right;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0} .sf-side li span.q{color:var(--w-quiet);font-weight:500}
  .sf-side li.cur{background:var(--w-blue-t);margin:0 -10px;padding-left:10px;padding-right:10px;border-radius:10px;border-top-color:transparent}
  .sf-side li.cur+li{border-top-color:transparent}
  .sf-side li.pop i{animation:sfPop .5s var(--w-ease)} .sf-side li.pop span{animation:sfFlash 1s var(--w-ease)}
  .sf-side .pct{display:flex;align-items:center;gap:10px;margin:14px 0 0;font-size:12px;color:var(--w-soft);font-weight:700}
  .sf-side .pct div{flex:1;height:6px;background:var(--w-bg);border-radius:99px;overflow:hidden} .sf-side .pct i{display:block;height:100%;background:var(--w-mint);border-radius:99px;transition:width .6s var(--w-ease)}
  /* shared bits used by the step bodies */
  .sf-sum{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px;margin:0 0 18px}
  .sf-sumc{background:var(--w-card);border:1px solid var(--w-rule);border-radius:16px;padding:14px 16px;transition:transform .2s var(--w-ease),box-shadow .2s}
  .sf-sumc:hover{transform:translateY(-2px);box-shadow:var(--w-sh-sm)}
  .sf-sumc h4{margin:0 0 6px;font-size:14px;display:flex;gap:8px;align-items:center}
  .sf-sumc p{margin:2px 0;font-size:13px;color:var(--w-soft)} .sf-sumc a{font-size:13px;font-weight:700;cursor:pointer;color:var(--w-blue)}
  .sf-mut{color:var(--w-quiet)} .sf-ok{color:var(--w-mint-d)} .sf-bad{color:var(--w-red)} .sf-wait{color:var(--w-warn)}
  .sf-chk{display:flex;flex-direction:column;gap:10px;margin:0 0 18px}
  .sf-row{display:flex;gap:14px;align-items:flex-start;background:var(--w-card);border:1px solid var(--w-rule);border-radius:16px;padding:14px 16px}
  .sf-row>i{font-size:18px;margin-top:2px;width:20px;text-align:center}
  .sf-row b{display:block;font-size:15px} .sf-row span{font-size:13.5px;color:var(--w-soft)}
  .sf-row .sf-act{margin-left:auto;display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end}
  @media (max-width:600px){.sf-row{flex-wrap:wrap}.sf-row>div:not(.sf-act){flex:1;min-width:0}.sf-row .sf-act{width:100%;margin-left:34px;justify-content:flex-start}}
  .sf-note{background:var(--w-blue-t);border-radius:16px;padding:14px 16px;margin:0 0 16px;font-size:14px;white-space:pre-wrap;color:var(--w-ink)}
  .sf-list{margin:0 0 16px;padding:0;list-style:none;background:var(--w-card);border:1px solid var(--w-rule);border-radius:16px;overflow:hidden}
  .sf-list li{display:flex;gap:10px;padding:11px 16px;border-top:1px solid var(--w-rule);font-size:14px}
  .sf-list li:first-child{border-top:0} .sf-list li em{margin-left:auto;font-style:normal;color:var(--w-quiet);white-space:nowrap}
  .sf-q{border-left:3px solid var(--w-blue);padding:6px 12px;margin:6px 0;font-size:14px}
  .sf-q small{color:var(--w-quiet);display:block}
  .sf-res li.sk{color:var(--w-red)}
  /* screen-share safe: nothing internal on the form */
  /* screen transitions */
  .sf-pane.out-fwd{animation:sfOutL .16s var(--w-ease) forwards} .sf-pane.out-back{animation:sfOutR .16s var(--w-ease) forwards}
  .sf-pane.in-fwd .sf-main2>*,.sf-pane.in-back .sf-main2>*{animation:sfUp .5s var(--w-ease) both}
  .sf-pane.in-fwd .sf-main2{animation:sfInR .42s var(--w-ease) both} .sf-pane.in-back .sf-main2{animation:sfInL .42s var(--w-ease) both}
  .sf-pane.in-fwd .sf-main2>*:nth-child(2),.sf-pane.in-back .sf-main2>*:nth-child(2){animation-delay:.04s}
  .sf-pane.in-fwd .sf-main2>*:nth-child(3),.sf-pane.in-back .sf-main2>*:nth-child(3){animation-delay:.09s}
  .sf-pane.in-fwd .sf-main2>*:nth-child(4),.sf-pane.in-back .sf-main2>*:nth-child(4){animation-delay:.14s}
  .sf-pane.in-fwd .sf-main2>*:nth-child(n+5),.sf-pane.in-back .sf-main2>*:nth-child(n+5){animation-delay:.19s}
  .sf-pane.still .sf-h strong::after{animation:none;transform:skewX(-12deg) scaleX(1)}
  .sf-pane.in-first .sf-main2>*{animation:sfUp .55s var(--w-ease) both} .sf-pane.in-first .sf-side{animation:sfUp .6s .12s var(--w-ease) both}
  .sf-pane.in-first .sf-main2>*:nth-child(2){animation-delay:.06s} .sf-pane.in-first .sf-main2>*:nth-child(3){animation-delay:.12s} .sf-pane.in-first .sf-main2>*:nth-child(n+4){animation-delay:.18s}
  @keyframes sfAppIn{from{opacity:0;transform:scale(.985)}to{opacity:1;transform:none}}
  @keyframes sfAppOut{to{opacity:0;transform:scale(.985)}}
  @keyframes sfFade{from{opacity:0}to{opacity:1}}
  @keyframes sfOutL{to{opacity:0;transform:translateX(-28px)}} @keyframes sfOutR{to{opacity:0;transform:translateX(28px)}}
  @keyframes sfInR{from{transform:translateX(34px)}to{transform:none}} @keyframes sfInL{from{transform:translateX(-34px)}to{transform:none}}
  @keyframes sfUp{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}
  @keyframes sfHl{to{transform:skewX(-12deg) scaleX(1)}}
  @keyframes sfPop{0%{transform:scale(.6)}55%{transform:scale(1.18)}100%{transform:scale(1)}}
  @keyframes sfFlash{0%{color:var(--w-mint-d)}100%{color:inherit}}
  @media (prefers-reduced-motion:reduce){.sf-ov *,.sf-ov *::before,.sf-ov *::after{animation:none!important;transition:none!important}.sf-h strong::after{transform:skewX(-12deg)}}
  @media (max-width:1100px){.sf-pane{grid-template-columns:minmax(0,1fr)}.sf-side{display:none}.sf-dot.on .l{display:none}}
  @media (max-width:760px){.sf-bar{padding:10px 14px;gap:10px}.sf-brand{flex:1}.sf-brand img{display:none!important}.sf-brand div{border:0;padding:0}.sf-steps{display:none}.sf-save,.sf-tog span{display:none}
    .sf-pane{padding:24px 16px 32px}.sf-h{font-size:30px}.sf-grid{grid-template-columns:1fr}.sf-kw{grid-template-columns:1fr 1fr 36px}.sf-card-main{padding:18px;border-radius:18px}.sf-foot{padding:10px 14px}.sf-foot .in{padding:0}.sf-enter,.sf-missing{display:none}.sf-foot .in{justify-content:space-between}.sf-btn{padding:12px 20px}}
  /* the push dialog (small modal) */
  .sf-box{background:var(--w-card);color:var(--w-ink);width:100%;max-width:640px;border-radius:24px;box-shadow:var(--w-sh-lg);display:flex;flex-direction:column;overflow:hidden;max-height:calc(100vh - 48px);animation:sfUp .35s var(--w-ease)}
  .sf-box .sf-top{display:flex;align-items:center;gap:12px;padding:18px 22px;border-bottom:1px solid var(--w-rule)}
  .sf-box .sf-body{padding:18px 22px;overflow:auto}
  .sf-box .sf-foot{padding:14px 22px;background:var(--w-card)}
  /* setup banner on the client page (console theme) */
  #setup-banner .sfb{display:flex;align-items:center;gap:14px;flex-wrap:wrap;background:var(--s-card);border:1px solid var(--s-border);border-radius:18px;padding:12px 16px;margin:0 0 14px;box-shadow:var(--shadow-sm);font-family:'Manrope',system-ui,sans-serif}
  #setup-banner .sfb.todo{border-color:#629AD0;background:var(--s-tint-blue)}
  #setup-banner .sfb i.big{font-size:20px;color:#629AD0}
  #setup-banner .sfb b{font-size:14.5px} #setup-banner .sfb span{font-size:13px;color:var(--s-mut)}
  #setup-banner .sfb .sp{flex:1}
  #setup-banner .sfkeys{font-size:12px;color:var(--s-mut)} #setup-banner .sfkeys small{opacity:.8}
  #setup-banner kbd{font:inherit;font-weight:700;font-size:11px;border:1px solid var(--s-border);border-bottom-width:2px;border-radius:5px;padding:0 5px;background:var(--s-card);color:var(--s-ink)}
  #setup-banner .sf-btn{border:0;border-radius:999px;padding:10px 20px;font:inherit;font-weight:700;font-size:14px;background:#629AD0;color:#fff;display:inline-flex;gap:8px;align-items:center;cursor:pointer;box-shadow:0 2px 0 rgba(44,72,99,.25)}
  #setup-banner .sf-mini{border:0;border-radius:999px;padding:8px 14px;font:inherit;font-weight:700;font-size:12.5px;background:var(--s-sunk);color:var(--s-ink);cursor:pointer}
  `;
  document.head.appendChild(s);
}
function sfClose() {
  if (SF.saveTimer) sfSaveNow();
  const o = document.getElementById('sf-ov');
  SF.mode = null;
  if (SF.coachWin) sfRenderCoach();
  document.removeEventListener('keydown', sfKey);
  if (o) {
    const app = o.querySelector('.sf-app');
    if (app && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) { app.classList.add('closing'); setTimeout(() => o.remove(), 190); }
    else o.remove();
  }
  // the Setup tab's Business Facts form reads the same intake: redraw it
  try { if (typeof renderBizFacts === 'function') renderBizFacts(); } catch (_) {}
  sfRenderBanner();
}
function sfKey(e) {
  if (e.key === 'Escape') { sfClose(); return; }
  // Press C twice (outside a text box) to open the Call coach. No button, so
  // nothing on a shared screen hints at it.
  if (SF.mode !== 'intake' || e.ctrlKey || e.metaKey || e.altKey || e.repeat || String(e.key).toLowerCase() !== 'c') return;
  const t = e.target, typing = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
  if (typing) { SF.lastC = 0; return; }
  const now = Date.now();
  if (SF.lastC && now - SF.lastC < 500) { SF.lastC = 0; e.preventDefault(); sfOpenCoach(); }
  else SF.lastC = now;
}
function sfOpenShell(modal) {
  sfStyles();
  let o = document.getElementById('sf-ov');
  if (!o) {
    o = document.createElement('div'); o.id = 'sf-ov'; o.className = 'sf-ov';
    o.addEventListener('mousedown', e => { if (e.target === o && o.classList.contains('sf-modal')) sfClose(); });
    document.body.appendChild(o);
    document.addEventListener('keydown', sfKey);
  }
  o.classList.toggle('sf-modal', !!modal);
  if (modal) o.innerHTML = '';
  return o;
}
// "*word*" in a heading = the bold word with the mint highlighter (site style)
const sfHl = t => esc(t).replace(/\*([^*]+)\*/g, '<strong>$1</strong>');
const sfPlain = t => String(t || '').replace(/\*/g, '');
const SF_LOGO = 'https://www.44idigital.com/assets/44i-digital-logo.svg', SF_LOGO_REV = 'https://www.44idigital.com/assets/44i-digital-logo-reverse.svg';
// The app frame (top bar, stepper, progress line, stage, footer) is built
// once per mode and then updated in place, so the stepper and the progress
// line animate between screens instead of being redrawn.
function sfApp(mode, kicker) {
  const o = sfOpenShell(false), c = activeClient || {};
  let app = o.querySelector('.sf-app');
  if (!app || app.dataset.mode !== mode) {
    o.innerHTML = `<div class="sf-app" data-mode="${mode}" role="dialog" aria-modal="true" aria-label="${esc(kicker)}">
      <div class="sf-bar">
        <div class="sf-brand"><img class="pos" src="${SF_LOGO}" alt="44i Digital" onerror="this.remove()"><img class="rev" src="${SF_LOGO_REV}" alt="" onerror="this.remove()">
          <div><small>${esc(kicker)}</small><b>${esc(c.name || c.url || '')}</b></div></div>
        <nav class="sf-steps" id="sf-steps" aria-label="Sections"></nav>
        <div class="sf-tools" id="sf-tools"></div>
      </div>
      <div class="sf-progline"><i id="sf-progline"></i></div>
      <div class="sf-stage" id="sf-stage"><div class="sf-pane" id="sf-pane"></div></div>
      <div class="sf-foot"><div class="in" id="sf-footin"></div></div>
    </div>`;
    app = o.querySelector('.sf-app');
    SF.firstPaint = true;
  }
  return app;
}
// steps: [{title, state:'done'|'warn'|'todo'}], cur: index
function sfPaintSteps(steps, cur) {
  const nav = document.getElementById('sf-steps'); if (!nav) return;
  if (nav.children.length !== steps.length * 2 - 1) {
    nav.innerHTML = steps.map((s, i) => `${i ? `<span class="sf-line"><i></i></span>` : ''}<button type="button" class="sf-dot" data-i="${i}" title="${esc(sfPlain(s.title))}" onclick="sfGo(${i})"><span class="d"></span><span class="l"></span></button>`).join('');
  }
  const dots = nav.querySelectorAll('.sf-dot'), lines = nav.querySelectorAll('.sf-line');
  const ready = nav.dataset.ready === '1';
  steps.forEach((s, i) => {
    const d = dots[i]; if (!d) return;
    const was = d.className;
    const cls = 'sf-dot' + (i === cur ? ' on' : s.state === 'done' ? ' done' : s.state === 'warn' ? ' warn' : '');
    if (was !== cls) {
      d.className = cls;
      // a section that just got finished pops (not on the first paint)
      if (ready && / done/.test(cls) && !/ done/.test(was)) { d.classList.add('pop'); setTimeout(() => d.classList.remove('pop'), 600); }
    }
    d.querySelector('.d').innerHTML = s.state === 'done' && i !== cur ? '<i class="fa-solid fa-check"></i>' : String(i + 1);
    d.querySelector('.l').textContent = sfPlain(s.title);
    if (i && lines[i - 1]) lines[i - 1].classList.toggle('done', steps[i - 1].state === 'done');
  });
  nav.dataset.ready = '1';
}
// swap the stage content with a slide; after() runs once the new content is in
function sfPaintPane(html, opts, after) {
  const pane = document.getElementById('sf-pane'); if (!pane) return;
  const dir = SF.anim, first = SF.firstPaint;
  SF.anim = null; SF.firstPaint = false;
  const put = () => {
    pane.className = 'sf-pane' + (opts && opts.solo ? ' solo' : '') + (first ? ' in-first' : dir ? ' in-' + dir : ' still');
    pane.innerHTML = html;
    const st = document.getElementById('sf-stage'); if (st && (dir || first)) st.scrollTop = 0;
    if (after) after(pane);
  };
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (dir && pane.innerHTML && !reduce) {
    pane.classList.add('out-' + dir);
    clearTimeout(SF.paneT); SF.paneT = setTimeout(put, 150);
  } else put();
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
  SF.mode = 'intake'; SF.sideReady = false; SF.sideFilled = {};
  SF.step = Math.max(0, Math.min(SF_AM_STEPS.length - 1, step != null ? step : Number(am.step || 0)));
  SF.sub = Math.max(0, Math.min(SF_AM_STEPS[SF.step].screens.length - 1, sub != null ? sub : (step != null ? 0 : Number(am.sub || 0))));
  if (!am.started_at) sfSaveSetup({ am: { started_at: new Date().toISOString(), started_by: me.id, step: SF.step, sub: SF.sub } });
  sfRenderIntake();
}
function sfIntakeMove(step, sub) {
  if (SF.saveTimer) sfSaveNow();
  const from = SF_POS();
  SF.step = Math.max(0, Math.min(SF_AM_STEPS.length - 1, step));
  SF.sub = Math.max(0, Math.min(SF_AM_STEPS[SF.step].screens.length - 1, sub || 0));
  const su = sfSetup(); if (!su.am || !su.am.done_at) sfSaveSetup({ am: { step: SF.step, sub: SF.sub } });
  const to = SF_POS(); SF.anim = to > from ? 'fwd' : to < from ? 'back' : null;
  sfRenderIntake();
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
  if (SF.mode === 'new') return;   // the new-client screen comes before the intake
  if (SF.mode === 'intake') { sfIntakeMove(n, 0); return; }
  if (SF.saveTimer) sfSaveNow();
  const from = SF.step;
  SF.step = Math.max(0, Math.min(SF_ST_STEPS.length - 1, n));
  SF.anim = SF.step > from ? 'fwd' : SF.step < from ? 'back' : null;
  sfSaveSetup({ strat: { step: SF.step } }); sfRenderGuide();
}
function sfSectionDone(s) { return s.id !== 'handoff' && !sfReqMissing(s).length; }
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
    </div><div class="sf-hint">Looks right? Click Next to start.</div>`;
}
function sfScrAddress() {
  const sab = sfIv().no_storefront === 'yes';
  return sfGrid(`${sfIn('street', 'Street address', { req: !sab, ph: '769 W State Route 22', wide: true })}
    <div class="sf-f w"><label style="font-weight:500;display:flex;gap:8px;align-items:center"><input type="checkbox" style="width:auto" ${sab ? 'checked' : ''} onchange="sfSet('no_storefront',this.checked?'yes':'');sfRenderIntake()"> You go to your customers and don't show your address publicly</label></div>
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
  return `<div class="sf-hint" style="margin-bottom:8px">Left: what someone would type. Right: the town. Three or more is great. We'll add more from our research.</div>
    <div id="sf-kwrows">${sfKwRows()}</div>
    <div><button type="button" class="sf-mini" onclick="sfKwAdd()"><i class="fa-solid fa-plus"></i> Add another</button> <span class="sf-hint">${sfKwCount()} entered</span></div>
    ${ideas.length ? `<div class="sf-hint" style="margin-top:12px">Ideas from your services. Click to add:</div><div class="sf-chips">${ideas.map(x => `<button type="button" class="sf-chip" data-kw="${esc(x.kw)}" data-loc="${esc(x.loc)}" onclick="sfKwUse(this.dataset.kw,this.dataset.loc)"><i class="fa-solid fa-plus"></i> ${esc(x.kw)}${x.loc ? ' · ' + esc(x.loc) : ''}</button>`).join('')}</div>` : ''}`;
}
function sfScrPlatform() {
  const c = activeClient || {};
  const wp = !!(c.wp && c.wp_api_key);
  const plat = sfVal('site_platform') || (wp ? 'wordpress' : '');
  if (wp && !sfVal('site_platform')) setTimeout(() => sfSet('site_platform', 'wordpress'), 0);
  return `${wp ? sfRow('ok', 'WordPress, already connected', 'We can publish new content to your site for you. No logins needed.', '') + '<div style="height:12px"></div>' : ''}
    <div class="sf-cards">${SF_PLATFORMS.map(o => `<button type="button" class="sf-card${plat === o[0] ? ' on' : ''}" onclick="sfPick('site_platform','${o[0]}')"><div>${esc(o[1])}</div></button>`).join('')}</div>
    ${plat && plat !== 'wordpress' && plat !== 'fourge' ? '<div class="sf-hint" style="margin-top:8px">We\'ll add new content to your site for you, or send it to whoever manages it.</div>' : ''}
    ${plat === 'wordpress' && !wp ? '<div class="sf-hint" style="margin-top:8px">If we host your site, we connect it for you automatically.</div>' : ''}
    <div style="margin-top:14px">${sfGrid(sfIn('site_manager', 'Who takes care of your website? (optional)', { wide: true, ph: 'Us, or your web person (name, email)' }))}</div>`;
}
function sfScrGbp() {
  return `${sfCards('access_gbp', SF_ACCESS, false)}
    <div class="sf-note" style="margin-top:16px"><b>How to give us access</b>
Open your Business Profile, then Menu, Business Profile settings, Managers, Add. Enter yourdigitalgroup@gmail.com as a Manager.
For Search Console and Analytics: add yourdigitalgroup@gmail.com as a user with Full access.
<button type="button" class="sf-mini" style="margin-top:8px" onclick="sfCopyAccess()"><i class="fa-regular fa-copy"></i> Copy these steps</button></div>`;
}
function sfScrReview() {
  const steps = SF_AM_STEPS.filter(s => s.id !== 'handoff');
  return `<div class="sf-sum">${steps.map((s, i) => {
    const miss = sfReqMissing(s);
    return `<div class="sf-sumc"><h4><i class="fa-solid ${miss.length ? 'fa-circle-exclamation sf-wait' : 'fa-circle-check sf-ok'}"></i> ${esc(s.title)}</h4>
      <p>${miss.length ? 'Missing: ' + esc(miss.join(', ')) : 'Complete'}</p><a onclick="sfIntakeMove(${i},0)">${miss.length ? 'Fill it in' : 'Review'}</a></div>`;
  }).join('')}</div>
  <div class="sf-hint">${steps.reduce((n, s) => n + sfReqMissing(s).length, 0) ? 'It\'s fine to leave a few gaps. Your strategist will follow up.' : 'That\'s everything we need. Thank you!'}</div>`;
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
        <div class="sf-hint">Your strategist reviews everything and builds your plan.</div></div>
      <div></div>
      <div class="sf-f w"><label for="sf-note">Anything else your strategist should know? <small>optional</small></label>
        <textarea id="sf-note" rows="4" placeholder="e.g. Our busy season starts in May, so we'd love to see the first posts early." oninput="SF.note=this.value">${esc(SF.note != null ? SF.note : ((su.am && su.am.note) || ''))}</textarea></div>
    </div>`;
}
function sfCopyAccess() {
  const t = 'To give 44i access:\n\n1. Google Business Profile: open your profile, then Menu > Business Profile settings > Managers > Add, and enter yourdigitalgroup@gmail.com as a Manager.\n2. Google Search Console and Google Analytics: add yourdigitalgroup@gmail.com as a user with Full access.\n\nThanks!';
  try { navigator.clipboard.writeText(t); showToast('Copied. Paste it into your follow-up email.', false, true); } catch (_) { showToast('Could not copy', true); }
}
// ── intake: paint the frame, the screen and the "so far" card ──────────────
function sfToolsHtml(mode) {
  return `<span class="sf-save" id="sf-save">${mode === 'intake' ? '<i class="fa-solid fa-check"></i> Saves as you type' : ''}</span>
    <button class="sf-x" onclick="sfClose()" aria-label="Close" title="Close (progress is kept)"><i class="fa-solid fa-xmark"></i></button>`;
}
// The "so far" card: the client's own answers (safe to show on a share),
// filling in as you go. Rows for the section you're in are tinted.
const SF_SIDE = [
  ['start', 'Contact', iv => iv.contact_name ? iv.contact_name + (iv.contact_role ? ', ' + iv.contact_role : '') : ''],
  ['basics', 'Phone', iv => iv.phone || ''],
  ['basics', 'Address', iv => iv.no_storefront === 'yes' ? [iv.city, iv.state].filter(Boolean).join(', ') + (iv.city ? ' (service area)' : '') : [iv.street, iv.city, iv.state, iv.zip].filter(Boolean).join(', ')],
  ['basics', 'Hours', iv => iv.hours || ''],
  ['business', 'Category', iv => iv.category_primary ? ((typeof GBP_NAMES !== 'undefined' && GBP_NAMES.get(iv.category_primary)) || iv.category_primary) : ''],
  ['business', 'Services', iv => sfListSummary(iv.services)],
  ['business', 'Areas', iv => sfListSummary(iv.service_areas)],
  ['goals', 'Main goal', iv => (SF_GOALS.find(g => g[0] === iv.goal_primary) || [])[1] || ''],
  ['keywords', 'Searches', iv => { const n = sfKwCountOf(iv); return n ? n + ' search' + (n > 1 ? 'es' : '') + ': ' + (iv.kw1 || '') + (n > 1 ? '…' : '') : ''; }],
  ['competitors', 'Competitors', iv => sfListSummary(iv.competitors)],
  ['voice', 'Voice', iv => (SF_VOICES.find(v => v[0] === iv.voice) || [])[1] || ''],
  ['voice', 'Approves', iv => iv.approver_name || ''],
  ['access', 'Website', iv => (SF_PLATFORMS.find(p => p[0] === iv.site_platform) || [])[1] || ''],
  ['access', 'Business Profile', iv => (SF_ACCESS.find(a => a[0] === iv.access_gbp) || [])[1] || ''],
];
function sfListSummary(v) {
  const xs = String(v || '').split(/[,;\n]+/).map(x => x.trim()).filter(x => x && !/^not:/i.test(x));
  return xs.length ? xs.slice(0, 2).join(', ') + (xs.length > 2 ? ` +${xs.length - 2} more` : '') : '';
}
function sfKwCountOf(iv) { let n = 0; for (let i = 1; i <= 40; i++) if (String(iv['kw' + i] || '').trim()) n++; return n; }
function sfSideHtml() {
  const c = activeClient || {}, iv = sfIv(), secId = SF_AM_STEPS[SF.step].id;
  const prev = SF.sideFilled || {}; const now = {};
  const rows = SF_SIDE.map(([sec, label, fn], i) => {
    const v = String(fn(iv) || ''); now[i] = !!v;
    const pop = v && SF.sideReady && !prev[i];
    return `<li class="${v ? 'ok' : ''}${sec === secId ? ' cur' : ''}${pop ? ' pop' : ''}"><i class="fa-solid ${v ? 'fa-circle-check' : 'fa-circle'}"></i><div><b>${esc(label)}</b><span class="${v ? '' : 'q'}" title="${esc(v)}">${esc(v || '—')}</span></div></li>`;
  }).join('');
  SF.sideFilled = now; SF.sideReady = true;
  const done = Object.values(now).filter(Boolean).length, pct = Math.round(100 * done / SF_SIDE.length);
  return `<aside class="sf-side" id="sf-side"><h4>So far</h4><div class="nm">${esc(c.name || c.url || '')}</div><ul>${rows}</ul>
    <div class="pct"><div><i style="width:${pct}%"></i></div>${done} of ${SF_SIDE.length}</div></aside>`;
}
function sfRefreshSide() {
  const el = document.getElementById('sf-side'); if (!el) return;
  const tmp = document.createElement('div'); tmp.innerHTML = sfSideHtml();
  el.replaceWith(tmp.firstElementChild);
}
function sfIntakeSteps() {
  return SF_AM_STEPS.map((x, i) => ({ title: x.title, state: x.id !== 'handoff' && !sfReqMissing(x).length ? 'done' : 'todo' }));
}
function sfRefreshChrome() {
  // update the stepper, progress, side card and footer without touching the
  // fields (keeps the cursor where it is)
  if (SF.mode !== 'intake') return;
  sfPaintSteps(sfIntakeSteps(), SF.step);
  const scr = SF_AM_STEPS[SF.step].screens[SF.sub];
  const miss = sfScreenMissing(scr);
  const m = document.getElementById('sf-missing');
  if (m) m.innerHTML = miss.length ? `<i class="fa-solid fa-circle-info"></i> Still needed: ${esc(miss.join(', '))}` : '';
  if (SF.coachWin) { clearTimeout(SF.coachT); SF.coachT = setTimeout(sfRenderCoach, 400); }
  const nb = document.getElementById('sf-next');
  if (nb) { nb.className = 'sf-btn' + (miss.length ? ' skip' : ''); nb.innerHTML = miss.length ? 'Skip for now <i class="fa-solid fa-arrow-right"></i>' : 'Next <i class="fa-solid fa-arrow-right"></i>'; }
  clearTimeout(SF.sideT); SF.sideT = setTimeout(sfRefreshSide, 250);
}
function sfRenderIntake() {
  const app = sfApp('intake', 'Client setup');
  const sec = SF_AM_STEPS[SF.step], scr = sec.screens[SF.sub];
  const lastScr = SF.step === SF_AM_STEPS.length - 1 && SF.sub === sec.screens.length - 1;
  const pos = SF_POS() + 1, total = SF_TOTAL();
  document.getElementById('sf-tools').innerHTML = sfToolsHtml('intake');
  document.getElementById('sf-progline').style.width = Math.round(100 * pos / total) + '%';
  sfPaintSteps(sfIntakeSteps(), SF.step);
  const html = `<div class="sf-main2">
      <div class="sf-sec"><i class="fa-solid ${sec.icon}"></i> ${esc(sec.title)} <span>· ${SF.sub + 1} of ${sec.screens.length}</span></div>
      <h2 class="sf-h">${sfHl(scr.q)}</h2>
      ${scr.why ? `<p class="sf-why">${esc(scr.why)}</p>` : ''}
      ${scr.ask ? `<div class="sf-ask"><span class="ic"><i class="fa-regular fa-comment"></i></span><div><div>${esc(scr.ask)}</div></div></div>` : ''}
      <div class="sf-card-main">${scr.body()}</div>
    </div>${sfSideHtml()}`;
  document.getElementById('sf-footin').innerHTML = `
    ${SF.step > 0 || SF.sub > 0 ? `<button class="sf-btn ghost" onclick="sfBack()"><i class="fa-solid fa-arrow-left"></i> Back</button>` : ''}
    <span class="sf-missing" id="sf-missing"></span>
    ${lastScr ? `<button class="sf-btn navy" id="sf-handoff" onclick="sfHandoff()"><i class="fa-solid fa-paper-plane"></i> Hand off to strategist</button>`
              : `${sec.id === 'keywords' && SF.sub === 0 ? '' : '<span class="sf-enter">or press <kbd>Enter</kbd></span>'}<button class="sf-btn" id="sf-next" onclick="sfNext()">Next <i class="fa-solid fa-arrow-right"></i></button>`}`;
  sfPaintPane(html, null, pane => {
    const desc = document.getElementById('sf-description');
    if (desc) desc.addEventListener('input', () => { const n = document.getElementById('sf-desclen'); if (n) n.textContent = desc.value.length; });
    // Enter in a one-line answer moves on, like a conversation
    pane.querySelectorAll('.sf-card-main input:not([type=checkbox])').forEach(inp => inp.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey && inp.id !== 'sf-catname' && !/^sf-kwl?\d+$/.test(inp.id)) { e.preventDefault(); sfNext(); }
    }));
    sfRefreshChrome();
    if (SF.coachWin) sfRenderCoach();
    const first = pane.querySelector('.sf-card-main input:not([type=checkbox]),.sf-card-main textarea');
    if (first && !first.value) setTimeout(() => first.focus({ preventScroll: true }), 220);
  });
}
// ── guided setup (strategists): same frame, its own steps ──────────────────
function sfGuideSide() {
  const c = activeClient || {}, iv = sfIv(), su = sfSetup();
  const goal = (SF_GOALS.find(g => g[0] === iv.goal_primary) || [])[1] || '';
  const m1 = SF_MONTH1(), appr = m1.filter(t => t.status === 'approved').length;
  const lp = SF.lastPush;
  const row = (ok, label, v) => `<li class="${ok ? 'ok' : ''}"><i class="fa-solid ${ok ? 'fa-circle-check' : 'fa-circle'}"></i><div><b>${esc(label)}</b><span class="${v ? '' : 'q'}">${esc(v || 'Not yet')}</span></div></li>`;
  return `<aside class="sf-side" id="sf-side"><h4>At a glance</h4><div class="nm">${esc(c.name || c.url || '')}</div><ul>
    ${row(!!(su.am && su.am.done_at), 'Handed off', su.am && su.am.done_at ? `${su.am.done_by_name || ''}, ${sfFmtLong(su.am.done_at)}` : '')}
    ${row(!!goal, 'Main goal', goal)}
    ${row(sfKwCountOf(iv) >= 3, 'Searches to win', sfKwCountOf(iv) ? String(sfKwCountOf(iv)) : '')}
    ${row(!!(SF.wp && SF.wp.connected), 'Website', SF.wpChecking ? 'Checking…' : SF.wp && SF.wp.connected ? 'Connected' : (iv.site_platform && iv.site_platform !== 'wordpress' ? 'Placed by hand' : 'Not connected'))}
    ${row(!!c.gsc, 'Search Console', c.gsc ? 'Connected' : '')}
    ${row(!!PK.audit, 'Plan built', PK.audit ? sfFmtLong(PK.audit.run_at) : '')}
    ${row(m1.length && appr === m1.length, 'Month 1 approved', m1.length ? `${appr} of ${m1.length}` : '')}
    ${row(!!(lp && lp.ok), 'On the site', lp && lp.ok ? `${lp.scheduled} scheduled, ${sfFmtLong(lp.pushed_at)}` : '')}
  </ul></aside>`;
}
function sfRenderGuide() {
  sfApp('guide', 'Guided setup');
  const s = SF_ST_STEPS[SF.step];
  const states = SF_ST_STEPS.map(x => sfStepState(x.id));
  const pct = Math.round(100 * states.filter(x => x === 'ok').length / SF_ST_STEPS.length);
  const ae = document.activeElement && document.activeElement.id === 'sf-ask' ? document.getElementById('sf-ask').value : null;
  document.getElementById('sf-tools').innerHTML = `<span class="sf-save">${pct}% done</span>` + sfToolsHtml('guide');
  document.getElementById('sf-progline').style.width = pct + '%';
  sfPaintSteps(SF_ST_STEPS.map((x, i) => ({ title: x.title, state: states[i] === 'ok' ? 'done' : states[i] === 'warn' ? 'warn' : 'todo' })), SF.step);
  document.getElementById('sf-footin').innerHTML = `
    ${SF.step > 0 ? `<button class="sf-btn ghost" onclick="sfGo(${SF.step - 1})"><i class="fa-solid fa-arrow-left"></i> Back</button>` : ''}
    <span class="sf-missing"></span>
    ${SF.step < SF_ST_STEPS.length - 1 ? `<button class="sf-btn" onclick="sfGo(${SF.step + 1})">Next <i class="fa-solid fa-arrow-right"></i></button>` : ''}`;
  sfPaintPane(`<div class="sf-main2">
      <div class="sf-eyebrow"><i class="fa-solid ${s.icon}"></i> Step ${SF.step + 1}<span>of ${SF_ST_STEPS.length}</span></div>
      <h2 class="sf-h">${sfHl(s.title)}</h2>
      <div class="sf-gbody">${sfGuideBody(s)}</div>
    </div>${sfGuideSide()}`, null, () => {
    if (ae != null) { const a = document.getElementById('sf-ask'); if (a) { a.value = ae; a.focus(); } }
  });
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
    ${fromSite ? '<div class="sf-sugg"><i class="fa-solid fa-globe"></i> Found on your website. Still right?</div>' : ''}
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
    <div class="sf-hint">Start typing and pick from the list, so it matches Google exactly.</div></div>`;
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
//  browser WINDOW (Zoom), the client never sees it. Opens with C pressed
//  twice; the form's own tips are written for the client to read.
// ════════════════════════════════════════════════════════════
SF.sharing = false;   // V5.59: tips are always on the form (written for the client to read)
SF.coachWin = null;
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
  .need{background:#E8F1FA;border-color:#C9DDF1} .need h2{color:#2F6FA8} .need li{font-size:14.5px;font-weight:600;color:#1B3145}
  .help h2{color:#3E8E41} .help li{color:#3C4A5C} .good h2{color:#B7791F} .why h2{color:#51708D} .why p{color:#3C4A5C}
  .if b{display:block;font-size:13px} .if span{display:block;font-size:13.5px;color:#3C4A5C;margin-bottom:6px}
  .miss{background:#FFF7E6;border:1px solid #F4C26B;color:#8A5A00;border-radius:12px;padding:8px 12px;font-size:13px;margin:0 0 10px}
  .next{font-size:12.5px;color:#6B7280;margin:4px 2px}
  .f{position:fixed;left:0;right:0;bottom:0;display:flex;gap:8px;padding:10px 12px;background:#fff;border-top:1px solid #E3E6EA}
  .f button{flex:1;border:0;border-radius:99px;padding:10px 12px;font:inherit;font-weight:700;font-size:14px;cursor:pointer;background:#629AD0;color:#fff;display:inline-flex;gap:8px;align-items:center;justify-content:center}
  .f button.g{background:#EEF1F4;color:#1F2933;flex:0 0 auto}
  .f button:disabled{opacity:.45;cursor:default}
  .closed{padding:40px 20px;text-align:center;color:#6B7280}
  .keys{position:fixed;left:0;right:0;bottom:58px;padding:7px 14px;font-size:11.5px;color:#51708D;background:#F4F6F9;border-top:1px solid #E3E6EA;line-height:1.5}
  .keys kbd{font:inherit;font-weight:700;border:1px solid #D8DDE3;border-bottom-width:2px;border-radius:5px;padding:0 5px;background:#fff}
  .b{padding-bottom:140px}
  .note{background:#FFFBEB;border-color:#F6E3A8} .note h2{color:#A16207}
  .note textarea{width:100%;border:1px solid #F1DE9F;border-radius:10px;background:#fff;font:inherit;font-size:14px;padding:8px 10px;resize:vertical;color:#1F2933;min-height:44px}
  .note textarea:focus{outline:none;border-color:#E0B93B;box-shadow:0 0 0 3px rgba(224,185,59,.25)}
  .note.has{background:#FEF3C7;border-color:#F2CF6B} .note.has textarea{font-weight:600;background:#FFFDF5}
  .nst{font-size:11.5px;color:#8A6D1A;margin-top:4px;min-height:14px}
  .nn{color:#A16207;font-weight:700}`;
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
  await sfLoadNotes();
  sfRenderCoach();
  if (SF.mode === 'intake') sfRenderIntake();
  // no toast: it would show on a shared screen. The coach itself says how to share.
}
function sfCoachClose() { if (SF.coachWin && !SF.coachWin.closed) { try { SF.coachWin.close(); } catch (_) {} } SF.coachWin = null; }
// ── your own notes, one per screen (coach_notes), shown every time ─────────
SF.notes = {}; SF.notesFor = null;
const sfScreenKey = (step, sub) => SF_AM_STEPS[step].id + '.' + sub;
async function sfLoadNotes() {
  if (OFFLINE || !me || !me.id) return;
  if (SF.notesFor === me.id) return;
  try {
    const { data, error } = await sb.from('coach_notes').select('screen_key, note');
    if (error) throw error;
    SF.notes = {}; (data || []).forEach(r => { if (r.note) SF.notes[r.screen_key] = r.note; });
    SF.notesFor = me.id;
  } catch (e) { console.warn('coach notes', e); }
}
function sfSaveNote(key, text) {
  SF.notes[key] = text;
  clearTimeout(SF.noteT);
  const st = SF.coachWin && !SF.coachWin.closed && SF.coachWin.document.getElementById('cc-nst');
  if (st) st.textContent = 'Saving…';
  SF.noteT = setTimeout(async () => {
    let error = null;
    if (String(text).trim()) ({ error } = await sb.from('coach_notes').upsert({ user_id: me.id, screen_key: key, note: text, updated_at: new Date().toISOString() }));
    else { delete SF.notes[key]; ({ error } = await sb.from('coach_notes').delete().eq('user_id', me.id).eq('screen_key', key)); }
    const s2 = SF.coachWin && !SF.coachWin.closed && SF.coachWin.document.getElementById('cc-nst');
    if (s2) s2.textContent = error ? 'Not saved: ' + error.message : (String(text).trim() ? 'Saved. Shows here every time.' : '');
    const nb = SF.coachWin && !SF.coachWin.closed && SF.coachWin.document.getElementById('cc-note');
    if (nb) nb.classList.toggle('has', !!String(text).trim());
  }, 600);
}
// The coach is a fixed frame: the tips re-draw as the form changes, but the
// note box is only rebuilt when you move to another screen, so typing in it
// is never interrupted.
function sfRenderCoach() {
  const w = SF.coachWin; if (!w || w.closed) { SF.coachWin = null; return; }
  const d = w.document, c = activeClient || {};
  if (SF.mode !== 'intake') {
    SF.coachKey = null;
    d.body.innerHTML = `<div class="h"><span class="tag"><i class="fa-solid fa-headset"></i> Call coach · only you see this</span><div class="cl">${esc(c.name || '')}</div></div>
      <div class="closed">The setup form is closed.<br>Open it again and this window picks up where you are.</div>`;
    return;
  }
  if (!d.getElementById('cc-c')) {
    SF.coachKey = null;
    d.body.innerHTML = `<div class="h" id="cc-h"></div><div class="b"><div id="cc-miss"></div><div class="card note" id="cc-note"></div><div id="cc-c"></div></div>
      <div class="keys">Share the <b>tab</b> (Meet) or the browser <b>window</b> (Zoom), not your whole screen, and this window stays private. Closed it? Press <kbd>C</kbd> <kbd>C</kbd> on the form.</div>
      <div class="f"><button class="g" id="cb"><i class="fa-solid fa-arrow-left"></i></button><button id="cn"></button></div>`;
    // handlers run in the console window (inline onclick would look in this one)
    d.getElementById('cb').addEventListener('click', () => sfBack());
    d.getElementById('cn').addEventListener('click', () => sfNext());
  }
  const sec = SF_AM_STEPS[SF.step], scr = sec.screens[SF.sub], key = sfScreenKey(SF.step, SF.sub);
  const co = (typeof SF_COACH !== 'undefined' && SF_COACH[SF.step] && SF_COACH[SF.step].screens[SF.sub]) || {};
  const list = (arr, cls, icon, title) => arr && arr.length ? `<div class="card ${cls}"><h2><i class="fa-solid ${icon}"></i> ${title}</h2><ul>${arr.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '';
  const miss = sfScreenMissing(scr);
  // what comes next (so you can bridge to it naturally)
  let nx = null, nxKey = null;
  if (SF.sub < sec.screens.length - 1) { nx = sfPlain(sec.screens[SF.sub + 1].q); nxKey = sfScreenKey(SF.step, SF.sub + 1); }
  else if (SF.step < SF_AM_STEPS.length - 1) { nx = SF_AM_STEPS[SF.step + 1].title + ': ' + sfPlain(SF_AM_STEPS[SF.step + 1].screens[0].q); nxKey = sfScreenKey(SF.step + 1, 0); }
  const first = SF.step === 0 && SF.sub === 0, last = SF.step === SF_AM_STEPS.length - 1 && SF.sub === sec.screens.length - 1;
  d.getElementById('cc-h').innerHTML = `<span class="tag"><i class="fa-solid fa-user-secret"></i> Call coach · only you see this</span><div class="cl">${esc(c.name || '')} · ${SF_POS() + 1} of ${SF_TOTAL()}</div>
      <div class="sec">${esc(sec.title)} · ${SF.sub + 1} of ${sec.screens.length}</div><h1>${esc(sfPlain(scr.q))}</h1>`;
  d.getElementById('cc-miss').innerHTML = miss.length ? `<div class="miss"><i class="fa-solid fa-circle-info"></i> Still needed: ${esc(miss.join(', '))}</div>` : '';
  d.getElementById('cc-c').innerHTML = `
      ${list(co.need, 'need', 'fa-list-check', 'What we need')}
      ${co.why ? `<div class="card why"><h2><i class="fa-solid fa-lightbulb"></i> Why it matters</h2><p>${esc(co.why)}</p></div>` : ''}
      ${list(co.help, 'help', 'fa-comments', 'If it\'s hard to pin down')}
      ${co.good && co.good.length ? `<div class="card good"><h2><i class="fa-solid fa-circle-info"></i> Good to know</h2>${co.good.map(x => Array.isArray(x) ? `<div class="if"><b>${esc(x[0])}</b><span>${esc(x[1])}</span></div>` : `<p>${esc(x)}</p>`).join('')}</div>` : ''}
      ${nx ? `<div class="next"><i class="fa-solid fa-arrow-turn-down"></i> Up next: ${esc(nx)}${nxKey && SF.notes[nxKey] ? ' <b class="nn"><i class="fa-solid fa-note-sticky"></i> you have a note there</b>' : ''}</div>` : ''}`;
  const cb = d.getElementById('cb'), cn = d.getElementById('cn');
  cb.disabled = first; cn.disabled = last;
  cn.innerHTML = `${last ? 'Last screen' : (miss.length ? 'Skip for now' : 'Next')} <i class="fa-solid fa-arrow-right"></i>`;
  // the note box: rebuilt only when the screen changes
  if (SF.coachKey !== key) {
    SF.coachKey = key;
    const v = SF.notes[key] || '';
    const nb = d.getElementById('cc-note');
    nb.className = 'card note' + (v ? ' has' : '');
    nb.innerHTML = `<h2><i class="fa-solid fa-note-sticky"></i> My note for this screen</h2>
      <textarea id="cc-nt" rows="${v ? Math.min(6, Math.max(2, v.split('\n').length + 1)) : 2}" placeholder="Jot a reminder, like &quot;Remember to ask about financing.&quot; It shows here every time you reach this screen, for every client.">${esc(v)}</textarea>
      <div class="nst" id="cc-nst"></div>`;
    const ta = d.getElementById('cc-nt');
    ta.addEventListener('input', () => sfSaveNote(key, ta.value));
    try { w.scrollTo(0, 0); } catch (_) {}
  }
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
  const nonWp = plat && plat !== 'wordpress' && plat !== 'fourge';   // a Fourge site is published to, like WordPress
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
  const fourge = typeof flIs === 'function' && flIs(c);   // without a key yet: publish-wp asks the site to connect
  if (!c.wp_api_key && !fourge) { SF.wp = { connected: false, reason: 'no connector key yet' }; if (SF.mode === 'guide') sfRenderGuide(); return; }
  SF.wpChecking = true; if (SF.mode === 'guide') sfRenderGuide();
  let res;
  try { res = await sfInvoke('publish-wp', { client_id: c.id, check: true }); }
  catch (e) { res = { connected: false, reason: e.message }; }
  if (fourge && res && res.connected && !c.wp_api_key) await flConnect(c);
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
  if (target) setTimeout(() => { const el = document.getElementById(target); if (el) { const det = el.closest('details'); if (det) det.open = true; el.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, 250);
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
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px"><button class="sf-mini" onclick="sfToTab(1,'bizfacts')"><i class="fa-solid fa-pen"></i> Open Business Facts</button>${markBtn('facts', 'Facts are right')}</div>`;
  }
  if (s.id === 'connect') {
    const plat = iv.site_platform || '', fourge = plat === 'fourge';
    const nonWp = plat && plat !== 'wordpress' && !fourge;
    let wpRow;
    if (nonWp) wpRow = sfRow('ok', 'Website: ' + esc((SF_PLATFORMS.find(p => p[0] === plat) || [])[1] || plat), 'Content is placed by hand. You\'ll get a reminder email for each piece.', '');
    else if (SF.wpChecking) wpRow = sfRow('wait', 'Checking the website connection', '', '');
    else if (SF.wp && SF.wp.connected) wpRow = sfRow('ok', 'Website connected', fourge ? `Fourge ${esc(SF.wp.version || '')} answered. Posts are scheduled from here${flTwoWay(SF.wp) ? ', and can be edited here or in the site\'s own admin' : ''}.` : `SEO Platform Connector ${esc(SF.wp.version || '')} answered. Posts can be scheduled from here with no WordPress login.`, `<button class="sf-mini" onclick="sfCheckWp()">Check again</button>`);
    else wpRow = sfRow(ch.connect_manual ? 'ok' : 'bad', 'Website not connected yet', esc(String((SF.wp && SF.wp.reason) || '').trim().replace(/\.+$/, '').replace(/^./, m => m.toUpperCase()).replace(/.$/, m => m + '. ')) + (fourge ? 'A Fourge site connects by itself, usually within the hour. Check again asks it right away.' : 'On our hosting the connector installs itself through Fortified 44i (SiteVitals) within a day. Otherwise upload it once from the Fixes &amp; Deploy tab.'),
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
    return `<p class="sf-why">One button runs the audit, finds competitors and gaps, writes the fixes and suggests the first topics, using everything from the intake. You approve the topics on Write content, then they're written.</p>
      <div class="sf-chk">
        ${PK.audit ? sfRow(stale && !ch.build ? 'warn' : 'ok', `Package built ${esc(sfFmtLong(PK.audit.run_at))}`,
          stale && !ch.build ? 'It was built before the intake was finished. Rebuild so the goals and searches shape the plan.' : 'Audit, plan and drafts are ready.',
          stale && !ch.build ? `<button class="sf-mini pri" onclick="sfBuild()">Rebuild with the intake</button><button class="sf-mini" onclick="sfMark('build',true)">Keep it</button>` : `<button class="sf-mini" onclick="sfBuild()">Rebuild</button>`)
          : sfRow('todo', 'Not built yet', 'Takes a few minutes. You can close this and come back.', `<button class="sf-mini pri" onclick="sfBuild()"><i class="fa-solid fa-wand-magic-sparkles"></i> Build the package</button>`)}
      </div>`;
  }
  if (s.id === 'plan') {
    return `<p class="sf-why">Read what the audit found and what the plan does about it, month by month. Nothing to implement here: just make sure it fits the goal (${esc((SF_GOALS.find(g => g[0] === iv.goal_primary) || [])[1] || 'not set')}).</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px"><button class="sf-mini" onclick="sfToTab(2)"><i class="fa-solid fa-route"></i> Open Audit &amp; Plan</button>${markBtn('plan', 'The plan fits')}</div>`;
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
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px"><button class="sf-mini" onclick="sfToTab(3,'queue')">Change dates on the Content tab</button>${markBtn('calendar', 'Dates look right')}</div>`;
  }
  if (s.id === 'publish') {
    const plat = iv.site_platform || '';
    const nonWp = plat && plat !== 'wordpress' && plat !== 'fourge';
    const lp = SF.lastPush;
    const appr = (PK.topics || []).filter(t => t.status === 'approved' && t.body && t.kind !== 'gbp_post').length;
    if (nonWp) return `<p class="sf-why">This site isn't WordPress, so pieces are placed by hand. Each one shows up in your Monday email and an hour before it's due, with a link to copy it.</p>
      <div>${markBtn('publish_manual', 'Got it')}</div>`;
    return `<p class="sf-why">Sends the approved content and the SEO fixes to the site. Each post is scheduled for its date and publishes itself. Nobody logs in to ${plat === 'fourge' ? 'the site' : 'WordPress'}. Design changes still happen on the site.</p>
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
    return `${left.length ? `<div class="sf-hint" style="margin-bottom:12px">Not done yet: ${left.map(x => `<a style="cursor:pointer;color:var(--s-blue-text)" onclick="sfGo(${SF_ST_STEPS.indexOf(x)})">${esc(sfPlain(x.title))}</a>`).join(', ')}</div>` : ''}
      <p class="sf-why">From here, the platform runs the month: posts publish themselves, you get a Monday email with the week's manual work, and a reminder an hour before anything is due.</p>
      ${su.strat && su.strat.done_at ? sfRow('ok', `Setup finished ${esc(sfFmtLong(su.strat.done_at))}`, '', '') : `<button class="sf-btn mint" onclick="sfFinish()"><i class="fa-solid fa-flag-checkered"></i> Finish setup</button>`}`;
  }
  return '';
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
  const o = sfOpenShell(true); SF.mode = 'push';
  const site = String(c.url || '').replace(/^https?:\/\//, '');
  o.innerHTML = `<div class="sf-box" role="dialog" aria-modal="true" aria-label="Schedule posts">
    <section style="display:flex;flex-direction:column;min-height:0"><div class="sf-top"><b style="flex:1;font-size:15px"><i class="fa-solid fa-paper-plane" style="color:#629AD0"></i> Schedule posts on ${esc(site)}</b><button class="sf-x" onclick="sfClose()" aria-label="Close"><i class="fa-solid fa-xmark"></i></button></div>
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
// Re-send the open client's posts without the dialog (the calendar's fallback
// for sites on a connector older than 1.19: a full send also moves dates).
async function sfPushQuiet() {
  const c = activeClient;
  if (!c || !c.wp_api_key) return { ok: false, error: 'the site isn\'t connected' };
  if (typeof assembleQA === 'function') { const q = assembleQA(); if (q.blocking.length) return { ok: false, error: `${q.blocking.length} QA failure(s) block sending` }; }
  try { const r = await sfInvoke('publish-wp', { client_id: c.id, package: buildDeployPackage() }); sfLoadLastPush(); return { ok: !!r.ok, scheduled: r.scheduled }; }
  catch (e) { return { ok: false, error: e.message }; }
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
      ${sfIsAM() ? `<span class="sfkeys" title="Inside the intake, click outside a text box first. Nothing on the form shows this, so the client never sees the coach.">On a call: press <kbd>C</kbd> twice for the Call coach</span><button class="sf-btn" onclick="openIntakeWizard()">${am.started_at ? 'Continue' : 'Start'} the intake <i class="fa-solid fa-arrow-right"></i></button>` : `<button class="sf-mini" onclick="openIntakeWizard()">View the intake</button><button class="sf-mini" onclick="openGuide()">Guided setup</button>`}</div>`;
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

// ════════════════════════════════════════════════════════════
//  0. NEW CLIENT (V5.74.0)
//  "New client" starts in the same guided frame the account managers use:
//  one screen for what's on the contract (partner, website, plan, contract,
//  strategist), then the client is created, the site read starts, and the
//  intake opens on its first screen.
// ════════════════════════════════════════════════════════════
const SF_NC_CONTRACTS = [['3', '3 months'], ['6', '6 months'], ['12', '12 months'], ['18', '18 months'], ['24', '24 months'], ['evergreen', 'Evergreen']];
let SF_NC = null;
function sfNewClient(gid) {
  if (typeof OFFLINE !== 'undefined' && OFFLINE) { if (typeof openAddModal === 'function') openAddModal(); return; }
  const groups = (typeof GROUPS !== 'undefined' && GROUPS) || [];
  if (!gid && groups.length === 1) gid = groups[0].id;
  SF_NC = { gid: gid || '', url: '', name: '', market: '', tier: 'starter', landing: false, contract: '6', started: false, month: '2', start: '', end: '', strat: '', stratSet: false, busy: false };
  sfNcDefaultStrat();
  SF.mode = 'new'; SF.anim = null;
  sfRenderNew();
}
function sfNcDefaultStrat() {
  if (!SF_NC || SF_NC.stratSet) return;
  const d = SF_NC.gid && typeof groupDefaultStrategist === 'function' ? groupDefaultStrategist(SF_NC.gid) : null;
  SF_NC.strat = d ? d.id : '';
}
function sfNcSet(k, v, repaint) {
  if (!SF_NC) return;
  SF_NC[k] = v;
  if (k === 'gid') sfNcDefaultStrat();
  if (k === 'strat') SF_NC.stratSet = true;
  if (k === 'name' || k === 'url') { const b = document.querySelector('.sf-app[data-mode=new] .sf-brand b'); if (b) b.textContent = SF_NC.name || SF_NC.url || 'From the contract'; }
  if (repaint) sfRenderNew(); else sfNcChrome();
}
function sfNcMissing() {
  const n = SF_NC || {}, miss = [];
  if (!n.gid) miss.push('partner');
  if (!String(n.url || '').trim()) miss.push('website');
  return miss;
}
function sfNcChrome() {
  const miss = sfNcMissing(), m = document.getElementById('sf-missing');
  if (m) m.innerHTML = miss.length ? `<i class="fa-solid fa-circle-info"></i> Still needed: ${esc(miss.join(', '))}` : '';
  const b = document.getElementById('sf-nc-go');
  if (b) b.disabled = !!miss.length || SF_NC.busy;
}
function sfRenderNew() {
  if (!SF_NC) return;
  const n = SF_NC, app = sfApp('new', 'New client');
  const bn = app.querySelector('.sf-brand b'); if (bn) bn.textContent = n.name || n.url || 'From the contract';
  document.getElementById('sf-tools').innerHTML = sfToolsHtml('new');
  document.getElementById('sf-progline').style.width = '3%';
  sfPaintSteps([{ title: 'New client', state: 'todo' }].concat(SF_AM_STEPS.map(x => ({ title: x.title, state: 'todo' }))), 0);
  const groups = ((typeof GROUPS !== 'undefined' && GROUPS) || []).slice().sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const strats = (typeof STRATEGISTS !== 'undefined' && STRATEGISTS) || [];
  const plans = typeof MF_PLANS !== 'undefined' ? MF_PLANS : [{ k: 'starter', name: 'SEO Starter', price: '$199/mo', line: '' }, { k: 'builder', name: 'SEO Pro', price: '$599/mo', line: '' }, { k: 'pro', name: 'AEO Pro', price: '$799/mo', line: '' }];
  const card = (on, onclick, title, small) => `<button type="button" class="sf-card${on ? ' on' : ''}" onclick="${onclick}"><div>${esc(title)}${small ? `<small>${esc(small)}</small>` : ''}</div></button>`;
  const field = (k, label, opt) => `<div class="sf-f${opt.wide ? ' w' : ''}${opt.req && !String(n[k] || '').trim() ? ' miss' : ''}"><label for="sf-nc-${k}">${esc(label)}${opt.req ? '<span class="rq">*</span>' : ''}${opt.small ? `<small>${esc(opt.small)}</small>` : ''}</label>
    <input id="sf-nc-${k}" value="${esc(n[k] || '')}" placeholder="${esc(opt.ph || '')}" ${opt.type ? `type="${opt.type}"` : ''} oninput="sfNcSet('${k}',this.value)"></div>`;
  const ever = n.contract === 'evergreen';
  const html = `<div class="sf-main2">
      <div class="sf-sec"><i class="fa-solid fa-plus"></i> New client <span>· from the contract</span></div>
      <h2 class="sf-h">Let's add a <strong>new client</strong></h2>
      <p class="sf-why">The basics from the signed contract. Next comes the intake you walk through with the client, and we start reading their website in the meantime.</p>
      <div class="sf-card-main">
        <div class="sf-grid">
          <div class="sf-f w${n.gid ? '' : ' miss'}"><label for="sf-nc-gid">Partner<span class="rq">*</span><small>The client's reports go out in this partner's brand.</small></label>
            <select id="sf-nc-gid" onchange="sfNcSet('gid',this.value,true)"><option value="">Pick a partner…</option>${groups.map(g => `<option value="${esc(g.id)}"${g.id === n.gid ? ' selected' : ''}>${esc(g.name)}</option>`).join('')}</select></div>
          ${field('url', 'Website', { req: true, ph: 'acmeroofing.com' })}
          ${field('name', 'Business name', { ph: 'Acme Roofing', small: 'Optional' })}
          ${field('market', 'Main town or market', { wide: true, ph: 'Tulsa, OK', small: 'Optional' })}
        </div>
        <div class="sf-f w" style="margin-top:26px"><label>Plan</label></div>
        <div class="sf-cards" style="margin-top:8px">${plans.map(p => card(n.tier === p.k, `sfNcSet('tier','${p.k}',true)`, p.name, [p.price, p.line].filter(Boolean).join(' · '))).join('')}</div>
        ${n.tier !== 'pro' ? `<label class="sf-nc-chk"><input type="checkbox" ${n.landing ? 'checked' : ''} onchange="sfNcSet('landing',this.checked)"> Add Targeted Landing Pages: $199/mo, up to 5</label>` : ''}
        <div class="sf-f w" style="margin-top:26px"><label>Contract</label></div>
        <div class="sf-cards sf-nc-sm" style="margin-top:8px">${SF_NC_CONTRACTS.map(c => card(n.contract === c[0], `sfNcSet('contract','${c[0]}',true)`, c[1], c[2] || '')).join('')}</div>
        <details class="sf-nc-more"${n.started || n.start || n.end ? ' open' : ''}><summary><i class="fa-solid fa-calendar-days"></i> Already running, or exact dates?</summary>
          <div class="sf-grid" style="margin-top:14px">
            <label class="sf-nc-chk" style="margin:0;grid-column:1/-1"><input type="checkbox" ${n.started ? 'checked' : ''} onchange="sfNcSet('started',this.checked,true)"> The campaign already started (we only plan the months that are left)</label>
            ${n.started ? `<div class="sf-f"><label for="sf-nc-month">Current month of the campaign</label><select id="sf-nc-month" onchange="sfNcSet('month',this.value)">${Array.from({ length: 23 }, (_, i) => `<option value="${i + 2}"${String(i + 2) === String(n.month) ? ' selected' : ''}>Month ${i + 2}</option>`).join('')}</select></div>` : ''}
            ${field('start', 'Exact start date', { type: 'date', small: 'Optional' })}
            ${ever ? '' : field('end', 'Exact end date', { type: 'date', small: 'Only if it doesn\'t end on a whole month' })}
          </div></details>
        <div class="sf-grid" style="margin-top:26px">
          <div class="sf-f w"><label for="sf-nc-strat">SEO/AEO strategist<small>You can pick later.</small></label>
            <select id="sf-nc-strat" onchange="sfNcSet('strat',this.value)"><option value="">Assign later</option>${strats.map(s => `<option value="${esc(s.id)}"${s.id === n.strat ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div>
        </div>
      </div>
    </div>
    <aside class="sf-side"><h4>What happens next</h4><div class="nm">About 20 minutes with the client</div><ul class="sf-nc-next">
      <li><i class="fa-solid fa-circle-plus"></i><div><b>We create the client</b><span>The campaign is planned from the plan and contract.</span></div></li>
      <li><i class="fa-solid fa-globe"></i><div><b>We read their website</b><span>Phone, address, services and more get filled in for you.</span></div></li>
      <li><i class="fa-solid fa-headset"></i><div><b>You walk through the intake</b><span>Goals, searches to win, competitors and access.</span></div></li>
      <li><i class="fa-solid fa-handshake"></i><div><b>Hand off to the strategist</b><span>They review it and send the first topics for approval.</span></div></li>
    </ul></aside>`;
  document.getElementById('sf-footin').innerHTML = `
    <button class="sf-btn ghost" onclick="sfClose()">Cancel</button>
    <span class="sf-missing" id="sf-missing"></span>
    <button class="sf-btn sf-nc-go" id="sf-nc-go" onclick="sfNcCreate()">${n.busy ? '<i class="fa-solid fa-circle-notch fa-spin"></i> Creating…' : '<span class="l">Create client and start the intake</span><span class="s">Create client</span> <i class="fa-solid fa-arrow-right"></i>'}</button>`;
  const keep = document.activeElement && document.activeElement.id && document.activeElement.id.startsWith('sf-nc-') ? document.activeElement.id : null;
  sfPaintPane(html, null, pane => {
    sfNcChrome();
    if (keep) { const k = document.getElementById(keep); if (k) k.focus({ preventScroll: true }); }
    else if (!n.gid) { const g = document.getElementById('sf-nc-gid'); if (g) setTimeout(() => g.focus({ preventScroll: true }), 220); }
    else { const u = document.getElementById('sf-nc-url'); if (u && !u.value) setTimeout(() => u.focus({ preventScroll: true }), 220); }
    pane.querySelectorAll('.sf-card-main input:not([type=checkbox]):not([type=date])').forEach(inp => inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); if (!sfNcMissing().length) sfNcCreate(); }
    }));
  });
}
async function sfNcCreate() {
  const n = SF_NC; if (!n || n.busy) return;
  const miss = sfNcMissing();
  if (miss.length) { showToast('Still needed: ' + miss.join(', '), true); return; }
  if (n.end && n.start && n.end <= n.start) { showToast('The end date has to be after the start date', true); return; }
  n.busy = true; sfRenderNew();
  const fail = msg => { n.busy = false; if (SF.mode === 'new') sfRenderNew(); if (msg) showToast(msg, true); };
  try {
    // Create through the same save as the Add client form, so the campaign,
    // contract dates and strategist are set up exactly the same way.
    await openGroup(n.gid);
    openAddModal();
    const md = document.getElementById('modal'); if (md) md.classList.remove('open');
    const set = (id, v) => { const el = document.getElementById(id); if (el) { if (el.type === 'checkbox') el.checked = !!v; else el.value = v; } };
    set('m-name', String(n.name || '').trim()); set('m-url', String(n.url || '').trim()); set('m-market', String(n.market || '').trim());
    set('m-tier', n.tier); set('m-addon-landing', n.tier !== 'pro' && n.landing);
    set('m-contract', n.contract); set('m-started', n.started); set('m-startmonth', String(n.month || '2'));
    set('m-startdate', n.start || ''); set('m-enddate', n.contract === 'evergreen' ? '' : (n.end || ''));
    const ss = document.getElementById('m-strat');
    if (ss) { if (n.strat && !Array.from(ss.options).some(o => o.value === n.strat)) ss.insertAdjacentHTML('beforeend', `<option value="${esc(n.strat)}"></option>`); ss.value = n.strat || ''; }
    const before = new Set((groupClients || []).map(c => c.id));
    await saveClient();
    const made = (groupClients || []).find(c => !before.has(c.id));
    if (!made) { if (md) md.classList.remove('open'); fail(''); return; }
    SF_NC = null;
    // saveClient opens the intake for account managers and admins; everyone
    // else who starts a new client gets it here.
    if (!(me.role === 'am' || me.role === 'admin') && activeClient && activeClient.id === made.id) openIntakeWizard(0);
  } catch (e) { console.error('new client', e); fail('Could not create the client: ' + String(e.message || e)); }
}
