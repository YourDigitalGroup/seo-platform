// ════════════════════════════════════════════════════════════
//  HOME DASHBOARDS (console V5.61.0)
//  What each person sees when they sign in, by team (profiles.team, else
//  their role):
//    digital  Digital strategists (Bronson, Carol Lein, Kolton): this
//             month's reports, checked for mismatched or missing data before
//             they go out, plus who has what across every client.
//    seo      SEO strategists (Levi, Haley, Sydney): their clients, what's
//             overdue, due today and this week, and what needs attention.
//    am       Account managers (Carol, Peggy, Shania): their accounts, with a
//             deep account view (done, doing, next, activity).
//    admin    Super admins: everything, a switcher for every dashboard, and
//             "view as" any person (the whole console as they see it).
//  Data: one call to seop_dashboard() (a summary row per active client) plus
//  small detail queries. Loaded after the main console script and uses its
//  globals (sb, me, USERS, esc, showToast, navigate, openDeep…).
// ════════════════════════════════════════════════════════════
const DASH = { rows: null, loadedAt: 0, team: null, tab: 'check', filter: 'attn', q: '', drawer: null };
const DASH_TEAMS = { admin: 'Super Admin', digital: 'Digital Strategist', seo: 'SEO Strategist', am: 'Account Manager' };
const DAY_MS = 864e5;
let REAL_ME = null;   // set while a super admin is viewing as someone else

// ── who am I (or who am I viewing as) ──────────────────────────────────────
function dashTeamOf(u) {
  if (!u) return 'seo';
  if (u.team && DASH_TEAMS[u.team]) return u.team;
  return u.role === 'admin' ? 'admin' : u.role === 'am' ? 'am' : 'seo';
}
const dashPerson = () => (me && me.viewing) ? me.viewing : me;
const dashIsAdmin = () => (REAL_ME || me || {}).role === 'admin';
function dashMonthStart(offset) { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + (offset || 0), 1)); }
const dashMonthName = d => d.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
const dashFmt = iso => { if (!iso) return ''; const d = new Date(iso); return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Chicago' }); };
const dashDay = iso => { if (!iso) return ''; return new Date(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'America/Chicago' }); };
const dashNum = v => v == null || v === '' ? '—' : Number(v).toLocaleString();
function dashPct(now, then) { now = Number(now); then = Number(then); if (!isFinite(now) || !isFinite(then) || then <= 0) return null; return Math.round(100 * (now - then) / then); }
const dashUserName = id => { const u = (typeof USERS !== 'undefined') && USERS.find(x => x.id === id); return u ? u.name : ''; };
function dashGo(clientId, go) {
  // reuse the deep-link opener: group → client → tab
  DEEP = { client: clientId, go: go || 'setup', topic: '' };
  openDeep();
}

// ── data ───────────────────────────────────────────────────────────────────
async function dashLoad(force) {
  if (!force && DASH.rows && Date.now() - DASH.loadedAt < 60000) return DASH.rows;
  const { data, error } = await sb.rpc('seop_dashboard');
  if (error) throw new Error(error.message);
  DASH.rows = Array.isArray(data) ? data : [];
  DASH.loadedAt = Date.now();
  return DASH.rows;
}
function dashMine(rows, team, person) {
  if (!person) return rows;   // a super admin looking at a whole team
  if (team === 'seo') return rows.filter(r => r.strategist_id === person.id);
  if (team === 'am') return rows.filter(r => r.am_email && r.am_email === String(person.email || '').toLowerCase());
  return rows;
}
// report checks: what a digital strategist should look at before a report goes out
function dashReportCheck(r) {
  const flags = []; // [level 'bad'|'warn', text, action]
  const ms = dashMonthStart(0), last = dashMonthStart(-1);
  const s = r.snap;
  if (!s || new Date(s.built_at || s.report_date) < ms) flags.push(['bad', `No report built in ${dashMonthName(ms)} yet`, 'Build it from the Report tab']);
  if (!r.gsc) flags.push(['bad', 'Search Console not connected', 'Connect it under Platform Access']);
  const h = r.health;
  if (r.gsc && h) {
    if (h.status && h.status !== 'success') flags.push(['bad', `Search Console pull failing${h.error ? ': ' + h.error : ''}`, 'Check the property and access']);
    else if (h.ok_at && Date.now() - new Date(h.ok_at) > 10 * DAY_MS) flags.push(['warn', `Search Console last pulled ${dashFmt(h.ok_at)}`, 'Run a fresh pull']);
  }
  if (s) {
    (Array.isArray(s.review_flags) ? s.review_flags : []).forEach(f => flags.push(['warn', String(f).replace(/^./, x => x.toUpperCase()), 'Read the report before it goes out']));
    if (s.review_recommended && !(s.review_flags || []).length) flags.push(['warn', 'Report engine recommends a review', '']);
    if (s.window_ok === false) flags.push(['warn', 'Report window is incomplete', 'Some data is from a partial month']);
    if (r.gsc && s.gsc_connected && Number(s.gsc_impressions) === 0) flags.push(['bad', 'Report shows 0 impressions', 'Data is missing, not zero']);
    // the report's numbers against what Search Console itself says
    if (h && h.status === 'success') {
      const im = Number(s.gsc_impressions), hi = Number(h.impressions), cl = Number(s.gsc_clicks), hc = Number(h.clicks);
      if (im > 0 && hi > 100 && Math.abs(im - hi) / Math.max(im, hi) > 0.35) flags.push(['warn', `Impressions don't match: report ${dashNum(im)}, Search Console ${dashNum(hi)}`, 'Check which window and total the report used']);
      else if (cl > 0 && hc > 20 && Math.abs(cl - hc) / Math.max(cl, hc) > 0.35) flags.push(['warn', `Clicks don't match: report ${dashNum(cl)}, Search Console ${dashNum(hc)}`, 'Check which window and total the report used']);
    }
    const dc = dashPct(s.gsc_clicks, s.gsc_clicks_last_cycle);
    if (dc != null && dc <= -50 && Number(s.gsc_clicks_last_cycle) >= 20) flags.push(['warn', `Clicks down ${Math.abs(dc)}% vs last cycle`, 'Real drop or a data gap? Check before sending']);
  }
  if (r.rep_on) {
    if (!r.rep) flags.push(['warn', 'Reviews not collected yet', 'Run reputation collection']);
    else if (new Date(r.rep.month + 'T00:00:00Z') < last) flags.push(['warn', `Reviews last collected for ${dashMonthName(new Date(r.rep.month + 'T00:00:00Z'))}`, 'Collect this month']);
  }
  if (r.llo_on) {
    if (!r.llo) flags.push(['warn', 'LLO listings data missing', 'Sync LLO']);
    else if (new Date(r.llo.month + 'T00:00:00Z') < last) flags.push(['warn', `LLO data last synced for ${dashMonthName(new Date(r.llo.month + 'T00:00:00Z'))}`, 'Sync LLO']);
    else if (Number(r.llo.attn) > 0) flags.push(['warn', `${r.llo.attn} LLO listing${r.llo.attn > 1 ? 's need' : ' needs'} attention`, 'Open the LLO panel']);
  }
  if (r.gbp && r.gbpm && new Date(r.gbpm.month + 'T00:00:00Z') < dashMonthStart(-2)) flags.push(['warn', `Business Profile stats last pulled for ${dashMonthName(new Date(r.gbpm.month + 'T00:00:00Z'))}`, 'Collect Business Profile stats']);
  const level = flags.some(f => f[0] === 'bad') ? 'bad' : flags.length ? 'warn' : 'ok';
  return { flags, level };
}
function dashSetupStage(r) {
  const su = r.setup || {}, am = su.am || {}, st = su.strat || {};
  if (st.done_at) return ['ok', 'Set up'];
  if (am.done_at) return ['warn', st.opened_at ? 'Strategist setting up' : 'Waiting on strategist'];
  if (am.started_at) return ['warn', 'Intake in progress'];
  return Date.parse(r.created_at) > Date.parse('2026-12-09T00:00:00Z') ? ['bad', 'Intake not started'] : ['ok', 'Live'];
}

// ── styles (console theme tokens, 44idigital.com look) ─────────────────────
function dashStyles() {
  if (document.getElementById('dash-css')) return;
  const s = document.createElement('style'); s.id = 'dash-css';
  s.textContent = `
  #v-home{font-family:'Manrope',system-ui,sans-serif}
  .dh-hero{display:flex;align-items:flex-end;gap:20px;flex-wrap:wrap;margin:4px 0 22px}
  .dh-hero .t{flex:1;min-width:260px}
  .dh-eyebrow{font-size:12px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#629AD0;margin:0 0 8px}
  .dh-h1{font-size:38px;line-height:1.08;letter-spacing:-.02em;font-weight:500;margin:0;color:var(--s-head);text-transform:none;border:0;padding:0}
  .dh-h1 strong{font-weight:800;position:relative;z-index:0;white-space:nowrap}
  .dh-h1 strong::after{content:"";position:absolute;left:-3px;right:-5px;bottom:.06em;height:.26em;background:#A2D29C;z-index:-1;transform:skewX(-12deg);border-radius:2px}
  .dh-sub{color:var(--s-mut);font-size:15px;margin:8px 0 0}
  .dh-switch{display:flex;gap:6px;flex-wrap:wrap;align-items:center;background:var(--s-card);border:1px solid var(--s-border);border-radius:999px;padding:5px}
  .dh-switch button{border:0;background:none;border-radius:999px;padding:7px 14px;font:inherit;font-size:13px;font-weight:700;color:var(--s-mut);cursor:pointer;transition:all .2s}
  .dh-switch button.on{background:#2C4863;color:#fff} .dh-switch button:hover:not(.on){background:var(--s-sunk);color:var(--s-ink)}
  .dh-viewas{display:flex;gap:8px;align-items:center;font-size:13px;color:var(--s-mut)}
  .dh-viewas select{font:inherit;font-size:13px;border:1px solid var(--s-border);border-radius:999px;padding:7px 12px;background:var(--s-card);color:var(--s-ink)}
  .dh-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin:0 0 22px}
  .dh-kpi{background:var(--s-card);border:1px solid var(--s-border);border-radius:20px;padding:16px 18px;box-shadow:0 1px 0 rgba(44,72,99,.04),0 8px 24px -10px rgba(44,72,99,.14);cursor:default;transition:transform .2s,box-shadow .2s;animation:dhUp .45s both}
  .dh-kpi.click{cursor:pointer} .dh-kpi.click:hover{transform:translateY(-2px);box-shadow:0 14px 30px -12px rgba(44,72,99,.25)}
  .dh-kpi b{display:block;font-size:34px;font-weight:800;line-height:1;color:var(--s-head)} .dh-kpi span{display:block;font-size:13px;color:var(--s-mut);margin-top:6px}
  .dh-kpi.bad b{color:var(--dh-bad)} .dh-kpi.warn b{color:var(--dh-warn)} .dh-kpi.good b{color:var(--dh-good)}
  .dh-kpi.navy{background:#2C4863;border-color:#2C4863} .dh-kpi.navy b{color:#fff} .dh-kpi.navy span{color:#B1CCE7}
  .dh-grid{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);gap:18px;align-items:start}
  .dh-card{background:var(--s-card);border:1px solid var(--s-border);border-radius:22px;padding:18px 20px;margin:0 0 18px;box-shadow:0 1px 0 rgba(44,72,99,.04),0 8px 24px -12px rgba(44,72,99,.12);animation:dhUp .5s .05s both}
  .dh-card h3{margin:0 0 4px;font-size:17px;font-weight:800;color:var(--s-head);display:flex;gap:10px;align-items:center}
  .dh-card h3 .n{font-size:12px;font-weight:800;background:var(--s-sunk);color:var(--s-mut);border-radius:999px;padding:2px 9px}
  .dh-card .cs{font-size:13px;color:var(--s-mut);margin:0 0 12px}
  .dh-tabs{display:flex;gap:4px;margin:0 0 14px;border-bottom:1px solid var(--s-border)}
  .dh-tabs button{border:0;background:none;font:inherit;font-size:14px;font-weight:700;color:var(--s-mut);padding:9px 12px;border-bottom:2.5px solid transparent;cursor:pointer;margin-bottom:-1px}
  .dh-tabs button.on{color:var(--s-head);border-bottom-color:#629AD0}
  .dh-tools{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:0 0 12px}
  .dh-pill{border:1.5px solid var(--s-border);background:var(--s-card);border-radius:999px;padding:6px 12px;font:inherit;font-size:12.5px;font-weight:700;color:var(--s-mut);cursor:pointer}
  .dh-pill.on{border-color:#629AD0;color:var(--s-blue-text);background:var(--s-tint-blue)}
  .dh-search{flex:1;min-width:180px;border:1px solid var(--s-border);border-radius:999px;padding:8px 14px;font:inherit;font-size:13px;background:var(--s-card);color:var(--s-ink)}
  .dh-tbl{width:100%;border-collapse:separate;border-spacing:0;font-size:13px}
  .dh-tbl th{text-align:left;font-size:11px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--s-mut);padding:8px 10px;border-bottom:1px solid var(--s-border);white-space:nowrap;position:sticky;top:0;background:var(--s-card)}
  .dh-tbl td{padding:10px;border-bottom:1px solid var(--s-div,var(--s-border));vertical-align:top}
  .dh-tbl tr.row{cursor:pointer;transition:background .15s} .dh-tbl tr.row:hover td{background:var(--s-sunk)}
  .dh-tbl td.num{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
  .dh-tbl .cl b{display:block;color:var(--s-head)} .dh-tbl .cl small{color:var(--s-mut)}
  .dh-st{display:inline-flex;gap:6px;align-items:center;border-radius:999px;padding:3px 10px;font-size:12px;font-weight:700;white-space:nowrap}
  .dh-st.ok{background:var(--s-tint-green);color:var(--s-green-text)} .dh-st.warn{background:var(--s-tint-warn);color:var(--s-warn-text)} .dh-st.bad{background:var(--s-tint-crit);color:var(--dh-bad)} .dh-st.mut{background:var(--s-sunk);color:var(--s-mut)}
  .dh-delta{font-size:11.5px;font-weight:700;margin-left:4px} .dh-delta.up{color:var(--dh-good)} .dh-delta.down{color:var(--dh-bad)}
  .dh-flags{margin:6px 0 0;padding:0;list-style:none} .dh-flags li{font-size:12.5px;margin:3px 0;display:flex;gap:7px;align-items:baseline}
  .dh-flags li.bad{color:var(--dh-bad)} .dh-flags li.warn{color:var(--s-warn-text)} .dh-flags li small{color:var(--s-mut)}
  .dh-ic{display:inline-flex;gap:5px} .dh-ic i{width:22px;height:22px;border-radius:7px;display:inline-flex;align-items:center;justify-content:center;font-size:11px;background:var(--s-sunk);color:var(--s-faint,#9CA8B4)}
  .dh-ic i.on{background:var(--s-tint-green);color:var(--s-green-text)}
  .dh-list{list-style:none;margin:0;padding:0}
  .dh-list li{display:flex;gap:12px;align-items:center;padding:10px 4px;border-top:1px solid var(--s-border);font-size:13.5px}
  .dh-list li:first-child{border-top:0}
  .dh-list .ki{width:32px;height:32px;border-radius:10px;display:flex;align-items:center;justify-content:center;flex:none;background:var(--s-tint-blue);color:#629AD0}
  .dh-list .ki.bad{background:var(--s-tint-crit);color:var(--dh-bad)} .dh-list .ki.warn{background:var(--s-tint-warn);color:var(--s-warn-text)} .dh-list .ki.ok{background:var(--s-tint-green);color:var(--s-green-text)}
  .dh-list .tx{flex:1;min-width:0} .dh-list .tx b{display:block;color:var(--s-head);font-size:13.5px} .dh-list .tx span{color:var(--s-mut);font-size:12.5px}
  .dh-list .when{font-size:12px;color:var(--s-mut);white-space:nowrap;text-align:right}
  .dh-btn{border:0;border-radius:999px;padding:7px 14px;font:inherit;font-weight:700;font-size:12.5px;background:#629AD0;color:#fff;cursor:pointer;white-space:nowrap}
  .dh-btn.ghost{background:var(--s-sunk);color:var(--s-ink)}
  .dh-grp{font-size:11px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:var(--s-mut);margin:14px 0 4px;display:flex;gap:8px;align-items:center}
  .dh-grp.bad{color:var(--dh-bad)}
  .dh-accts{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:14px}
  .dh-acct{background:var(--s-card);border:1px solid var(--s-border);border-radius:20px;padding:16px;cursor:pointer;transition:transform .2s,box-shadow .2s,border-color .2s;animation:dhUp .45s both}
  .dh-acct:hover{transform:translateY(-3px);box-shadow:0 16px 32px -14px rgba(44,72,99,.3);border-color:#629AD0}
  .dh-acct h4{margin:0;font-size:15.5px;font-weight:800;color:var(--s-head)} .dh-acct .g{font-size:12px;color:var(--s-mut);margin:2px 0 10px}
  .dh-acct .row2{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0 0;font-size:12.5px;color:var(--s-mut)}
  .dh-bar{height:6px;background:var(--s-sunk);border-radius:99px;overflow:hidden;margin:10px 0 4px} .dh-bar i{display:block;height:100%;background:linear-gradient(90deg,#629AD0,#A2D29C);border-radius:99px}
  .dh-empty{padding:26px;text-align:center;color:var(--s-mut);font-size:14px}
  .md-greet{display:flex;gap:20px;align-items:center;justify-content:space-between;flex-wrap:wrap;background:#2C4863;color:#fff;border-radius:24px;padding:22px 26px;margin:0 0 18px;box-shadow:0 30px 60px -28px rgba(32,72,101,.55);animation:dhUp .45s both}
  .md-greet h2{margin:0;font-size:28px;font-weight:500;letter-spacing:-.01em;color:#fff;text-transform:none;border:0;padding:0}
  .md-greet h2 strong{font-weight:800;position:relative;z-index:0} .md-greet h2 strong::after{content:"";position:absolute;left:-3px;right:-4px;bottom:.06em;height:.26em;background:#629AD0;z-index:-1;transform:skewX(-12deg)}
  .md-greet p{margin:6px 0 0;color:#C3D4E5;font-size:15px}
  .md-next{display:flex;gap:10px;align-items:center;margin:12px 0 4px;padding:10px 12px;background:var(--s-sunk);border-radius:14px}
  .md-next .lbl{font-size:10.5px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#629AD0} .md-next .tx{flex:1;font-size:13.5px;font-weight:600;color:var(--s-ink)}
  .dh-loading{padding:60px;text-align:center;color:var(--s-mut)}
  /* account drawer */
  .dh-dr-ov{position:fixed;inset:0;background:rgba(15,27,40,.35);z-index:880;animation:dhFade .2s both}
  .dh-dr{position:fixed;top:0;right:0;bottom:0;width:min(760px,100vw);background:var(--s-canvas);z-index:881;box-shadow:-30px 0 60px -20px rgba(15,27,40,.35);display:flex;flex-direction:column;animation:dhSlide .35s cubic-bezier(.2,.7,.2,1) both;font-family:'Manrope',system-ui,sans-serif}
  .dh-dr-h{padding:20px 24px 16px;background:var(--s-card);border-bottom:1px solid var(--s-border);display:flex;gap:14px;align-items:flex-start}
  .dh-dr-h h2{margin:0;font-size:24px;font-weight:800;color:var(--s-head);text-transform:none;border:0;padding:0;letter-spacing:-.01em}
  .dh-dr-h .m{font-size:13px;color:var(--s-mut);margin-top:3px}
  .dh-dr-b{flex:1;overflow:auto;padding:18px 24px 30px}
  .dh-cols{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:0 0 18px}
  .dh-col{background:var(--s-card);border:1px solid var(--s-border);border-radius:18px;padding:12px 14px}
  .dh-col h5{margin:0 0 8px;font-size:11px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;display:flex;gap:7px;align-items:center}
  .dh-col.done h5{color:var(--s-green-text)} .dh-col.doing h5{color:#629AD0} .dh-col.next h5{color:var(--s-mut)}
  .dh-col ul{list-style:none;margin:0;padding:0} .dh-col li{font-size:12.5px;padding:6px 0;border-top:1px solid var(--s-border)} .dh-col li:first-child{border-top:0}
  .dh-col li b{display:block;color:var(--s-ink);font-weight:600} .dh-col li span{color:var(--s-mut);font-size:11.5px}
  .dh-tl{position:relative;margin:0 0 18px;padding-left:18px} .dh-tl::before{content:"";position:absolute;left:5px;top:6px;bottom:6px;width:2px;background:var(--s-border)}
  .dh-tl-m{position:relative;margin:0 0 14px} .dh-tl-m::before{content:"";position:absolute;left:-18px;top:4px;width:12px;height:12px;border-radius:50%;background:var(--s-card);border:2px solid var(--s-border)}
  .dh-tl-m.past::before{background:#A2D29C;border-color:#A2D29C} .dh-tl-m.cur::before{background:#629AD0;border-color:#629AD0;box-shadow:0 0 0 5px rgba(98,154,208,.18)}
  .dh-tl-m h6{margin:0 0 6px;font-size:13px;font-weight:800;color:var(--s-head)} .dh-tl-m h6 span{font-weight:500;color:var(--s-mut);margin-left:6px}
  .dh-chips{display:flex;flex-wrap:wrap;gap:6px}
  .dh-chip{font-size:11.5px;font-weight:600;border-radius:999px;padding:3px 9px;background:var(--s-sunk);color:var(--s-mut);display:inline-flex;gap:5px;align-items:center}
  .dh-chip.delivered,.dh-chip.live{background:var(--s-tint-green);color:var(--s-green-text)} .dh-chip.ready{background:var(--s-tint-blue);color:var(--s-blue-text)} .dh-chip.late{background:var(--s-tint-crit);color:var(--dh-bad)} .dh-chip.skipped{text-decoration:line-through;opacity:.6}
  .dh-feed{list-style:none;margin:0;padding:0}
  .dh-feed li{display:flex;gap:10px;padding:8px 0;border-top:1px solid var(--s-border);font-size:13px} .dh-feed li:first-child{border-top:0}
  .dh-feed li i{color:#629AD0;margin-top:3px;width:16px;text-align:center} .dh-feed li em{margin-left:auto;font-style:normal;color:var(--s-mut);font-size:12px;white-space:nowrap}
  .dh-facts{display:grid;grid-template-columns:repeat(2,1fr);gap:8px 18px;font-size:13px} .dh-facts div b{display:block;font-size:11px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--s-mut)}
  /* view-as banner */
  #viewas-bar{position:fixed;top:0;left:0;right:0;z-index:890;background:#2C4863;color:#fff;font:600 13px 'Manrope',system-ui,sans-serif;display:flex;gap:12px;align-items:center;justify-content:center;padding:8px 14px;box-shadow:0 6px 18px rgba(0,0,0,.2)}
  #viewas-bar button{border:0;border-radius:999px;background:#A2D29C;color:#1B3145;font:inherit;font-weight:800;padding:5px 14px;cursor:pointer}
  #viewas-bar small{opacity:.75;font-weight:500}
  body.viewing-as #v-app{padding-top:38px}
  /* V5.69.0: calmer spacing and the design's My Day */
  .dh-hero{margin:0 0 34px} .dh-kpis{gap:18px;margin:0 0 40px} .dh-kpi{padding:22px 24px;border-radius:22px} .dh-kpi b{font-size:38px}
  .dh-card{padding:26px 28px;margin:0 0 32px} .dh-card h3{font-size:19px} .dh-grid{gap:28px}
  .dh-accts{grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:20px} .dh-acct{padding:22px 22px 18px;border-radius:22px} .dh-acct h4{font-size:16.5px}
  .dh-acct .row2{margin-top:12px} .md-next{margin:16px 0 6px;padding:12px 14px}
  .dh-top{display:flex;gap:16px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin:0 0 22px} .dh-top .dh-eyebrow{margin:0}
  .dh-topr{display:flex;gap:12px;align-items:center;flex-wrap:wrap}
  .dh-refresh{border:1.5px solid var(--s-border,#E1E7EE);background:var(--s-card,#fff);color:var(--s-ink,#1B3145);border-radius:999px;padding:8px 16px;font:inherit;font-size:13px;font-weight:700;display:inline-flex;gap:8px;align-items:center;cursor:pointer;transition:border-color .15s,background .15s}
  .dh-refresh:hover{border-color:#629AD0;background:var(--s-sunk,#F3F6F9)} .dh-refresh i{color:#629AD0}
  .dh-top+.dh-hero{margin-top:0}
  .dh-switch .s{display:none}
  .dh-pill{border:1.5px solid var(--s-border,#E1E7EE);background:var(--s-card,#fff);color:var(--s-ink,#1B3145)!important;border-radius:999px;padding:9px 16px;font-size:13.5px;font-weight:700;display:inline-flex;gap:8px;align-items:center;white-space:nowrap;text-decoration:none!important;transition:border-color .15s,background .15s}
  .dh-pill:hover{border-color:#629AD0;background:var(--s-sunk,#F3F6F9)} .dh-pill i{color:#629AD0}
  @media (max-width:760px){.cal-week .cal-day{min-height:0}}
  @media (max-width:640px){
    .dh-top{display:grid;grid-template-columns:1fr auto;gap:12px 10px;align-items:center;margin:0 0 20px}
    .dh-topr{display:contents}
    .dh-top .dh-eyebrow{grid-column:1;grid-row:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .dh-refresh{grid-column:2;grid-row:1;width:40px;height:40px;padding:0;justify-content:center;font-size:0;gap:0} .dh-refresh i{font-size:15px}
    .dh-switch{grid-column:1/-1;grid-row:2;flex-wrap:nowrap;width:100%;box-sizing:border-box;gap:2px}
    .dh-switch button{flex:1 1 0;min-width:0;padding:9px 6px;white-space:nowrap}
    .dh-switch .l{display:none} .dh-switch .s{display:inline}
  }
  .md-hero{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:40px;align-items:center;background:#2C4863;color:#fff;border-radius:28px;padding:44px 48px;margin:0 0 36px;box-shadow:0 40px 80px -40px rgba(32,72,101,.6);position:relative;overflow:hidden;animation:dhUp .45s both}
  .md-hero::after{content:"";position:absolute;right:-120px;top:-120px;width:360px;height:360px;border-radius:50%;background:radial-gradient(circle,rgba(98,154,208,.35),transparent 70%);pointer-events:none}
  .md-hero h2{margin:0 0 14px;font-size:44px;line-height:1.06;font-weight:500;letter-spacing:-.02em;color:#fff;text-transform:none;border:0;padding:0}
  .md-hero h2 strong{font-weight:800;position:relative;z-index:0} .md-hero h2 strong::after{content:"";position:absolute;left:-3px;right:-5px;bottom:.06em;height:.26em;background:#629AD0;z-index:-1;transform:skewX(-12deg)}
  .md-hero p{margin:0 0 26px;color:#C3D4E5;font-size:17px;line-height:1.5} .md-hero p b{color:#fff}
  .md-hero .go{border:0;border-radius:999px;padding:14px 24px;font:inherit;font-weight:700;font-size:15px;background:#629AD0;color:#fff;cursor:pointer;display:inline-flex;gap:10px;align-items:center;transition:background .2s} .md-hero .go:hover{background:#4F88BF}
  .md-today{list-style:none;margin:0;padding:6px 0;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.1);border-radius:20px;position:relative;z-index:1}
  .md-today li{display:flex;align-items:center;gap:14px;padding:12px 18px;cursor:pointer;border-radius:14px;transition:background .15s} .md-today li:hover{background:rgba(255,255,255,.07)}
  .md-today .n{font-weight:800;font-size:17px;color:#B1CCE7;width:18px;flex:none} .md-today .t{flex:1;min-width:0;font-size:14px;line-height:1.3} .md-today .t b{display:block;font-weight:700;color:#fff} .md-today .t span{color:#C3D4E5;font-size:13px}
  .md-today .tag{font-size:10.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;padding:4px 9px;border-radius:999px;flex:none;background:rgba(255,255,255,.12);color:#fff}
  .md-today .tag.bad{background:#E1483B} .md-today .tag.warn{background:#F4C26B;color:#3B2A06} .md-today .tag.blue{background:#629AD0}
  .md-today .chev{color:rgba(255,255,255,.4);font-size:12px}
  .md-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:20px;margin:0 0 44px}
  .md-kpi{background:var(--s-card);border:1px solid var(--s-border);border-radius:22px;padding:24px 24px 20px;cursor:pointer;transition:transform .2s,box-shadow .2s;animation:dhUp .45s both}
  .md-kpi:hover{transform:translateY(-2px);box-shadow:0 18px 36px -20px rgba(44,72,99,.35)}
  .md-kpi .top{display:flex;justify-content:space-between;align-items:flex-start} .md-kpi b{font-size:42px;font-weight:800;line-height:1;color:var(--s-head)} .md-kpi .top i{width:38px;height:38px;border-radius:12px;background:var(--s-tint-blue);color:#629AD0;display:flex;align-items:center;justify-content:center}
  .md-kpi .l{font-size:14.5px;font-weight:700;color:var(--s-ink);margin-top:12px} .md-kpi .s{font-size:12.5px;color:var(--s-mut);margin-top:3px;min-height:16px} .md-kpi .s.bad{color:var(--dh-bad);font-weight:700}
  .md-sec{margin:0 0 48px;scroll-margin-top:90px}
  .md-sec-h{display:flex;gap:16px;align-items:flex-end;justify-content:space-between;flex-wrap:wrap;margin:0 0 20px}
  .md-sec-h .dh-eyebrow{display:flex;gap:8px;align-items:center} .md-sec-h .dh-eyebrow.bad{color:var(--dh-bad)} .md-sec-h .dh-eyebrow.warn{color:var(--dh-warn)}
  .md-sec-h h2{margin:0;font-size:30px;font-weight:500;letter-spacing:-.015em;color:var(--s-head);text-transform:none;border:0;padding:0}
  .md-sec-h h2 .hl{font-weight:800;position:relative;z-index:0} .md-sec-h h2 .hl::after{content:"";position:absolute;left:-3px;right:-5px;bottom:.06em;height:.28em;background:#A2D29C;z-index:-1;transform:skewX(-12deg);border-radius:2px}
  .md-sec-h p{margin:6px 0 0;color:var(--s-mut);font-size:14.5px} .md-sec-h .cnt{font-size:13px;color:var(--s-mut);font-weight:600}
  .md-week{background:var(--s-card);border:1px solid var(--s-border);border-radius:26px;padding:30px 30px 24px;box-shadow:0 1px 0 rgba(44,72,99,.04),0 10px 30px -18px rgba(44,72,99,.18)}
  .md-ontrack{display:flex;align-items:center;gap:16px;padding:20px 24px;border-radius:22px;background:var(--s-card);border:1px solid var(--s-border);flex-wrap:wrap;font-size:15px;color:var(--s-ink)}
  .md-ontrack i{color:var(--s-green-text);font-size:19px} .md-ontrack span{flex:1}
  .md-ns{border:1.5px solid #629AD0;border-radius:26px;padding:28px 30px;background:linear-gradient(180deg,var(--s-tint-blue),transparent 70%)}
  @media (max-width:1100px){.md-hero{grid-template-columns:1fr;padding:32px 28px}.md-kpis{grid-template-columns:1fr 1fr}.md-hero h2{font-size:34px}}
  @media (max-width:600px){.md-kpis{grid-template-columns:1fr}.md-sec-h h2{font-size:24px}}
  @keyframes dhUp{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
  @keyframes dhFade{from{opacity:0}to{opacity:1}} @keyframes dhSlide{from{transform:translateX(40px);opacity:0}to{transform:none;opacity:1}}
  @media (prefers-reduced-motion:reduce){#v-home *,.dh-dr,.dh-dr-ov{animation:none!important;transition:none!important}}
  @media (max-width:1000px){.dh-grid{grid-template-columns:1fr}.dh-cols{grid-template-columns:1fr}.dh-h1{font-size:30px}.dh-facts{grid-template-columns:1fr}}
  /* V5.75 polish: status colours that stay readable in dark mode */
  body{--dh-bad:#C0392B;--dh-warn:#B7791F;--dh-good:#4E9A46}
  body[data-theme=dark]{--dh-bad:#F2877C;--dh-warn:#EBB672;--dh-good:#8CC985}
  .dh-card .cs{border:0;border-radius:0;padding:0;background:none}
  .dh-kpis{grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}
  .dh-kpi.navy small{color:#B1CCE7!important}
  .dh-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px}
  .dh-dr .dh-card{padding:22px 22px}
  .dh-dr .dh-facts .dh-st{margin-top:3px}
  .dh-tl{padding-left:24px} .dh-tl::before{left:6px}
  .dh-tl-m::before{box-sizing:border-box;left:-24px;top:3px;width:14px;height:14px}
  @media (max-width:760px){#v-home .cal-week .cal-day{min-height:0} .dh-dr .dh-grid{grid-template-columns:minmax(0,1fr)!important;gap:0}}
  @media (max-width:640px){
    .dh-card{padding:20px 16px;border-radius:20px}
    .dh-card .dh-tools .dh-pill{padding:7px 12px;font-size:13px}
    .dh-tbl td.cl{min-width:200px}
    .dh-kpi{padding:18px 18px} .dh-kpi b{font-size:32px}
    .md-hero{padding:26px 18px;gap:24px;border-radius:24px}
    .md-today li{display:grid;grid-template-columns:18px minmax(0,1fr) auto;column-gap:12px;row-gap:6px;padding:12px}
    .md-today .n{grid-row:1/span 2;align-self:center}
    .md-today .t{grid-column:2;grid-row:1}
    .md-today .tag{grid-column:2;grid-row:2;justify-self:start}
    .md-today .chev{grid-column:3;grid-row:1/span 2;align-self:center}
    .md-week{padding:16px 14px;border-radius:22px}
    .md-week .cal-tray{padding:10px}
    .md-ns{padding:22px 16px;border-radius:22px}
    .md-ontrack{padding:16px 18px}
    .md-sec{margin-bottom:40px}
    .dh-dr-h{position:relative;flex-wrap:wrap;padding:16px 16px 14px;gap:10px}
    .dh-dr-h>div:first-child{flex:1 1 100%!important;padding-right:48px}
    .dh-dr-h h2{font-size:21px}
    .dh-dr-h .dh-btn.ghost{position:absolute;top:14px;right:14px;width:38px;height:38px;padding:0}
    .dh-dr-b{padding:14px 16px 28px}
    .dh-dr .dh-kpis{grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:10px}
    .dh-dr .dh-kpi{padding:14px 16px} .dh-dr .dh-kpi b{font-size:28px}
    .dh-dr .dh-card{padding:18px 16px}
  }
  @media (max-width:600px){.md-kpis{grid-template-columns:1fr 1fr;gap:12px;margin-bottom:36px}.md-kpi{padding:18px 16px 16px}.md-kpi b{font-size:32px}.md-kpi .top i{width:32px;height:32px;border-radius:10px}.md-kpi .l{font-size:13.5px}}
  `;
  document.head.appendChild(s);
}

// ── page ───────────────────────────────────────────────────────────────────
async function renderHome(force) {
  dashStyles();
  const el = document.getElementById('home-body'); if (!el) return;
  const person = dashPerson();
  if (!DASH.team || (!dashIsAdmin() && DASH.team !== dashTeamOf(person))) DASH.team = dashTeamOf(person);
  if (me.viewing) DASH.team = dashTeamOf(person);
  if (!DASH.rows || force) el.innerHTML = '<div class="dh-loading"><i class="fa-solid fa-circle-notch fa-spin"></i> Loading your dashboard…</div>';
  let rows;
  try { rows = await dashLoad(force); }
  catch (e) { el.innerHTML = `<div class="dh-empty"><i class="fa-solid fa-triangle-exclamation" style="color:var(--dh-warn)"></i> Couldn't load the dashboard: ${esc(e.message)}<div style="margin-top:14px"><button type="button" class="dh-btn" onclick="renderHome(true)"><i class="fa-solid fa-rotate"></i> Try again</button></div></div>`; return; }
  const team = DASH.team;
  const hour = Number(new Date().toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: 'America/Chicago' }));
  const hello = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const first = String(person.name || '').split(' ')[0] || 'there';
  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'America/Chicago' });
  // V5.74.0: one header on every dashboard: the eyebrow on the left, the team
  // switcher (admins) and a Refresh button on the right. View as lives on Admin.
  const switcher = dashIsAdmin() && !me.viewing ? `<div class="dh-switch">${Object.entries(DASH_TEAMS).map(([k, l]) => `<button class="${team === k ? 'on' : ''}" onclick="DASH.team='${k}';renderHome()"><span class="l">${k === 'admin' ? 'Everything' : l + 's'}</span><span class="s">${({ admin: 'All', digital: 'Digital', seo: 'SEO', am: 'AMs' })[k] || l}</span></button>`).join('')}</div>` : '';
  const heads = {
    admin: [`${hello}, <strong>${esc(first)}</strong>.`, `${today}. Everything across the platform, in one place.`],
    digital: [`Reporting for <strong>${esc(dashMonthName(dashMonthStart(-1)))}</strong>`, `${today}. Check each client's report before it goes out, and see who has what.`],
    seo: [`${hello}, <strong>${esc(first)}</strong>.`, `${today}. Here's what your clients need from you.`],
    am: [`${hello}, <strong>${esc(first)}</strong>.`, `${today}. Here's where every one of your accounts stands.`],
  };
  const eyebrow = me.viewing ? `${esc(person.name)} · ${esc(DASH_TEAMS[team])} dashboard` : `${esc(DASH_TEAMS[team])} dashboard`;
  // a super admin on the SEO or AM tab (not viewing as anyone) sees the whole team
  const everyone = dashIsAdmin() && !me.viewing && (team === 'seo' || team === 'am');
  if (everyone) heads[team] = [team === 'seo' ? 'Every SEO strategist\'s <strong>week</strong>' : 'Every <strong>account</strong>',
    `${today}. The whole team at once. To see one person's dashboard exactly, use View as on Admin.`];
  DASH.greet = { hello, first };
  let body = '';
  try {
    if (team === 'digital') body = dashDigital(rows);
    else if (team === 'seo') body = await dashSeo(rows, everyone ? null : person);
    else if (team === 'am') body = dashAm(rows, everyone ? null : person);
    else body = await dashSeo(rows, null);   // V5.69.0: "Everything" is the whole team's My Day (workload tables moved to Admin)
  } catch (e) { console.error(e); body = `<div class="dh-empty">Something went wrong building this dashboard: ${esc(e.message)}</div>`; }
  const top = `<div class="dh-top"><div class="dh-eyebrow">${eyebrow}</div><div class="dh-topr">${switcher}<button type="button" class="dh-refresh" onclick="renderHome(true)" title="Reload the dashboard"><i class="fa-solid fa-rotate"></i> Refresh</button></div></div>`;
  if (team === 'seo' || team === 'admin') { el.innerHTML = top + body; return; }
  el.innerHTML = `${top}<div class="dh-hero"><div class="t"><h1 class="dh-h1">${heads[team][0]}</h1><p class="dh-sub">${heads[team][1]}</p></div></div>${body}`;
}
const dashKpi = (n, label, cls, onclick) => `<div class="dh-kpi ${cls || ''}${onclick ? ' click' : ''}" ${onclick ? `onclick="${onclick}"` : ''}><b>${n}</b><span>${label}</span></div>`;
const dashIcons = r => `<span class="dh-ic" title="Search Console · Business Profile · Analytics · WordPress connector · LLO · Reputation">
  <i class="${r.gsc ? 'on' : ''}" title="Search Console"><i class="fa-brands fa-google" style="background:none;width:auto;height:auto"></i></i>
  <i class="${r.gbp ? 'on' : ''}" title="Business Profile"><i class="fa-solid fa-store" style="background:none;width:auto;height:auto"></i></i>
  <i class="${r.ga4 ? 'on' : ''}" title="Analytics"><i class="fa-solid fa-chart-line" style="background:none;width:auto;height:auto"></i></i>
  <i class="${r.wp_key && r.wp ? 'on' : ''}" title="WordPress connector"><i class="fa-brands fa-wordpress" style="background:none;width:auto;height:auto"></i></i>
  <i class="${r.llo_on ? 'on' : ''}" title="LLO"><i class="fa-solid fa-map-pin" style="background:none;width:auto;height:auto"></i></i>
  <i class="${r.rep_on ? 'on' : ''}" title="Reputation"><i class="fa-solid fa-star" style="background:none;width:auto;height:auto"></i></i></span>`;

// ── Digital strategists: report check + who has what ───────────────────────
function dashDigital(rows) {
  const checks = rows.map(r => ({ r, ...dashReportCheck(r) }));
  const ms = dashMonthStart(0);
  const built = checks.filter(x => x.r.snap && new Date(x.r.snap.built_at || x.r.snap.report_date) >= ms).length;
  const bad = checks.filter(x => x.level === 'bad').length, warn = checks.filter(x => x.level === 'warn').length;
  const tabs = `<div class="dh-tabs"><button class="${DASH.tab === 'check' ? 'on' : ''}" onclick="DASH.tab='check';renderHome()">Report check</button><button class="${DASH.tab === 'who' ? 'on' : ''}" onclick="DASH.tab='who';renderHome()">Who has what</button></div>`;
  const kpis = `<div class="dh-kpis">${dashKpi(`${built}<small style="font-size:16px;color:var(--s-mut)"> / ${rows.length}</small>`, `reports built in ${dashMonthName(ms)}`, 'navy')}
    ${dashKpi(bad, 'need fixing before they go out', bad ? 'bad' : 'good', "DASH.tab='check';DASH.filter='bad';renderHome()")}
    ${dashKpi(warn, 'worth a second look', warn ? 'warn' : 'good', "DASH.tab='check';DASH.filter='warn';renderHome()")}
    ${dashKpi(checks.filter(x => x.level === 'ok').length, 'look good', 'good', "DASH.tab='check';DASH.filter='ok';renderHome()")}
    ${dashKpi(rows.filter(r => r.llo_on).length, 'clients on LLO')}${dashKpi(rows.filter(r => r.rep_on).length, 'clients with reviews tracked')}</div>`;
  const q = DASH.q.toLowerCase();
  const match = x => !q || [x.r.name, x.r.url, x.r.group].some(v => String(v || '').toLowerCase().includes(q));
  if (DASH.tab === 'who') {
    const list = rows.filter(r => match({ r }));
    return kpis + `<div class="dh-card">${tabs}<div class="dh-tools"><input class="dh-search" placeholder="Search clients or partner groups" value="${esc(DASH.q)}" oninput="DASH.q=this.value;clearTimeout(DASH.qt);DASH.qt=setTimeout(()=>renderHome(),250)"></div>
      <div style="overflow:auto;max-height:68vh"><table class="dh-tbl"><thead><tr><th>Client</th><th>Plan</th><th>Add-ons</th><th>Connected</th><th>Strategist</th><th>Account manager</th><th>Contract</th></tr></thead><tbody>
      ${list.map(r => `<tr class="row" onclick="dashGo('${esc(r.id)}','report')"><td class="cl"><b>${esc(r.name)}</b><small>${esc(r.group || '')} · ${esc(r.url || '')}</small></td>
        <td>${esc(typeof planLabel === 'function' ? planLabel(r.tier) : r.tier || '')}</td><td>${esc((r.addons || []).join(', ') || '—')}</td><td>${dashIcons(r)}</td>
        <td>${esc(dashUserName(r.strategist_id) || '—')}</td><td>${esc(r.am_name || '—')}</td><td style="white-space:nowrap">${r.evergreen ? 'Evergreen' : r.end ? 'Ends ' + esc(dashFmt(r.end + 'T12:00:00Z')) : '—'}</td></tr>`).join('') || '<tr><td colspan="7" class="dh-empty">No matches</td></tr>'}
      </tbody></table></div></div>`;
  }
  const f = DASH.filter;
  const list = checks.filter(x => match(x) && (f === 'all' || (f === 'attn' ? x.level !== 'ok' : x.level === f)))
    .sort((a, b) => ({ bad: 0, warn: 1, ok: 2 }[a.level] - { bad: 0, warn: 1, ok: 2 }[b.level]) || String(a.r.name).localeCompare(String(b.r.name)));
  const delta = (now, then) => { const p = dashPct(now, then); return p == null ? '' : `<span class="dh-delta ${p >= 0 ? 'up' : 'down'}">${p >= 0 ? '+' : ''}${p}%</span>`; };
  const pills = [['attn', 'Needs a look'], ['bad', 'Fix first'], ['warn', 'Second look'], ['ok', 'Looks good'], ['all', 'All']];
  return kpis + `<div class="dh-card">${tabs}
    <div class="dh-tools">${pills.map(([k, l]) => `<button class="dh-pill ${f === k ? 'on' : ''}" onclick="DASH.filter='${k}';renderHome()">${l}</button>`).join('')}
      <input class="dh-search" placeholder="Search clients or partner groups" value="${esc(DASH.q)}" oninput="DASH.q=this.value;clearTimeout(DASH.qt);DASH.qt=setTimeout(()=>renderHome(),250)"></div>
    <p class="cs">What each report will show, checked against Search Console, reviews, LLO and Business Profile data. Click a client to open its report.</p>
    <div style="overflow:auto;max-height:70vh"><table class="dh-tbl"><thead><tr><th>Client</th><th>Status</th><th class="num">Clicks</th><th class="num">Impressions</th><th class="num">Keywords</th><th class="num">Reviews</th><th class="num">LLO live</th><th class="num">GBP calls</th><th>Report built</th></tr></thead><tbody>
    ${list.map(x => { const r = x.r, s = r.snap || {};
      return `<tr class="row" onclick="dashGo('${esc(r.id)}','report')"><td class="cl"><b>${esc(r.name)}</b><small>${esc(r.group || '')}</small>
          ${x.flags.length ? `<ul class="dh-flags">${x.flags.map(fl => `<li class="${fl[0]}"><i class="fa-solid ${fl[0] === 'bad' ? 'fa-circle-xmark' : 'fa-triangle-exclamation'}"></i><span>${esc(fl[1])}${fl[2] ? ` <small>· ${esc(fl[2])}</small>` : ''}</span></li>`).join('')}</ul>` : ''}</td>
        <td><span class="dh-st ${x.level}">${x.level === 'ok' ? 'Looks good' : x.level === 'bad' ? 'Fix first' : 'Second look'}</span></td>
        <td class="num">${dashNum(s.gsc_clicks)}${delta(s.gsc_clicks, s.gsc_clicks_last_cycle)}</td>
        <td class="num">${dashNum(s.gsc_impressions)}${delta(s.gsc_impressions, s.gsc_impressions_last_cycle)}</td>
        <td class="num">${dashNum(s.ranking_keywords)}${s.ranking_keywords_delta ? `<span class="dh-delta ${s.ranking_keywords_delta > 0 ? 'up' : 'down'}">${s.ranking_keywords_delta > 0 ? '+' : ''}${s.ranking_keywords_delta}</span>` : ''}</td>
        <td class="num">${r.rep ? `${dashNum(r.rep.total)} <small style="color:var(--s-mut)">${r.rep.rating ? '★ ' + Number(r.rep.rating).toFixed(1) : ''}</small>` : '—'}</td>
        <td class="num">${r.llo ? `${dashNum(r.llo.live)}/${dashNum(r.llo.total)}` : '—'}</td>
        <td class="num">${r.gbpm ? dashNum(r.gbpm.calls) : '—'}</td>
        <td style="white-space:nowrap">${s.built_at ? esc(dashFmt(s.built_at)) : '<span class="dh-st bad">Not built</span>'}</td></tr>`; }).join('') || '<tr><td colspan="9" class="dh-empty">Nothing here. Nice.</td></tr>'}
    </tbody></table></div></div>`;
}

// ── SEO strategists: My Day (redesign screen 1) ────────────────────────────
// Navy "what needs you" card, a numbers strip, a draggable This week strip,
// and client lanes (needs a fix, ending soon, due this week, waiting, on track),
// each card with ONE next step and the button that does it.
function dashNext(r) {
  const su = r.setup || {}, am = su.am || {}, st = su.strat || {};
  const blockers = [];
  if (am.done_at && !st.done_at) blockers.push(['fa-handshake', st.opened_at ? 'Setup not finished' : 'New account to set up', 'Guided setup', 'guide', st.opened_at ? 'Finish setup' : 'New account']);
  if (!r.gsc) blockers.push(['fa-google', 'Search Console not connected', 'Connect', 'access', 'Connect Google']);
  if (r.push && r.push.ok === false) blockers.push(['fa-paper-plane', 'Last send to the site failed', 'Try again', 'content', 'Send failed']);
  if (r.health && r.health.status && r.health.status !== 'success') blockers.push(['fa-triangle-exclamation', 'Google access needed for Search Console data', 'Check it', 'access', 'Google access needed']);
  // requests the client hasn't acted on for more than 14 days (Setup → Connections)
  const conn = su.conn || {}, still = { gsc: !r.gsc, gbp: !r.rep_on, ga4: !r.ga4, site: !(r.wp && r.wp_key) };
  Object.entries(conn).forEach(([k, v]) => { const d = v && v.requested_at ? Math.floor((Date.now() - Date.parse(v.requested_at)) / 864e5) : 0;
    if (d > 14 && still[k]) blockers.push(['fa-hourglass-end', `Waiting on the client ${d} days: ${{ gsc: 'Search Console', gbp: 'Business Profile', ga4: 'Analytics', site: 'website connector' }[k] || k}`, 'Chase it', 'access', 'Waiting on client']); });
  const endDays = r.end && !r.evergreen ? Math.round((Date.parse(r.end) - Date.now()) / 864e5) : null;
  let next;
  if (blockers.length) next = { lane: 'blocked', text: blockers[0][1], btn: blockers[0][2], go: blockers[0][3], score: 100 };
  else if (endDays != null && endDays <= 45 && endDays >= -14) next = { lane: 'ending', text: endDays >= 0 ? `Contract ends in ${endDays} day${endDays === 1 ? '' : 's'}. Plan the renewal.` : `Contract ended ${-endDays} days ago`, btn: 'Open report', go: 'report', score: 80 - Math.max(0, endDays) / 2 };
  else if (r.dl.overdue) next = { lane: 'week', text: `Catch up ${r.dl.overdue} overdue item${r.dl.overdue > 1 ? 's' : ''}`, btn: 'Open the plan', go: 'calendar', score: 60 + r.dl.overdue };
  else if (r.topics_waiting) next = { lane: 'week', text: `Approve ${r.topics_waiting} new topic${r.topics_waiting > 1 ? 's' : ''} so they can be written`, btn: 'Approve topics', go: 'content', score: 50 + Math.min(20, r.topics_waiting) };
  else if (r.to_approve) next = { lane: r.dl.week ? 'week' : 'ok', text: `Approve ${r.to_approve} draft${r.to_approve > 1 ? 's' : ''}`, btn: 'Review drafts', go: 'content', score: 40 + Math.min(20, r.to_approve) };
  else if (r.dl.week) next = { lane: 'week', text: `${r.dl.week} item${r.dl.week > 1 ? 's' : ''} due this week${r.dl.next_due ? `, next ${dashFmt(r.dl.next_due)}` : ''}`, btn: 'Open the plan', go: 'calendar', score: 30 };
  else if (am.started_at && !am.done_at) next = { lane: 'waiting', text: 'Waiting on the account manager\'s intake', btn: 'View intake', go: 'intake', score: 10 };
  else next = { lane: 'ok', text: r.dl.next_due ? `On track. Next due ${dashFmt(r.dl.next_due)}` : 'On track', btn: 'Open', go: 'calendar', score: 0 };
  return { ...next, blockers, endDays };
}
function dashClientCard(r, n, i) {
  const st = dashSetupStage(r), m = Number((r.snap || {}).program_month) || null;
  const len = r.evergreen ? null : (r.start && r.end ? Math.max(1, Math.round((Date.parse(r.end) - Date.parse(r.start)) / (30.4 * 864e5))) : null);
  const monthPill = m ? `<span class="dh-st ${n.endDays != null && n.endDays < 0 ? 'bad' : n.endDays != null && n.endDays <= 45 ? 'warn' : 'mut'}">Month ${m}${len ? ' of ' + len : ''}</span>` : '';
  const site = r.wp && r.wp_key ? '<span class="dh-st ok"><i class="fa-solid fa-circle" style="font-size:7px"></i> Website connected</span>' : r.wp ? '<span class="dh-st warn">Connector not confirmed</span>' : '<span class="dh-st mut">Placed by hand</span>';
  const done = r.dl.delivered_month + r.live_month;
  return `<div class="dh-acct md-card" style="animation-delay:${Math.min(i, 12) * 30}ms" onclick="dashGo('${esc(r.id)}','${n.go}')">
    <div style="display:flex;gap:8px;justify-content:space-between;align-items:flex-start"><div style="min-width:0"><h4>${esc(r.name)}</h4><div class="g">${esc(r.group || '')} · ${esc(typeof planLabel === 'function' ? planLabel(r.tier) : r.tier || '')}</div></div>${monthPill}</div>
    <div class="row2" style="margin-top:2px">${site}${r.snap && new Date(r.snap.built_at) >= dashMonthStart(0) ? '<span class="dh-st ok">Report built</span>' : ''}</div>
    <div class="md-next"><span class="lbl">Next</span><span class="tx">${esc(n.text)}</span><button class="dh-btn" onclick="event.stopPropagation();dashGo('${esc(r.id)}','${n.go}')">${esc(n.btn)} <i class="fa-solid fa-arrow-right"></i></button></div>
    ${n.blockers.length > 1 ? `<div class="row2" style="color:var(--dh-warn)"><i class="fa-solid fa-triangle-exclamation"></i> ${esc(n.blockers.slice(1, 3).map(b => b[1]).join(' · '))}${n.blockers.length > 3 ? ` +${n.blockers.length - 3} more` : ''}</div>` : ''}
    <div class="row2"><span>This month: <b style="color:var(--s-ink)">${done}</b> done · <b style="color:var(--s-ink)">${r.dl.week}</b> due this week${r.dl.overdue ? ` · <span style="color:var(--dh-bad)"><b>${r.dl.overdue}</b> overdue</span>` : ''}${r.to_approve ? ` · ${r.to_approve} to approve` : ''}</span></div></div>`;
}
async function dashSeo(rows, person) {
  const mine = dashMine(rows, 'seo', person);
  const ids = mine.map(r => r.id);
  let items = [];
  if (ids.length) {
    const until = new Date(Date.now() + 7 * 864e5).toISOString();
    const { data } = await sb.from('deliverables').select(typeof CAL_COLS !== 'undefined' ? CAL_COLS : 'id,client_id,name,kind,engine,state,due_at,topic_id')
      .in('client_id', ids).not('due_at', 'is', null).lt('due_at', until).not('state', 'in', '(delivered,skipped)').order('due_at').limit(500);
    items = data || [];
  }
  if (typeof calStyles === 'function') calStyles();
  const nameOf = id => (mine.find(r => r.id === id) || {}).name || '';
  const startToday = new Date(new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' }) + 'T00:00:00-06:00').getTime();
  const overdue = items.filter(d => Date.parse(d.due_at) < startToday);
  const today = items.filter(d => Date.parse(d.due_at) >= startToday && Date.parse(d.due_at) < startToday + 864e5);
  // the calendar module drives the strip (drag a chip to another day)
  if (typeof CAL !== 'undefined') { CAL.items = items; CAL.ctx = { kind: 'week', rerender: () => { DASH.rows = null; renderHome(); } }; }
  const cards = mine.map(r => ({ r, n: dashNext(r) })).sort((a, b) => b.n.score - a.n.score);
  const lanes = [['blocked', 'Needs a fix · campaign still running', 'warn'], ['ending', 'Ending soon', 'warn'], ['week', 'Due this week', ''], ['waiting', 'Waiting on someone else', 'mut'], ['ok', 'On track', 'ok']];
  const needs = overdue.length + today.length + cards.filter(x => x.n.lane === 'blocked' || x.n.lane === 'ending').length;
  const top = cards[0];
  const approve = mine.reduce((s, r) => s + (r.to_approve || 0), 0), week = items.length - overdue.length;
  const ending = cards.filter(x => x.n.lane === 'ending').length;
  const noStrat = !person ? rows.filter(r => !r.strategist_id) : [];
  const g = DASH.greet || { hello: 'Hello', first: '' };
  const topicsWaiting = mine.reduce((s, r) => s + (r.topics_waiting || 0), 0);
  const tagOf = x => { const r = x.r, n = x.n;
    if (n.lane === 'blocked') { const b = n.blockers[0] || []; return [b[4] === 'Send failed' ? 'bad' : 'warn', b[4] || 'Needs a fix']; }
    if (n.lane === 'ending') return n.endDays != null && n.endDays < 0 ? ['bad', 'Ended'] : ['warn', `Ends in ${n.endDays} days`];
    if (r.dl.overdue) return ['bad', `${r.dl.overdue} overdue`];
    if (r.topics_waiting) return ['blue', 'Topics'];
    if (r.to_approve) return ['blue', 'Drafts'];
    if (r.dl.today) return ['warn', 'Due today'];
    return ['', 'This week']; };
  const ranked = cards.filter(x => x.n.score > 0);
  const heroList = ranked.slice(0, 5).map((x, i) => { const t = tagOf(x);
    return `<li onclick="dashGo('${esc(x.r.id)}','${x.n.go}')"><span class="n">${i + 1}</span><span class="t"><b>${esc(x.r.name)}</b><span>${person || !dashUserName(x.r.strategist_id) ? esc(x.n.text) : esc(x.n.text.replace(/\.$/, '')) + ' · ' + esc(dashUserName(x.r.strategist_id))}</span></span><span class="tag ${t[0]}">${esc(t[1])}</span><i class="fa-solid fa-chevron-right chev"></i></li>`; }).join('')
    + (ranked.length > 5 ? `<li onclick="document.getElementById('md-lanes').scrollIntoView({behavior:'smooth'})"><span class="n">+</span><span class="t"><b>Plus ${ranked.length - 5} more</b><span>${person ? 'Further down this page' : 'Across the team, further down this page'}</span></span><i class="fa-solid fa-chevron-right chev"></i></li>` : '');
  const greet = `<div class="md-hero"><div style="position:relative;z-index:1"><div class="dh-eyebrow" style="color:#B1CCE7">${esc(g.hello)}${g.first ? ', ' + esc(g.first) : ''}</div>
      <h2>${needs ? `${needs} thing${needs === 1 ? '' : 's'} <strong>need${needs === 1 ? 's' : ''}</strong> ${person ? 'you' : 'the team'} today.` : 'Nothing <strong>urgent</strong> today.'}</h2>
      <p>${top && top.n.score > 0 ? `Start with <b>${esc(top.r.name)}</b>. ${esc(top.n.text.replace(/\.$/, ''))}.` : 'Everyone\'s on track. Nice.'}</p>
      ${top && top.n.score > 0 ? `<button class="go" onclick="dashGo('${esc(top.r.id)}','${top.n.go}')">${esc(top.n.btn)} <i class="fa-solid fa-arrow-right"></i></button>` : ''}</div>
    ${heroList ? `<ol class="md-today">${heroList}</ol>` : ''}</div>`;
  const kpi = (n, label, sub, icon, lane, subCls) => `<div class="md-kpi" onclick="${lane ? `(document.getElementById('md-${lane}')||document.getElementById('md-lanes')).scrollIntoView({behavior:'smooth'})` : "navigate('calendar')"}"><div class="top"><b>${n}</b><i class="fa-regular ${icon}"></i></div><div class="l">${label}</div><div class="s ${subCls || ''}">${sub || ''}</div></div>`;
  const kpis = `<div class="md-kpis">${kpi(approve, 'drafts to review', approve ? 'Read and approve them on Write content' : 'Nothing waiting', 'fa-file-lines', 'week')}
    ${kpi(topicsWaiting, 'topics to approve', topicsWaiting ? 'Nothing is written until they\'re approved' : 'All caught up', 'fa-lightbulb', 'week')}
    ${kpi(week, 'items due this week', overdue.length ? `${overdue.length} overdue` : 'None overdue', 'fa-calendar', '', overdue.length ? 'bad' : '')}
    ${kpi(ending, 'contracts ending in 45 days', ending ? 'Plan the renewals' : 'None coming up', 'fa-hourglass', 'ending')}</div>`;
  const mon = new Date(startToday), sun = new Date(startToday + 6 * 864e5);
  const fmtD = d => d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'America/Chicago' });
  const strip = `<section class="md-sec"><div class="md-sec-h"><div><div class="dh-eyebrow">This week · ${esc(fmtD(mon))} to ${esc(fmtD(sun))}</div><h2><span class="hl">Move</span> anything. The sites follow.</h2>
      <p>Drag a card to another day. Scheduled posts on WordPress sites and Business Profile dates change by themselves.</p></div><a href="#" class="dh-pill" onclick="event.preventDefault();navigate('calendar')">Open the full calendar <i class="fa-solid fa-arrow-right"></i></a></div>
    <div class="md-week">${overdue.length ? `<div class="dh-grp bad" style="margin-top:0"><i class="fa-solid fa-circle-exclamation"></i> Overdue · drag onto a day to reschedule</div><div class="cal"><div class="cal-tray" style="margin:0 0 14px"><div class="row">${overdue.slice(0, 6).map(d => calCard(d, { client: nameOf(d.client_id) })).join('')}</div>${overdue.length > 6 ? `<div style="font-size:13px;color:var(--s-mut);margin-top:10px">+${overdue.length - 6} more overdue. <a href="#" onclick="event.preventDefault();navigate('calendar')">See them all on the calendar</a></div>` : ''}</div></div>` : ''}
      ${typeof calWeekHtml === 'function' ? calWeekHtml(items, nameOf) : ''}</div></section>`;
  const LANES = {
    blocked: ['fa-triangle-exclamation', 'Needs a fix · campaign still running', 'warn', '<span class="hl">Fix</span> these first.', 'The campaign keeps running. One connection or setup step needs us, and each card says what to do.'],
    ending: ['fa-hourglass-half', 'Ending soon · within 45 days', 'warn', '<span class="hl">Talk</span> renewals early.', 'Renew, make it evergreen or let it end from the client\'s Report and renew step.'],
    week: ['fa-calendar-week', 'Due this week', '', '<span class="hl">Finish</span> this week\'s work.', 'Topics to approve, drafts to review and anything due in the next seven days.'],
    waiting: ['fa-hourglass', 'Waiting on someone else', 'mut', '<span class="hl">Nudge</span> if it\'s been a while.', 'Nothing for us to do yet. Chase it if it has been more than two weeks.'],
  };
  const laneHtml = Object.entries(LANES).map(([k, L]) => { const list = cards.filter(x => x.n.lane === k); if (!list.length) return '';
    return `<section class="md-sec" id="md-${k}"><div class="md-sec-h"><div><div class="dh-eyebrow ${L[2]}"><i class="fa-solid ${L[0]}"></i> ${L[1]}</div><h2>${L[3]}</h2><p>${L[4]}</p></div><span class="cnt">${list.length} client${list.length > 1 ? 's' : ''}</span></div>
      <div class="dh-accts">${list.map((x, i) => dashClientCard(x.r, x.n, i)).join('')}</div></section>`; }).join('');
  const okList = cards.filter(x => x.n.lane === 'ok');
  const okHtml = okList.length ? `<section class="md-sec"><div class="md-ontrack"><i class="fa-solid fa-circle-check"></i><span><b>${okList.length} client${okList.length > 1 ? 's' : ''}</b> on track${person ? '' : ' across the team'}. Nothing to do until their next date.</span><button class="dh-btn ghost" onclick="DASH.showOk=!DASH.showOk;renderHome()">${DASH.showOk ? 'Hide' : 'Show'}</button></div>
      ${DASH.showOk ? `<div class="dh-accts" style="margin-top:20px">${okList.map((x, i) => dashClientCard(x.r, x.n, i)).join('')}</div>` : ''}</section>` : '';
  const nsHtml = noStrat.length ? `<section class="md-sec"><div class="md-ns"><div class="md-sec-h" style="margin-bottom:16px"><div><div class="dh-eyebrow"><i class="fa-solid fa-user-plus"></i> No strategist yet</div><h2><span class="hl">Pick</span> who runs these.</h2><p>Setup can't start until someone owns the client. The strategist gets it on their My Day straight away.</p></div><span class="cnt">${noStrat.length} client${noStrat.length > 1 ? 's' : ''}</span></div>
      <div class="dh-accts">${noStrat.map(r => `<div class="dh-acct" onclick="dashPickStrat('${esc(r.id)}')"><h4>${esc(r.name)}</h4><div class="g">${esc(r.group || '')} · ${esc(typeof planLabel === 'function' ? planLabel(r.tier) : r.tier || '')}${r.am_name ? ' · AM ' + esc(r.am_name) : ''}</div><div class="md-next"><span class="lbl">Next</span><span class="tx">Pick a strategist</span><button class="dh-btn" onclick="event.stopPropagation();dashPickStrat('${esc(r.id)}')">Pick <i class="fa-solid fa-arrow-right"></i></button></div></div>`).join('')}</div></div></section>` : '';
  return `${greet}${kpis}${nsHtml}${strip}<div id="md-lanes">${laneHtml}</div>${okHtml}${!cards.length ? '<div class="dh-empty">No clients assigned yet.</div>' : ''}`;
}

function dashPickStrat(id) {
  dashGo(id, 'setup');
  let n = 0; const t = setInterval(() => { n++; if (typeof activeClient !== 'undefined' && activeClient && activeClient.id === id && typeof openEditModal === 'function') { clearInterval(t); openEditModal(id); } else if (n > 40) clearInterval(t); }, 250);
}

// ── Account managers: accounts + deep account drawer ───────────────────────
function dashAm(rows, person) {
  const mine = dashMine(rows, 'am', person);
  const setups = mine.filter(r => dashSetupStage(r)[1] !== 'Set up' && dashSetupStage(r)[1] !== 'Live');
  const overdue = mine.reduce((n, r) => n + r.dl.overdue, 0);
  const ending = mine.filter(r => !r.evergreen && r.end && Date.parse(r.end) - Date.now() < 60 * DAY_MS && Date.parse(r.end) > Date.now() - DAY_MS);
  const ms = dashMonthStart(0);
  const reports = mine.filter(r => r.snap && new Date(r.snap.built_at) >= ms).length;
  const health = r => { const st = dashSetupStage(r); if (st[0] === 'bad' || st[0] === 'warn' && st[1] !== 'Set up') return st;
    if (r.dl.overdue) return ['bad', `${r.dl.overdue} overdue`]; const rc = dashReportCheck(r); if (rc.level === 'bad') return ['warn', 'Report needs a look']; return ['ok', 'On track']; };
  return `<div class="dh-kpis">${dashKpi(mine.length, 'accounts', 'navy')}${dashKpi(setups.length, 'in setup', setups.length ? 'warn' : '')}${dashKpi(overdue, 'tasks overdue', overdue ? 'bad' : 'good')}
      ${dashKpi(`${reports}<small style="font-size:16px;color:var(--s-mut)"> / ${mine.length}</small>`, `reports built in ${dashMonthName(ms)}`)}${dashKpi(ending.length, 'contracts ending within 60 days', ending.length ? 'warn' : '')}</div>
    ${ending.length ? `<div class="dh-card"><h3><i class="fa-solid fa-hourglass-half" style="color:var(--dh-warn)"></i> Renewals coming up</h3><ul class="dh-list">${ending.map(r => `<li><div class="tx"><b>${esc(r.name)}</b><span>${esc(r.group || '')}</span></div><span class="when">Ends ${esc(dashDay(r.end + 'T12:00:00Z'))}</span><button class="dh-btn ghost" onclick="dashAcct('${esc(r.id)}')">Details</button></li>`).join('')}</ul></div>` : ''}
    <div class="dh-card"><h3>${person ? 'Your accounts' : 'All accounts'} <span class="n">${mine.length}</span></h3><p class="cs">Click an account for everything that's been done, what's happening now and what's next.</p>
      <div class="dh-tools"><input class="dh-search" placeholder="Search your accounts" value="${esc(DASH.q)}" oninput="DASH.q=this.value;clearTimeout(DASH.qt);DASH.qt=setTimeout(()=>renderHome(),250)"></div>
      <div class="dh-accts">${mine.filter(r => !DASH.q || [r.name, r.url, r.group].some(v => String(v || '').toLowerCase().includes(DASH.q.toLowerCase()))).map((r, i) => { const h = health(r); const m = Number((r.snap || {}).program_month) || null;
        const len = r.evergreen ? null : (r.start && r.end ? Math.max(1, Math.round((Date.parse(r.end) - Date.parse(r.start)) / (30.4 * DAY_MS))) : null);
        return `<div class="dh-acct" style="animation-delay:${Math.min(i, 12) * 30}ms" onclick="dashAcct('${esc(r.id)}')"><div style="display:flex;gap:8px;justify-content:space-between;align-items:flex-start"><div><h4>${esc(r.name)}</h4><div class="g">${esc(r.group || '')} · ${esc(dashUserName(r.strategist_id) || 'No strategist')}${!person && r.am_name ? ' · AM ' + esc(r.am_name) : ''}</div></div><span class="dh-st ${h[0]}">${esc(h[1])}</span></div>
          ${m && len ? `<div class="dh-bar"><i style="width:${Math.min(100, Math.round(100 * m / len))}%"></i></div><div style="font-size:12px;color:var(--s-mut)">Month ${m} of ${len}</div>` : m ? `<div style="font-size:12px;color:var(--s-mut);margin-top:8px">Month ${m}${r.evergreen ? ' · evergreen' : ''}</div>` : ''}
          <div class="row2"><span><b style="color:var(--s-ink)">${r.dl.delivered_month + r.live_month}</b> done this month</span><span><b style="color:var(--s-ink)">${r.dl.week}</b> due this week</span>${r.dl.overdue ? `<span style="color:var(--dh-bad)"><b>${r.dl.overdue}</b> overdue</span>` : ''}</div>
          <div class="row2">${dashIcons(r)}<span style="margin-left:auto">${r.snap ? 'Report ' + esc(dashFmt(r.snap.built_at)) : 'No report yet'}</span></div></div>`; }).join('') || '<div class="dh-empty">No accounts are assigned to you yet. Partner groups list their account manager by email.</div>'}</div></div>`;
}
async function dashAcct(clientId) {
  dashStyles();
  const r = (DASH.rows || []).find(x => x.id === clientId); if (!r) return;
  document.querySelectorAll('.dh-dr,.dh-dr-ov').forEach(x => x.remove());
  const ov = document.createElement('div'); ov.className = 'dh-dr-ov'; ov.onclick = dashAcctClose;
  const dr = document.createElement('div'); dr.className = 'dh-dr'; dr.setAttribute('role', 'dialog');
  dr.innerHTML = `<div class="dh-dr-h"><div style="flex:1"><div class="dh-eyebrow" style="margin-bottom:4px">${esc(r.group || '')}</div><h2>${esc(r.name)}</h2><div class="m">${esc(r.url || '')} · ${esc(typeof planLabel === 'function' ? planLabel(r.tier) : r.tier || '')} · strategist ${esc(dashUserName(r.strategist_id) || 'not assigned')}</div></div>
      <button class="dh-btn" onclick="dashAcctClose();dashGo('${esc(r.id)}','plan')">Open client</button><button class="dh-btn ghost" onclick="dashAcctClose()" aria-label="Close"><i class="fa-solid fa-xmark"></i></button></div>
    <div class="dh-dr-b" id="dh-dr-b"><div class="dh-loading"><i class="fa-solid fa-circle-notch fa-spin"></i> Loading the account…</div></div>`;
  document.body.appendChild(ov); document.body.appendChild(dr);
  document.addEventListener('keydown', dashAcctKey);
  const [dl, pubs, pushes, snaps, drafts, cli] = await Promise.all([
    sb.from('deliverables').select('id,name,kind,engine,state,due_at,month_offset,delivered_at,topic_id').eq('client_id', clientId).order('month_offset').order('due_at').limit(800),
    sb.from('wp_publish_events').select('title,url,published_at').eq('client_id', clientId).order('published_at', { ascending: false }).limit(30),
    sb.from('site_pushes').select('pushed_at,ok,scheduled,published,error').eq('client_id', clientId).order('pushed_at', { ascending: false }).limit(10),
    sb.from('report_snapshots').select('built_at,report_date').eq('client_id', clientId).order('built_at', { ascending: false }).limit(12),
    sb.from('content_drafts').select('title,approved_at,packages!inner(client_id)').eq('packages.client_id', clientId).not('approved_at', 'is', null).order('approved_at', { ascending: false }).limit(30),
    sb.from('clients').select('intake,notes').eq('id', clientId).maybeSingle(),
  ]);
  const body = document.getElementById('dh-dr-b'); if (!body) return;
  const D = dl.data || [], now = Date.now(), iv = (cli.data && cli.data.intake) || {};
  const live = new Set((pubs.data || []).map(p => String(p.title || '').toLowerCase()));
  const isDone = d => d.state === 'delivered' || live.has(String(d.name || '').toLowerCase());
  const done = D.filter(d => isDone(d)).sort((a, b) => Date.parse(b.delivered_at || b.due_at || 0) - Date.parse(a.delivered_at || a.due_at || 0)).slice(0, 10);
  const doing = D.filter(d => !isDone(d) && d.state !== 'skipped' && d.due_at && Date.parse(d.due_at) < now + 14 * DAY_MS).sort((a, b) => Date.parse(a.due_at) - Date.parse(b.due_at)).slice(0, 10);
  const next = D.filter(d => !isDone(d) && d.state !== 'skipped' && (!d.due_at || Date.parse(d.due_at) >= now + 14 * DAY_MS)).slice(0, 10);
  const li = (d, sub) => `<li><b>${esc(d.name || d.kind || 'Task')}</b><span>${sub}</span></li>`;
  // month-by-month timeline
  const months = {}; D.forEach(d => { const m = d.month_offset || 1; (months[m] = months[m] || []).push(d); });
  const curM = Number((r.snap || {}).program_month) || null;
  const chip = d => { const late = !isDone(d) && d.state !== 'skipped' && d.due_at && Date.parse(d.due_at) < now;
    const cls = isDone(d) ? 'delivered' : late ? 'late' : d.state === 'skipped' ? 'skipped' : d.state === 'ready' ? 'ready' : '';
    return `<span class="dh-chip ${cls}" title="${esc((d.state || '') + (d.due_at ? ' · due ' + dashDay(d.due_at) : ''))}">${isDone(d) ? '<i class="fa-solid fa-check"></i>' : late ? '<i class="fa-solid fa-clock"></i>' : ''}${esc(d.name || d.kind || 'Task')}</span>`; };
  // activity feed
  const feed = [];
  (pubs.data || []).forEach(p => feed.push([p.published_at, 'fa-globe', `Went live: ${p.title || p.url}`]));
  (pushes.data || []).forEach(p => feed.push([p.pushed_at, 'fa-paper-plane', p.ok ? `Sent to the site: ${p.scheduled} scheduled${p.published ? `, ${p.published} published` : ''}` : `Send to the site failed${p.error ? ': ' + String(p.error).slice(0, 80) : ''}`]));
  (snaps.data || []).forEach(s => feed.push([s.built_at, 'fa-chart-column', 'Monthly report built']));
  (drafts.data || []).forEach(x => feed.push([x.approved_at, 'fa-circle-check', `Approved: ${x.title || 'a draft'}`]));
  D.filter(d => d.delivered_at).forEach(d => feed.push([d.delivered_at, 'fa-check-double', `Delivered: ${d.name || d.kind}`]));
  const su = r.setup || {};
  if (su.am && su.am.done_at) feed.push([su.am.done_at, 'fa-handshake', `Handed off to ${(su.handoff || {}).to_name || 'the strategist'} by ${su.am.done_by_name || 'the account manager'}`]);
  if (su.strat && su.strat.done_at) feed.push([su.strat.done_at, 'fa-flag-checkered', 'Strategist finished setup']);
  feed.sort((a, b) => Date.parse(b[0]) - Date.parse(a[0]));
  const rc = dashReportCheck(r), st = dashSetupStage(r);
  const goal = (typeof SF_GOALS !== 'undefined' && (SF_GOALS.find(g => g[0] === iv.goal_primary) || [])[1]) || '';
  body.innerHTML = `
    <div class="dh-kpis" style="margin-bottom:16px;grid-template-columns:repeat(4,minmax(0,1fr))">${dashKpi(r.dl.delivered_month + r.live_month, 'done this month', 'good')}${dashKpi(r.dl.week, 'due this week')}${dashKpi(r.dl.overdue, 'overdue', r.dl.overdue ? 'bad' : 'good')}${dashKpi(r.to_approve, 'drafts waiting', r.to_approve ? 'warn' : '')}</div>
    <div class="dh-cols">
      <div class="dh-col done"><h5><i class="fa-solid fa-check"></i> Done</h5><ul>${done.map(d => li(d, d.delivered_at ? 'Delivered ' + dashFmt(d.delivered_at) : 'Live on the site')).join('') || '<li><span>Nothing marked done yet</span></li>'}</ul></div>
      <div class="dh-col doing"><h5><i class="fa-solid fa-person-digging"></i> In progress</h5><ul>${doing.map(d => li(d, (Date.parse(d.due_at) < now ? '<span style="color:var(--dh-bad)">Overdue</span> · ' : '') + 'Due ' + dashDay(d.due_at))).join('') || '<li><span>Nothing due in the next two weeks</span></li>'}</ul></div>
      <div class="dh-col next"><h5><i class="fa-solid fa-forward"></i> Up next</h5><ul>${next.map(d => li(d, d.due_at ? 'Due ' + dashDay(d.due_at) : `Month ${d.month_offset || 1}`)).join('') || '<li><span>Nothing else planned</span></li>'}</ul></div>
    </div>
    <div class="dh-grid" style="grid-template-columns:minmax(0,1.3fr) minmax(0,1fr)">
      <div><div class="dh-card"><h3>Month by month</h3><p class="cs">Every deliverable in the contract. Green is done, blue is ready, red is late.</p>
        <div class="dh-tl">${Object.keys(months).map(Number).sort((a, b) => a - b).map(m => `<div class="dh-tl-m ${curM && m < curM ? 'past' : curM === m ? 'cur' : ''}"><h6>Month ${m}<span>${months[m].filter(isDone).length} of ${months[m].length} done${curM === m ? ' · now' : ''}</span></h6><div class="dh-chips">${months[m].map(chip).join('')}</div></div>`).join('') || '<div class="dh-empty">No plan yet.</div>'}</div></div></div>
      <div><div class="dh-card"><h3>Account</h3><div class="dh-facts">
          <div><b>Setup</b><span class="dh-st ${st[0]}">${esc(st[1])}</span></div><div><b>Report</b><span class="dh-st ${rc.level}">${rc.level === 'ok' ? 'Looks good' : rc.level === 'bad' ? 'Needs fixing' : 'Second look'}</span></div>
          <div><b>Contract</b>${r.evergreen ? 'Evergreen' : (r.start ? esc(dashFmt(r.start + 'T12:00:00Z')) : '—') + ' to ' + (r.end ? esc(dashFmt(r.end + 'T12:00:00Z')) : '—')}</div><div><b>Plan</b>${esc(typeof planLabel === 'function' ? planLabel(r.tier) : r.tier || '')}${(r.addons || []).length ? ' + ' + esc(r.addons.join(', ')) : ''}</div>
          <div><b>Main goal</b>${esc(goal || '—')}</div><div><b>Client contact</b>${esc(iv.contact_name || '—')}${iv.contact_email ? `<br><small>${esc(iv.contact_email)}</small>` : ''}</div>
          <div><b>Connected</b>${dashIcons(r)}</div><div><b>Reviews</b>${r.rep ? `${dashNum(r.rep.total)} · ★ ${r.rep.rating ? Number(r.rep.rating).toFixed(1) : '—'}` : '—'}</div>
        </div>
        ${rc.flags.length ? `<ul class="dh-flags" style="margin-top:12px">${rc.flags.map(fl => `<li class="${fl[0]}"><i class="fa-solid fa-triangle-exclamation"></i><span>${esc(fl[1])}</span></li>`).join('')}</ul>` : ''}
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><button class="dh-btn ghost" onclick="dashAcctClose();dashGo('${esc(r.id)}','intake')">Client intake</button><button class="dh-btn ghost" onclick="dashAcctClose();dashGo('${esc(r.id)}','report')">Latest report</button></div></div>
      <div class="dh-card"><h3>Recent activity</h3><ul class="dh-feed">${feed.slice(0, 25).map(f => `<li><i class="fa-solid ${f[1]}"></i><span>${esc(f[2])}</span><em>${esc(dashFmt(f[0]))}</em></li>`).join('') || '<li><span>No activity yet</span></li>'}</ul></div></div>
    </div>`;
}
function dashAcctKey(e) { if (e.key === 'Escape') dashAcctClose(); }
function dashAcctClose() { document.querySelectorAll('.dh-dr,.dh-dr-ov').forEach(x => x.remove()); document.removeEventListener('keydown', dashAcctKey); }

// ── Super admins: everything ───────────────────────────────────────────────
function dashAdmin(rows) {
  const checks = rows.map(r => ({ r, ...dashReportCheck(r) }));
  const ms = dashMonthStart(0);
  const built = checks.filter(x => x.r.snap && new Date(x.r.snap.built_at) >= ms).length;
  const overdue = rows.reduce((n, r) => n + r.dl.overdue, 0), week = rows.reduce((n, r) => n + r.dl.week, 0);
  const approve = rows.reduce((n, r) => n + r.to_approve, 0), live = rows.reduce((n, r) => n + r.live_month + r.dl.delivered_month, 0);
  const inSetup = rows.filter(r => !['Set up', 'Live'].includes(dashSetupStage(r)[1]));
  const people = (USERS || []).slice().sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const seo = people.filter(u => dashTeamOf(u) === 'seo').map(u => { const m = dashMine(rows, 'seo', u); return { u, n: m.length, overdue: m.reduce((s, r) => s + r.dl.overdue, 0), week: m.reduce((s, r) => s + r.dl.week, 0), approve: m.reduce((s, r) => s + r.to_approve, 0), done: m.reduce((s, r) => s + r.live_month + r.dl.delivered_month, 0) }; });
  const ams = people.filter(u => dashTeamOf(u) === 'am').map(u => { const m = dashMine(rows, 'am', u); return { u, n: m.length, setup: m.filter(r => !['Set up', 'Live'].includes(dashSetupStage(r)[1])).length, overdue: m.reduce((s, r) => s + r.dl.overdue, 0) }; });
  const unassigned = rows.filter(r => !r.strategist_id);
  const worst = checks.filter(x => x.level === 'bad').slice(0, 8);
  const lateClients = rows.filter(r => r.dl.overdue).sort((a, b) => b.dl.overdue - a.dl.overdue).slice(0, 8);
  const viewBtn = u => `<button class="dh-btn ghost" onclick="dashViewAs('${esc(u.id)}')"><i class="fa-regular fa-eye"></i> View as</button>`;
  return `<div class="dh-kpis">${dashKpi(rows.length, 'active clients', 'navy')}${dashKpi(`${built}<small style="font-size:16px;color:var(--s-mut)"> / ${rows.length}</small>`, `reports built in ${dashMonthName(ms)}`, '', "DASH.team='digital';renderHome()")}
      ${dashKpi(checks.filter(x => x.level === 'bad').length, 'reports to fix first', 'bad', "DASH.team='digital';DASH.filter='bad';renderHome()")}${dashKpi(overdue, 'tasks overdue', overdue ? 'bad' : 'good')}
      ${dashKpi(week, 'due this week')}${dashKpi(approve, 'drafts to approve', approve ? 'warn' : '')}${dashKpi(live, 'done this month', 'good')}${dashKpi(inSetup.length, 'accounts in setup', inSetup.length ? 'warn' : '')}</div>
    <div class="dh-grid"><div>
      <div class="dh-card"><h3>SEO strategists</h3><table class="dh-tbl"><thead><tr><th>Person</th><th class="num">Clients</th><th class="num">Overdue</th><th class="num">This week</th><th class="num">To approve</th><th class="num">Done this month</th><th></th></tr></thead><tbody>
        ${seo.map(x => `<tr><td class="cl"><b>${esc(x.u.name)}</b></td><td class="num">${x.n}</td><td class="num" style="${x.overdue ? 'color:var(--dh-bad);font-weight:800' : ''}">${x.overdue}</td><td class="num">${x.week}</td><td class="num">${x.approve}</td><td class="num">${x.done}</td><td style="text-align:right">${viewBtn(x.u)}</td></tr>`).join('')}
        ${unassigned.length ? `<tr><td class="cl"><b style="color:var(--dh-bad)">Not assigned</b></td><td class="num">${unassigned.length}</td><td colspan="5" style="color:var(--s-mut)">${esc(unassigned.slice(0, 4).map(r => r.name).join(', '))}${unassigned.length > 4 ? '…' : ''}</td></tr>` : ''}</tbody></table></div>
      <div class="dh-card"><h3>Account managers</h3><table class="dh-tbl"><thead><tr><th>Person</th><th class="num">Accounts</th><th class="num">In setup</th><th class="num">Overdue</th><th></th></tr></thead><tbody>
        ${ams.map(x => `<tr><td class="cl"><b>${esc(x.u.name)}</b></td><td class="num">${x.n}</td><td class="num">${x.setup}</td><td class="num" style="${x.overdue ? 'color:var(--dh-bad);font-weight:800' : ''}">${x.overdue}</td><td style="text-align:right">${viewBtn(x.u)}</td></tr>`).join('')}</tbody></table></div>
    </div><div>
      <div class="dh-card"><h3>Reports to fix first <span class="n">${checks.filter(x => x.level === 'bad').length}</span></h3><ul class="dh-list">${worst.map(x => `<li style="cursor:pointer" onclick="dashGo('${esc(x.r.id)}','report')"><span class="ki bad"><i class="fa-solid fa-chart-column"></i></span><div class="tx"><b>${esc(x.r.name)}</b><span>${esc(x.flags.filter(f => f[0] === 'bad').map(f => f[1]).join(' · '))}</span></div></li>`).join('') || '<div class="dh-empty">None.</div>'}</ul>
        <button class="dh-btn ghost" style="margin-top:8px" onclick="DASH.team='digital';DASH.filter='attn';renderHome()">Open the report check</button></div>
      <div class="dh-card"><h3>Most overdue</h3><ul class="dh-list">${lateClients.map(r => `<li style="cursor:pointer" onclick="dashAcct('${esc(r.id)}')"><span class="ki bad"><i class="fa-solid fa-clock"></i></span><div class="tx"><b>${esc(r.name)}</b><span>${esc(dashUserName(r.strategist_id) || 'Not assigned')} · ${esc(r.am_name || '')}</span></div><span class="when" style="color:var(--dh-bad);font-weight:800">${r.dl.overdue}</span></li>`).join('') || '<div class="dh-empty">Nothing overdue.</div>'}</ul></div>
      <div class="dh-card"><h3>Accounts in setup <span class="n">${inSetup.length}</span></h3><ul class="dh-list">${inSetup.map(r => { const st = dashSetupStage(r); return `<li style="cursor:pointer" onclick="dashAcct('${esc(r.id)}')"><div class="tx"><b>${esc(r.name)}</b><span>${esc(r.am_name || '')} · ${esc(dashUserName(r.strategist_id) || 'no strategist')}</span></div><span class="dh-st ${st[0]}">${esc(st[1])}</span></li>`; }).join('') || '<div class="dh-empty">None right now.</div>'}</ul></div>
    </div></div>`;
}

// ── view as: the whole console as someone else sees it ─────────────────────
function dashViewAs(userId) {
  const u = (USERS || []).find(x => x.id === userId); if (!u) return;
  if (!REAL_ME) REAL_ME = { ...me };
  // keep the real id (writes are still recorded as you); change what the
  // console shows: role, team, name
  me = { ...REAL_ME, role: u.role, team: u.team || null, name: u.name, email: REAL_ME.email, initials: u.initials || REAL_ME.initials,
    viewing: { id: u.id, name: u.name, email: u.email, role: u.role, team: u.team || null } };
  DASH.team = null; DASH.q = ''; DASH.filter = 'attn'; DASH.tab = 'check';
  dashViewBar();
  onAuth();
}
function dashStopViewing() {
  if (!REAL_ME) return;
  me = REAL_ME; REAL_ME = null; DASH.team = null;
  dashViewBar();
  onAuth();
}
function dashViewBar() {
  dashStyles();
  let b = document.getElementById('viewas-bar');
  if (!me.viewing) { if (b) b.remove(); document.body.classList.remove('viewing-as'); return; }
  if (!b) { b = document.createElement('div'); b.id = 'viewas-bar'; document.body.appendChild(b); }
  b.innerHTML = `<i class="fa-regular fa-eye"></i> Viewing as ${esc(me.viewing.name)} (${esc(DASH_TEAMS[dashTeamOf(me.viewing)])}) <small>· still signed in as ${esc(REAL_ME.name)}, so anything you change is saved as you</small><button onclick="dashStopViewing()">Stop viewing</button>`;
  document.body.classList.add('viewing-as');
}
