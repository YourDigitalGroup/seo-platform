// ════════════════════════════════════════════════════════════
//  CONTENT STUDIO (console V5.64.0, redesign stage 3)
//  Step 3 of a client ("Write content") becomes one "This month" studio:
//    • Month switcher "December (Month 4 of 6)" with a summary
//      ("4 to review · 2 writing · 3 approved · 1 live") and a contract meter.
//    • Topics to approve: topics that aren't written yet. Approve starts the
//      writing for that one; Reject asks for a one-click reason.
//    • The queue as a board: Writing, Needs your review, Approved,
//      Scheduled / Live. Cards show type, date, how long they've waited (red
//      after 14 days) and the content score. Click a card to open the editor.
//    • Business Profile posts for the month on a day grid. Drag a post to
//      another day (same move path as the calendar, with Undo); Mark posted.
//    • The draft editor opens as a side panel (60% wide) with the featured
//      image (Swap, alt text) and a "Before you approve" list where every
//      problem has a fix button. Approve is blocked only by real problems.
//    • Schedule on approval: approving website content on a connected
//      WordPress site sends it to the site as a scheduled post (batched a few
//      seconds so several approvals go in one send).
//  The full content list (every month, type and writer pickers, downloads,
//  Generate drafts) is kept below in "Every piece of content", unchanged.
// ════════════════════════════════════════════════════════════
const CT = { month: null, for: null, extra: {}, rejecting: null, writing: {}, pushTimer: null, pushing: false };
const CT_COLS = [
  { k: 'writing', label: 'Writing', icon: 'fa-pen' },
  { k: 'review', label: 'Needs your review', icon: 'fa-eye' },
  { k: 'approved', label: 'Approved', icon: 'fa-circle-check' },
  { k: 'live', label: 'Scheduled / Live', icon: 'fa-globe' },
];
const CT_WHY = {
  campaign: 'Part of the contract plan for this month', plan: 'Part of the contract plan', opportunity: 'A search this business could win',
  aeo: 'A question people ask AI assistants', core_keyword: 'One of the main searches to win', secondary_town: 'Reaches a nearby town',
  suggested: 'Suggested from the business description', 'suggested-auto': 'Suggested automatically', manual: 'Added by hand',
};
const CT_REJECT = ['Off-brand', 'Wrong service', 'Duplicate', 'Other'];
const ctSite = c => String((c && c.url) || '').replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
const ctDay = ms => new Date(ms).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'America/Chicago' });
const ctShort = ms => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Chicago' });
const ctDaysSince = iso => iso ? Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 864e5)) : null;
const ctWords = s => (String(s || '').replace(/[#*_>`\-\[\]()!]/g, ' ').match(/\S+/g) || []).length;
const ctLong = t => ['blog', 'pillar', 'landing', 'service'].includes(t.kind);
const ctDeliv = t => ((PK && PK.campaign) || []).find(d => d.topic_id === t._id) || null;
const ctMonthOf = t => { const d = ctDeliv(t); return d ? (d.month_offset || 1) : 0; };
const ctInTray = t => { const d = ctDeliv(t); return !!(d && d.state === 'tray'); };
function ctNowMonth(c) { return c && c.engagement_start_date && typeof calMonthOf === 'function' ? calMonthOf(c.engagement_start_date, Date.now()) : 1; }
function ctLastMonth(c) {
  const len = typeof contractLengthOf === 'function' ? contractLengthOf(c) : null;
  const maxM = Math.max(0, ...((PK && PK.campaign) || []).map(d => d.month_offset || 1));
  return Math.max(len || 0, maxM, ctNowMonth(c), 1);
}

// ── data the board needs beyond PK.topics ─────────────────────────────────
async function ctLoadExtra(c, force) {
  if (!force && CT.extra[c.id]) return CT.extra[c.id];
  const ids = (PK && (PK.package_ids || (PK.package_id ? [PK.package_id] : []))) || [];
  const [dr, ev] = await Promise.all([
    ids.length ? sb.from('content_drafts').select('id,topic_id,revision,created_at,updated_at,approved_at').in('package_id', ids) : Promise.resolve({ data: [] }),
    sb.from('wp_publish_events').select('topic_id,url,published_at').eq('client_id', c.id).not('topic_id', 'is', null),
  ]);
  const drafts = {}; (dr.data || []).forEach(d => { const x = drafts[d.topic_id]; if (!x || (d.revision || 1) > (x.revision || 1)) drafts[d.topic_id] = d; });
  const live = {}; (ev.data || []).forEach(e => { const x = live[e.topic_id]; if (!x || Date.parse(e.published_at || 0) > Date.parse(x.published_at || 0)) live[e.topic_id] = e; });
  if (typeof flMarkDrafts === 'function') try { await flMarkDrafts(c, drafts); } catch (_) {}   // last changed in Fourge: the site has it
  return (CT.extra[c.id] = { drafts, live });
}
const ctWpOn = c => !!(c && ((typeof CS !== 'undefined' && CS.wp[c.id] && CS.wp[c.id].connected) || (!(typeof CS !== 'undefined' && CS.wp[c.id]) && c.wp_api_key)));
function ctState(t, c, x) {
  const ev = x.live[t._id], dl = deliveredAt(t);
  if (dl || (ev && (!ev.published_at || Date.parse(ev.published_at) <= Date.now()))) return { col: 'live', live: true, url: ev && ev.url, at: (dl && dl !== '1' ? dl : ev && ev.published_at) };
  if (t.status === 'approved') {
    if (ev && ev.published_at) return { col: 'live', scheduled: true, url: ev.url, at: ev.published_at };
    if (typeof flWaits === 'function' && flWaits(ctDeliv(t))) return { col: 'live', scheduled: true };
    const push = typeof CS !== 'undefined' && CS.extra[c.id] && CS.extra[c.id].lastPush;
    const appr = x.drafts[t._id] && x.drafts[t._id].approved_at;
    if (t.kind !== 'gbp_post' && ctWpOn(c) && push && push.ok && (!appr || Date.parse(push.pushed_at) >= Date.parse(appr))) return { col: 'live', scheduled: true };
    return { col: 'approved' };
  }
  if (t.status === 'drafted') return { col: 'review' };
  if (t.status === 'drafting' || CT.writing[t._id]) return { col: 'writing' };
  if (t.topicOk) return { col: 'writing', inLine: true };   // approved, waiting for the writer
  return { col: 'topic' };   // not written yet: waits in "Topics to approve"
}

// ── styles ─────────────────────────────────────────────────────────────────
function ctStyles() {
  if (document.getElementById('ct-css')) return;
  const s = document.createElement('style'); s.id = 'ct-css';
  s.textContent = `
  #v-package.v2 #ptab-3>.howto,#v-package.v2 #ptab-3>.section-h{display:none}
  .ct{font-family:'Manrope',system-ui,sans-serif;color:var(--s-ink)}
  .ct-top{display:flex;gap:14px;align-items:center;flex-wrap:wrap;margin:0 0 18px}
  .ct-dl{background:var(--s-card);border:1px solid var(--s-border);border-radius:18px;padding:14px 16px;margin:0 0 16px}
  .ct-dl .hd{font-weight:800;color:var(--s-head);font-size:14px;margin:0 0 10px;display:flex;gap:8px;align-items:baseline;flex-wrap:wrap} .ct-dl .hd i{color:var(--s-blue-text)} .ct-dl .hd small{font-weight:500;color:var(--s-mut);font-size:12.5px}
  .ct-dl .row{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:8px}
  .ct-dlb{display:flex;gap:10px;align-items:center;text-align:left;border:1px solid var(--s-border);background:var(--s-card);border-radius:14px;padding:10px 12px;cursor:pointer;font:inherit;color:var(--s-ink);transition:border-color .15s,background .15s}
  .ct-dlb:hover{border-color:var(--s-blue-text);background:var(--s-tint-blue)} .ct-dlb>i{font-size:20px;color:var(--s-blue-text);width:22px;text-align:center}
  .ct-dlb .fa-file-pdf{color:#C0392B} .ct-dlb .fa-trello{color:#0079BF}
  .ct-dlb span{display:flex;flex-direction:column;min-width:0} .ct-dlb b{font-size:13.5px;color:var(--s-head)} .ct-dlb small{font-size:12px;color:var(--s-mut)}
  .ct-mon{display:flex;align-items:center;gap:6px;background:var(--s-card);border:1px solid var(--s-border);border-radius:999px;padding:4px}
  .ct-mon button{border:0;background:none;width:34px;height:34px;border-radius:999px;cursor:pointer;color:var(--s-ink)} .ct-mon button:hover:not(:disabled){background:var(--s-sunk)} .ct-mon button:disabled{opacity:.3;cursor:default}
  .ct-mon b{font-size:15px;font-weight:800;color:var(--s-head);padding:0 6px;white-space:nowrap} .ct-mon small{font-weight:600;color:var(--s-mut);font-size:12.5px}
  .ct-sum{flex:1;min-width:220px;font-size:13.5px;color:var(--s-mut)} .ct-sum b{color:var(--s-ink)}
  .ct-meter{display:flex;gap:8px;align-items:center;margin-top:5px;font-size:12px} .ct-meter div{width:180px;height:7px;border-radius:99px;background:var(--s-sunk);overflow:hidden} .ct-meter i{display:block;height:100%;background:linear-gradient(90deg,#629AD0,#A2D29C);border-radius:99px}
  .ct-btn{border:0;border-radius:999px;padding:10px 18px;font:inherit;font-weight:700;font-size:13.5px;background:#629AD0;color:#fff;cursor:pointer;display:inline-flex;gap:9px;align-items:center;transition:background .2s}
  .ct-btn:hover{background:#4F88BF} .ct-btn.ghost{background:var(--s-card);color:var(--s-ink);box-shadow:inset 0 0 0 1.5px var(--s-border)} .ct-btn.ghost:hover{box-shadow:inset 0 0 0 1.5px #629AD0}
  .ct-btn.sm{padding:6px 12px;font-size:12px} .ct-btn.mint{background:#A2D29C;color:#1B3145} .ct-btn.mint:hover{background:#8FC688} .ct-btn:disabled{opacity:.55;cursor:default}
  .ct-sec{margin:0 0 24px} .ct-sec>h3{margin:0 0 4px;font-size:20px;font-weight:500;color:var(--s-head);letter-spacing:-.01em} .ct-sec>h3 strong{font-weight:800}
  .ct-sec>p.lead{margin:0 0 12px;color:var(--s-mut);font-size:13.5px}
  .ct-card{background:var(--s-card);border:1px solid var(--s-border);border-radius:22px;padding:16px 18px;box-shadow:0 1px 0 rgba(44,72,99,.04),0 8px 24px -12px rgba(44,72,99,.12)}
  .ct-topic{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px;align-items:center;padding:12px 2px;border-top:1px solid var(--s-border)} .ct-topic:first-child{border-top:0}
  .ct-topic input{width:100%;border:1px solid transparent;background:none;font:inherit;color:var(--s-head);border-radius:8px;padding:3px 6px;margin-left:-6px} .ct-topic input:hover,.ct-topic input:focus{border-color:var(--s-border);background:var(--s-card);outline:none}
  .ct-topic .t{font-weight:800;font-size:14.5px} .ct-topic .kw{font-size:12.5px;color:var(--s-mut);display:flex;gap:6px;align-items:center} .ct-topic .kw input{font-size:12.5px;color:var(--s-mut);max-width:320px}
  .ct-topic .why{font-size:12.5px;color:var(--s-mut);margin-top:2px}
  .ct-topic .acts{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}
  .ct-chip{display:inline-flex;gap:5px;align-items:center;border-radius:999px;padding:2px 9px;font-size:11.5px;font-weight:700;background:var(--s-sunk);color:var(--s-mut);white-space:nowrap}
  .ct-chip.red{background:var(--s-tint-crit);color:#C0392B} .ct-chip.ok{background:var(--s-tint-green);color:var(--s-green-text)} .ct-chip.warn{background:var(--s-tint-warn);color:var(--s-warn-text)} .ct-chip.blue{background:var(--s-tint-blue);color:var(--s-blue-text)}
  .ct-board{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;align-items:start}
  .ct-col{background:var(--s-sunk);border-radius:20px;padding:10px;min-height:120px}
  .ct-col h4{margin:2px 6px 10px;font-size:12px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--s-mut);display:flex;gap:7px;align-items:center}
  .ct-col h4 span{margin-left:auto;background:var(--s-card);color:var(--s-ink);border-radius:99px;padding:1px 8px;font-size:11.5px;letter-spacing:0}
  .ct-col.review h4{color:#629AD0}
  .ct-item{background:var(--s-card);border:1px solid var(--s-border);border-radius:16px;padding:11px 12px;margin:0 0 8px;cursor:pointer;transition:transform .15s,box-shadow .15s;animation:ctIn .25s both}
  .ct-item:hover{transform:translateY(-1px);box-shadow:0 10px 20px -14px rgba(44,72,99,.45)}
  .ct-item .ty{font-size:11px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;display:flex;gap:6px;align-items:center;margin-bottom:4px}
  .ct-item b{display:block;font-size:13.5px;line-height:1.3;color:var(--s-head)}
  .ct-item .mt{display:flex;gap:6px;flex-wrap:wrap;margin-top:7px;font-size:11.5px;color:var(--s-mut);align-items:center}
  .ct-item.old{border-color:#E1483B}
  .ct-item a{color:var(--s-blue-text);font-weight:700;text-decoration:none}
  .ct-score{display:inline-flex;align-items:center;justify-content:center;min-width:26px;height:20px;border-radius:99px;font-weight:800;font-size:11px;padding:0 6px}
  .ct-score.good{background:var(--s-tint-green);color:var(--s-green-text)} .ct-score.ok{background:var(--s-tint-warn);color:var(--s-warn-text)} .ct-score.bad{background:var(--s-tint-crit);color:#C0392B}
  .ct-empty{color:var(--s-mut);font-size:12.5px;padding:10px 6px;text-align:center}
  .ct-gbp{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px}
  .ct-gbp .dow{font-size:11px;font-weight:800;color:var(--s-mut);text-transform:uppercase;letter-spacing:.06em;padding:0 4px}
  .ct-gbp .day{min-height:74px;border-radius:12px;background:var(--s-sunk);padding:6px;transition:box-shadow .15s} .ct-gbp .day.blank{background:none}
  .ct-gbp .day.over{box-shadow:inset 0 0 0 2px #629AD0} .ct-gbp .day.today{box-shadow:inset 0 0 0 2px #A2D29C}
  .ct-gbp .dn{font-size:11.5px;font-weight:800;color:var(--s-mut);margin-bottom:4px}
  .ct-post{display:block;font-size:11px;line-height:1.25;border-radius:8px;padding:4px 6px;margin-bottom:4px;background:var(--s-card);border:1px solid var(--s-border);cursor:pointer;overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
  .ct-post[draggable=true],.ct-post[data-pd]{cursor:grab} .ct-post.posted{background:var(--s-tint-green);border-color:transparent} .ct-post.catch{border-color:#F4C26B}
  .ct-plist{list-style:none;margin:12px 0 0;padding:0} .ct-plist li{display:grid;grid-template-columns:110px minmax(0,1fr) auto;gap:10px;align-items:center;padding:8px 2px;border-top:1px solid var(--s-border);font-size:13px}
  .ct-plist .d{font-weight:700;color:var(--s-mut);font-size:12.5px}
  .ct-more{margin-top:8px} .ct-more>summary{cursor:pointer;font-size:14px;font-weight:800;color:var(--s-head);padding:10px 2px;list-style:none} .ct-more>summary::-webkit-details-marker{display:none}
  .ct-more>summary::before{content:"\\f054";font-family:"Font Awesome 6 Free";font-weight:900;font-size:10px;margin-right:9px;display:inline-block;transition:transform .2s} .ct-more[open]>summary::before{transform:rotate(90deg)}
  .ct-banner{background:var(--s-tint-warn);color:var(--s-warn-text);border-radius:16px;padding:10px 14px;font-size:13.5px;font-weight:600;margin:0 0 14px;display:flex;gap:10px;align-items:center}
  .ct-rej{display:flex;gap:6px;flex-wrap:wrap;align-items:center;font-size:12.5px;color:var(--s-mut)}
  /* draft editor as a side panel */
  body.ct-v2 #draft-modal{justify-content:flex-end;align-items:stretch;background:rgba(27,49,69,.28)}
  body.ct-v2 #draft-modal .modal.draft{max-width:none;width:min(60vw,1040px);min-width:min(660px,100vw);height:100vh;max-height:100vh;border-radius:26px 0 0 26px;transform:translateX(48px);display:flex;flex-direction:column}
  body.ct-v2 #draft-modal.open .modal.draft{transform:none}
  body.ct-v2 #draft-modal .dm-visual,body.ct-v2 #draft-modal .dm-body{flex:1 0 auto;min-height:40vh}
  body.ct-v2 #draft-modal .dm-foot{position:sticky;bottom:-30px;background:var(--s-card);margin-bottom:-30px;padding-bottom:20px;z-index:2}
  .ct-dmx{display:grid;grid-template-columns:150px minmax(0,1fr);gap:14px;align-items:center;margin:10px 0 12px;font-family:'Manrope',system-ui,sans-serif}
  .ct-dmx .img{width:150px;height:96px;border-radius:14px;background:var(--s-sunk) center/cover no-repeat;display:flex;align-items:center;justify-content:center;color:var(--s-mut);font-size:22px}
  .ct-dmx label{display:block;font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--s-mut);margin-bottom:4px}
  .ct-dmx input{width:100%;border:1px solid var(--s-border);border-radius:10px;padding:7px 10px;font:inherit;font-size:13px;background:var(--s-card);color:var(--s-ink)}
  body.ct-v2 #draft-modal .dm-meta{background:var(--s-sunk,transparent);border:1px solid var(--s-border);border-radius:16px;padding:12px 14px 14px}
  body.ct-v2 #draft-modal .dm-meta-grid label{color:var(--s-mut);font-size:12px}
  body.ct-v2 #draft-modal .dm-meta-grid input,body.ct-v2 #draft-modal .dm-meta-grid textarea{border:1px solid var(--s-border);border-radius:10px;background:var(--s-card);color:var(--s-ink)}
  .ct-probs{border-radius:16px;padding:10px 14px;margin:0 0 12px;font-family:'Manrope',system-ui,sans-serif;background:var(--s-tint-warn)}
  .ct-probs.block{background:var(--s-tint-crit)} .ct-probs h5{margin:0 0 6px;font-size:12px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--s-ink)}
  .ct-probs div{display:flex;gap:10px;align-items:center;justify-content:space-between;font-size:13px;padding:4px 0} .ct-probs.flash{animation:ctFlash .6s 2}
  @keyframes ctIn{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
  @keyframes ctFlash{50%{box-shadow:0 0 0 4px rgba(225,72,59,.35)}}
  @media (max-width:1100px){.ct-board{grid-template-columns:1fr 1fr}}
  @media (max-width:800px){.ct-sum{min-width:0;flex-basis:100%}.ct-meter div{width:120px}.ct-topic .kw input{max-width:60vw}.ct-board{grid-template-columns:1fr}.ct-topic{grid-template-columns:1fr}.ct-topic .acts{justify-content:flex-start}.ct-gbp{grid-template-columns:repeat(7,minmax(38px,1fr));overflow-x:auto}.ct-plist li{grid-template-columns:1fr}
    body.ct-v2 #draft-modal .modal.draft{width:100vw;min-width:0;border-radius:0}.ct-dmx{grid-template-columns:1fr}}
  `;
  document.head.appendChild(s);
}

// ── mount: the studio on top of step 3, the old list kept below ────────────
function ctMount() {
  const tab = document.getElementById('ptab-3'); if (!tab) return false;
  if (document.getElementById('ct')) return true;
  const wrap = document.createElement('div'); wrap.id = 'ct'; wrap.className = 'ct';
  wrap.innerHTML = `<div id="ct-main"></div>
    <div id="ct-dl"></div>
    <div id="ct-sugg"></div>
    <details class="ct-more" id="ct-all"><summary>Every piece of content: all months, types, writers and downloads</summary><div id="ct-all-slot"></div></details>`;
  tab.insertBefore(wrap, tab.firstChild);
  const slot = document.getElementById('ct-all-slot');
  ['model-legend', 'queue'].forEach(id => { const el = document.getElementById(id); if (el) slot.appendChild(el); });
  const sg = document.getElementById('suggestions'); if (sg) document.getElementById('ct-sugg').appendChild(sg);
  document.body.classList.add('ct-v2');
  return true;
}

// ── paint ──────────────────────────────────────────────────────────────────
function ctRender() {
  const c = activeClient; if (!c || OFFLINE || typeof PK === 'undefined' || !PK) return;
  ctStyles(); if (!ctMount()) return;
  if (CT.for !== c.id) { CT.for = c.id; CT.month = ctNowMonth(c); CT.rejecting = null; }
  ctPaint();
  const cid = c.id;
  ctLoadExtra(c).then(() => { if (activeClient && activeClient.id === cid) ctPaint(); }).catch(e => console.warn('content studio', e));
}
function ctShift(n) { const c = activeClient; CT.month = Math.min(ctLastMonth(c), Math.max(1, (CT.month || 1) + n)); CT.rejecting = null; ctPaint(); }
// Downloads, up front: every way to take the content out of the platform
function ctDl() {
  const el = document.getElementById('ct-dl'), c = activeClient; if (!el || !c) return;
  const T = (PK.topics || []).filter(t => t.body && t.status !== 'retired');
  const web = T.filter(t => t.kind !== 'gbp_post'), gbp = T.filter(t => t.kind === 'gbp_post');
  if (!T.length) { el.innerHTML = ''; return; }
  const b = (on, fn, icon, label, sub, title) => on ? `<button class="ct-dlb" onclick="${fn}" title="${esc(title)}"><i class="${icon}"></i><span><b>${label}</b><small>${sub}</small></span></button>` : '';
  const trello = gbp.some(t => t.status === 'approved') && c.trello_card_id;
  el.innerHTML = `<div class="ct-dl"><div class="hd"><i class="fa-solid fa-download"></i> Downloads <small>Send these to the client or keep a copy. Every written piece, any status.</small></div><div class="row">
    ${b(web.length, 'downloadContentDocx()', 'fa-regular fa-file-word', 'Blogs & pages', `${web.length} Word doc${web.length === 1 ? '' : 's'}${web.length > 1 ? ', by month' : ''}`, 'Each blog, page and pillar as its own Word document, with its publish date, keyword and SEO fields')}
    ${b(gbp.length, 'downloadGbpDocx()', 'fa-regular fa-file-word', 'GBP posts', `${gbp.length} post${gbp.length === 1 ? '' : 's'} in one Word doc`, 'Every Business Profile post in one Word document, in posting order')}
    ${b(gbp.length, 'downloadGbpPdf()', 'fa-regular fa-file-pdf', 'GBP posts', 'PDF for approval', 'One letter-size PDF of every Business Profile post with the partner logo')}
    ${b(T.length, 'downloadClientDoc()', 'fa-solid fa-file-export', 'Client doc', 'approved pieces, branded', 'A clean, partner-branded summary of the approved pieces')}
    ${b(T.length, 'downloadAllContent()', 'fa-solid fa-file-zipper', 'Everything', 'plain text, zipped', 'Every written piece as a .txt file, zipped in one folder per month')}
    ${b(trello, 'sendGbpPostsToTrello()', 'fa-brands fa-trello', 'GBP posts to Trello', 'approved ones, on the card', 'Put every approved Business Profile post on the client\'s Trello card')}
  </div></div>`;
}
function ctPaint() {
  const c = activeClient, el = document.getElementById('ct-main'); if (!c || !el) return;
  try { ctDl(); } catch (e) { console.warn('downloads', e); }
  const x = CT.extra[c.id] || { drafts: {}, live: {} };
  const m = CT.month || ctNowMonth(c), nowM = ctNowMonth(c), last = ctLastMonth(c);
  const hasPlan = !!((PK.campaign || []).length || (PK.topics || []).length);
  if (!hasPlan) {
    el.innerHTML = `<div class="ct-card" style="text-align:center;padding:30px"><b style="font-size:16px;color:var(--s-head)">Nothing to write yet.</b><p style="color:var(--s-mut);margin:6px 0 14px">The plan has to be built first. Topics appear after the audit.</p><button class="ct-btn" onclick="showPTab(1)">Go to Setup <i class="fa-solid fa-arrow-right"></i></button></div>`;
    return;
  }
  const w = c.engagement_start_date && typeof calWindow === 'function' ? calWindow(c.engagement_start_date, m) : null;
  const monthName = `Month ${m}`, range = w ? `${ctShort(w.start)} – ${ctShort(w.end)}` : '';
  const sched = typeof contentSchedule === 'function' ? contentSchedule() : {};
  const gSched = typeof gbpSchedule === 'function' ? gbpSchedule() : {};
  const whenOf = t => { const d = dueAtOf(t); if (d) return Date.parse(d); const k = t._id || t.title; if (t.kind === 'gbp_post') return gSched[k] ? gSched[k].when.getTime() : null; return sched[k] ? Date.parse(sched[k]) : null; };
  // this month's pieces (website content; GBP posts get their own calendar)
  const all = (PK.topics || []).map((t, i) => ({ t, i, m: ctMonthOf(t), st: ctState(t, c, x) })).filter(o => !ctInTray(o.t));
  // Pieces from later months that are already written (or being written) show
  // in the current month too, tagged with the month they count toward: work
  // made early for review (a new template's first city) shouldn't hide.
  const early = o => m === nowM && o.m > nowM && ['writing', 'review', 'approved'].includes(o.st.col);
  const inMonth = all.filter(o => o.t.kind !== 'gbp_post' && (o.m === m || (!o.m && m === nowM) || early(o)));
  const topics = all.filter(o => o.st.col === 'topic' && (o.m === m || (!o.m && m === nowM)));   // website pieces and Business Profile posts
  const cols = { writing: [], review: [], approved: [], live: [] };
  inMonth.forEach(o => { if (cols[o.st.col]) cols[o.st.col].push(o); });
  const gbpM = all.filter(o => o.t.kind === 'gbp_post' && (o.m === m || (!o.m && m === nowM)));
  const allReview = all.filter(o => o.st.col === 'review');
  const toPublish = all.filter(o => o.st.col === 'approved' && o.t.kind !== 'gbp_post');
  // contract meter: this month's planned content deliverables that are approved or live
  const planned = (PK.campaign || []).filter(d => (d.month_offset || 1) === m && d.state !== 'skipped' && !['fix', 'audit', 'reporting'].includes(d.kind) && d.engine !== 'reporting');
  const doneN = planned.filter(d => { if (d.delivered_at || d.state === 'delivered') return true; const t = (PK.topics || []).find(y => y._id === d.topic_id); return t && t.status === 'approved'; }).length;
  const pct = planned.length ? Math.round(100 * doneN / planned.length) : 0;
  const sum = [[cols.review.length, 'to review'], [cols.writing.length, 'writing'], [cols.approved.length, 'approved'], [cols.live.length, 'scheduled or live'], [topics.length, 'topic' + (topics.length === 1 ? '' : 's') + ' to approve']].filter(a => a[0]).map(a => `<b>${a[0]}</b> ${a[1]}`).join(' · ');
  let primary = '';
  if (allReview.length) primary = `<button class="ct-btn" onclick="ctOpen(${allReview[0].i})">Review ${allReview.length} draft${allReview.length > 1 ? 's' : ''} <i class="fa-solid fa-arrow-right"></i></button>`;
  else if (toPublish.length) primary = `<button class="ct-btn" onclick="showPTab(4)">Publish ${toPublish.length} approved item${toPublish.length > 1 ? 's' : ''} <i class="fa-solid fa-arrow-right"></i></button>`;
  const paused = c.status && c.status !== 'active';
  const card = o => {
    const t = o.t, ty = (typeof CAL_TYPES !== 'undefined' && CAL_TYPES[t.kind]) || ['Content', 'fa-pen-nib', '#629AD0'];
    const when = o.st.at ? Date.parse(o.st.at) : whenOf(t);
    const dr = x.drafts[t._id];
    let age = '';
    if (o.st.col === 'review' && dr) { const n = ctDaysSince(dr.created_at); if (n != null) age = n >= 14 ? `<span class="ct-chip red">waiting ${n} days</span>` : n ? `<span class="ct-chip">waiting ${n} day${n > 1 ? 's' : ''}</span>` : '<span class="ct-chip blue">new</span>'; }
    let score = '';
    if (t.body && o.st.col !== 'writing' && typeof scoreContent === 'function') { try { const sc = scoreContent(t.body, t.keyword, t.title, t.kind || 'blog').score; score = `<span class="ct-score ${sc >= 80 ? 'good' : sc >= 50 ? 'ok' : 'bad'}" title="Content score">${sc}</span>`; } catch (_) {} }
    const flagged = t.body && typeof qaScan === 'function' && qaScan(t.body).blocking.length;
    const status = o.st.col === 'live' ? (o.st.live ? `<span class="ct-chip ok"><i class="fa-regular fa-circle-check"></i> Live</span>${o.st.url ? ` <a href="${esc(o.st.url)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">View</a>` : ''}` : `<span class="ct-chip blue"><i class="fa-regular fa-clock"></i> Scheduled on site</span>`) : o.st.col === 'writing' ? (o.st.inLine ? `<span class="ct-chip">In line to write</span><button class="ct-btn ghost sm" onclick="event.stopPropagation();ctWriteTopic(${o.i})">Write now</button>` : '<span class="ct-chip"><i class="fa-solid fa-circle-notch fa-spin"></i> Writing</span>') : '';
    return `<div class="ct-item${age.includes('red') ? ' old' : ''}" ${o.st.col === 'writing' ? 'style="cursor:default"' : `onclick="ctOpen(${o.i})" title="Open the editor"`}>
      <div class="ty" style="color:${ty[2]}"><i class="fa-solid ${ty[1]}"></i> ${esc(ty[0])}</div><b>${esc(t.title)}</b>
      <div class="mt">${when ? `<span><i class="fa-regular fa-calendar"></i> ${esc(ctDay(when))}</span>` : ''}${o.m && o.m !== m ? `<span class="ct-chip" title="Made early. It still counts toward Month ${o.m}.">Month ${o.m}</span>` : ''}${age}${score}${flagged ? '<span class="ct-chip red">Needs a fix</span>' : ''}${status}</div></div>`;
  };
  const col = k => { const d = CT_COLS.find(z => z.k === k), list = cols[k];
    return `<div class="ct-col ${k}"><h4><i class="fa-solid ${d.icon}"></i> ${d.label}<span>${list.length}</span></h4>${list.length ? list.sort((a, b) => (whenOf(a.t) || 9e15) - (whenOf(b.t) || 9e15)).map(card).join('') : `<div class="ct-empty">${k === 'review' ? 'Nothing waiting on you' : 'None'}</div>`}</div>`; };
  const topicRow = o => { const t = o.t, i = o.i, ty = (typeof CAL_TYPES !== 'undefined' && CAL_TYPES[t.kind]) || ['Content'];
    const rej = CT.rejecting === i ? `<div class="ct-rej">Why? ${CT_REJECT.map(r => `<button class="ct-btn ghost sm" onclick="ctReject(${i},'${r}')">${r}</button>`).join('')}<button class="ct-btn ghost sm" onclick="CT.rejecting=null;ctPaint()">Cancel</button></div>` : '';
    return `<div class="ct-topic"><div><input class="t" value="${esc(t.title)}" oninput="editTopicTitle(${i},this.value)" onchange="saveTopicTitle(${i},this.value)" aria-label="Title">
        <div class="kw"><i class="fa-solid fa-magnifying-glass"></i><input value="${esc(t.keyword)}" size="${Math.max(14, String(t.keyword || '').length + 2)}" style="width:auto" placeholder="target search" onchange="saveTopicKeyword(${i},this.value)" aria-label="Target search"><span class="ct-chip">${esc(ty[0])}</span></div>
        <div class="why">${esc(CT_WHY[t.source] || 'Part of the plan')}${t.keyword ? `: people search "${esc(t.keyword)}"` : ''}</div>${rej}</div>
      <div class="acts">${CT.writing[t._id] ? '<span class="ct-chip"><i class="fa-solid fa-circle-notch fa-spin"></i> Writing</span>' : `<button class="ct-btn mint sm" onclick="ctWriteTopic(${i})"${paused ? ' disabled' : ''}><i class="fa-solid fa-check"></i> Approve topic</button><button class="ct-btn ghost sm" onclick="CT.rejecting=${i};ctPaint()">Reject</button>`}</div></div>`; };
  const nothing = !inMonth.length && !gbpM.length;
  const nextW = c.engagement_start_date && typeof calWindow === 'function' ? calWindow(c.engagement_start_date, m + 1) : null;
  el.innerHTML = `${paused ? `<div class="ct-banner"><i class="fa-solid fa-circle-pause"></i> This client is ${esc(c.status)}. Nothing goes to the site until they're active again.</div>` : ''}
    <div class="ct-top"><div class="ct-mon"><button onclick="ctShift(-1)" ${m <= 1 ? 'disabled' : ''} aria-label="Previous month"><i class="fa-solid fa-chevron-left"></i></button>
        <b>${esc(w && typeof calMonthLabel === 'function' ? calMonthLabel(c.engagement_start_date, m) : monthName)} <small>Month ${m}${last ? ' of ' + last : ''}${m === nowM ? ' · now' : ''}</small></b>
        <button onclick="ctShift(1)" ${m >= last ? 'disabled' : ''} aria-label="Next month"><i class="fa-solid fa-chevron-right"></i></button></div>
      <div class="ct-sum">${sum || 'Nothing planned this month'}${planned.length ? `<div class="ct-meter"><div><i style="width:${pct}%"></i></div><span>${doneN} of ${planned.length} planned pieces ready</span></div>` : ''}</div>
      <button class="ct-btn ghost sm" onclick="ctSuggest(this)"><i class="fa-regular fa-lightbulb"></i> Suggest topics</button>${primary}</div>
    ${topics.length ? `<section class="ct-sec"><h3>Topics to <strong>approve</strong></h3><p class="lead" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><span style="flex:1">Nothing is written until a topic is approved. Fix the title or search first if it's off.</span>${topics.length > 1 && !paused ? `<button class="ct-btn mint sm" onclick="ctApproveAll(${JSON.stringify(topics.map(o => o.t._id)).replace(/"/g, '&quot;')})"><i class="fa-solid fa-check-double"></i> Approve all ${topics.length}</button>` : ''}</p><div class="ct-card">${topics.map(topicRow).join('')}</div></section>` : ''}
    ${nothing ? `<div class="ct-card" style="text-align:center;padding:26px"><i class="fa-regular fa-calendar-check" style="display:block;font-size:22px;color:#629AD0;margin:0 0 10px"></i><b style="color:var(--s-head)">Nothing to write in ${esc(monthName)}.</b><p style="color:var(--s-mut);margin:6px 0 0">${nextW && m < last ? `Next up: Month ${m + 1} starts ${esc(ctDay(nextW.start))}.` : 'New topics show up here once they are suggested or planned for this month.'}</p></div>`
      : `<section class="ct-sec"><h3>This month's <strong>writing</strong></h3><p class="lead">Click a card to read, edit and approve it. Anything waiting more than 14 days turns red.</p>
      <div class="ct-board">${CT_COLS.map(z => col(z.k)).join('')}</div></section>
      ${gbpM.length ? ctGbpHtml(c, m, gbpM, gSched) : ''}`}`;
}

// ── Business Profile posts: a day grid for the month ───────────────────────
function ctGbpHtml(c, m, posts, gSched) {
  const w = c.engagement_start_date && typeof calWindow === 'function' ? calWindow(c.engagement_start_date, m) : null;
  const rows = posts.map(o => { const dl = deliveredAt(o.t), s = gSched[o.t._id || o.t.title], d = ctDeliv(o.t);
    const at = dl && dl !== '1' ? Date.parse(dl) : s ? s.when.getTime() : d && d.due_at ? Date.parse(d.due_at) : null;
    return Object.assign({}, o, { at, posted: !!dl, catchup: !!(s && s.catchup), deliv: d }); }).sort((a, b) => (a.at || 9e15) - (b.at || 9e15));
  const key = ms => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
  const posted = rows.filter(r => r.posted).length, catchN = rows.filter(r => r.catchup && !r.posted).length;
  const monthName = w ? `${ctShort(w.start)} – ${ctShort(w.end)}` : `Month ${m}`;
  let grid = '';
  if (w) {
    const byDay = {}; rows.forEach(r => { if (r.at) (byDay[key(r.at)] = byDay[key(r.at)] || []).push(r); });
    const first = new Date(w.start), lead = new Date(first.toLocaleString('en-US', { timeZone: 'America/Chicago' })).getDay();
    const today = key(Date.now());
    let cells = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => `<div class="dow">${d}</div>`).join('') + '<div class="day blank"></div>'.repeat(lead);
    for (let ms = w.start; ms <= w.end + 1; ms += 864e5) {
      const k = key(ms), list = byDay[k] || [], dt = new Date(ms);
      const dn = dt.toLocaleDateString('en-US', { day: 'numeric', timeZone: 'America/Chicago' });
      const lab = dn === '1' || ms === w.start ? dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Chicago' }) : dn;
      cells += `<div class="day${k === today ? ' today' : ''}" data-pd-drop="ct:${ms}" ondragover="calDragOver(event)" ondragleave="calDragLeave(event)" ondrop="ctDropDay(event,${ms})"><div class="dn">${esc(lab)}</div>${list.map(r => `<span class="ct-post${r.posted ? ' posted' : ''}${r.catchup && !r.posted ? ' catch' : ''}" ${!r.posted && r.deliv ? `data-pd="${esc(r.deliv.id)}"` : ''} onclick="ctOpen(${r.i})" title="${esc(r.t.title)}">${r.posted ? '<i class="fa-solid fa-check"></i> ' : ''}${esc(r.t.title)}</span>`).join('')}</div>`;
    }
    grid = `<div class="ct-gbp">${cells}</div>`;
  }
  const list = rows.map(r => { const t = r.t;
    const st = r.posted ? '<span class="ct-chip ok"><i class="fa-solid fa-check"></i> Posted</span>' : t.status === 'approved' ? '<span class="ct-chip blue">Approved</span>' : t.status === 'drafted' ? '<span class="ct-chip warn">Needs your review</span>' : '<span class="ct-chip">Not written yet</span>';
    const len = t.body ? t.body.trim().length : 0;
    return `<li><span class="d">${r.at ? esc(ctDay(r.at)) : 'No date'}</span><span><b style="font-weight:700">${esc(t.title)}</b> ${st}${r.catchup && !r.posted ? ' <span class="ct-chip warn">catch-up</span>' : ''}${len > (typeof GBP_MAX !== 'undefined' ? GBP_MAX : 1500) ? ` <span class="ct-chip red">${len.toLocaleString()} characters</span>` : ''}</span>
      <span style="display:flex;gap:6px"><button class="ct-btn ghost sm" onclick="ctOpen(${r.i})">Open</button>${t.status === 'approved' ? `<button class="ct-btn ghost sm" onclick="markPosted(${r.i}${r.posted ? ',true' : ''})">${r.posted ? 'Undo posted' : 'Mark posted'}</button>` : ''}</span></li>`; }).join('');
  return `<section class="ct-sec"><h3><strong>Business Profile</strong> posts</h3><p class="lead">${esc(monthName)}: ${rows.length - posted} due · ${posted} posted${catchN ? ` · ${catchN} catch-up from earlier months` : ''}. Drag a post to another day.</p>
    <div class="ct-card">${grid}<ul class="ct-plist">${list}</ul></div></section>`;
}
async function ctDropDay(e, dayMs) {
  e.preventDefault(); e.currentTarget.classList.remove('over');
  const id = CAL.dragId || (e.dataTransfer && e.dataTransfer.getData('text/plain')); CAL.dragId = null;
  if (!id) return;
  await calMoveToDay(id, dayMs);
  ctPaint();
}

// ── actions ────────────────────────────────────────────────────────────────
function ctOpen(i) { if (PK.topics[i]) openDraft(i); }
function ctSuggest(btn) {
  if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Thinking'; }
  Promise.resolve(suggestTopics()).finally(() => { if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-regular fa-lightbulb"></i> Suggest topics'; } const s = document.getElementById('ct-sugg'); if (s && s.textContent.trim()) s.scrollIntoView({ behavior: 'smooth', block: 'center' }); });
}
async function ctWriteTopic(i) {
  const t = PK.topics[i]; if (!t || !t._id || CT.writing[t._id]) return;
  CT.writing[t._id] = true; t.status = 'drafting'; ctPaint();
  showToast(`Writing "${t.title}". It'll show up under Needs your review.`);
  if (!t.topicOk) { const at = new Date().toISOString(); const { error: okErr } = await sb.from('content_topics').update({ topic_approved_at: at, topic_approved_by: me.id || null }).eq('id', t._id); if (!okErr) t.topicOk = at; }
  try {
    const { data, error } = await sb.functions.invoke('generate-content', { body: { topic_id: t._id } });
    if (error || (data && data.error)) throw new Error('failed');
    try { await sb.from('deliverables').update({ state: 'ready', draft_id: (data && data.draft_id) || null }).eq('topic_id', t._id); } catch (_) {}
    await reloadDrafts();
    t.status = 'drafted';
    if (activeClient) CT.extra[activeClient.id] = null;
    showToast(`Draft ready: ${t.title}`, false, true);
  } catch (_) {
    t.status = 'queued';
    showToast(`We couldn't write "${t.title}". It's approved and stays in line, so the writer tries again tonight, or press Write now.`, true);
  } finally { delete CT.writing[t._id]; renderQueue(); }
}
async function ctApproveAll(ids) {
  const list = (ids || []).map(id => PK.topics.findIndex(t => t._id === id)).filter(i => i >= 0);
  if (!list.length) return;
  const at = new Date().toISOString();
  const { error } = await sb.from('content_topics').update({ topic_approved_at: at, topic_approved_by: me.id || null }).in('id', list.map(i => PK.topics[i]._id));
  if (error) { showToast('Not approved: ' + error.message, true); return; }
  list.forEach(i => { PK.topics[i].topicOk = at; });
  showToast(`${list.length} topics approved. Writing them now.`, false, true);
  // write two at a time so the page stays responsive
  for (let k = 0; k < list.length; k += 2) await Promise.all(list.slice(k, k + 2).map(i => ctWriteTopic(i)));
}
async function ctReject(i, reason) {
  const t = PK.topics[i]; if (!t || !t._id) return;
  CT.rejecting = null;
  const { error } = await sb.from('content_topics').update({ status: 'retired' }).eq('id', t._id);
  if (error) { showToast('Could not reject it: ' + error.message, true); ctPaint(); return; }
  try { await sb.from('deliverables').update({ state: 'planned', topic_id: null }).eq('topic_id', t._id); } catch (_) {}
  try { await sb.from('plan_changes').insert({ client_id: activeClient.id, title: `Topic rejected: ${t.title}`, site_result: 'Rejected: ' + reason }); } catch (_) {}
  PK.topics.splice(i, 1);
  renderQueue(); if (typeof renderEngines === 'function') renderEngines();
  showToast(`Rejected "${t.title}" (${reason.toLowerCase()}). Use Suggest topics for a replacement.`, false, true);
}

// ── draft editor extras: image, alt text, "Before you approve" ─────────────
function ctProblems(t, body) {
  const block = [], warn = [], max = typeof GBP_MAX !== 'undefined' ? GBP_MAX : 1500;
  if (t.kind === 'gbp_post') { const n = body.trim().length; if (n > max) block.push({ text: `This post is ${n.toLocaleString()} characters, ${(n - max).toLocaleString()} over Google's limit.`, fix: 'Shorten it for me', instr: `Shorten this Google Business Profile post to under ${max - 100} characters. Keep the main message and the call to action.` }); }
  if (typeof qaScan === 'function') qaScan(body).blocking.forEach(b => block.push({ text: b.charAt(0).toUpperCase() + b.slice(1) + '.', fix: 'Fix it for me', instr: 'COMPLIANCE REWRITE: remove this problem and replace it with compliant copy, using only real facts about the business: ' + b + '. Also remove any testimonials, invented credentials, uncited statistics and bracketed placeholders.' }));
  // the three most useful content-score suggestions, in plain words
  if (typeof scoreContent === 'function' && body.trim()) {
    try {
      scoreContent(body, t.keyword, t.title, t.kind || 'blog').checks.filter(c => !c.ok).sort((a, b) => (b.weight || 0) - (a.weight || 0)).slice(0, 3).forEach(c => {
        if (/^Length /.test(c.label) && ctLong(t)) warn.push({ text: `Only ${ctWords(body)} words. ${c.hint}`, fix: 'Ask for a longer version', instr: 'Expand this piece with more specific, useful detail for this business and area so it is at least ' + ((c.label.match(/target (\d+)/) || [])[1] || 600) + ' words. Keep the structure and headings.' });
        else warn.push({ text: String(c.hint || c.label).replace(/<[^>]+>/g, ''), fix: null });
      });
    } catch (_) {}
  }
  return { block, warn };
}
function ctDmExtras(flash) {
  if (!document.body.classList.contains('ct-v2') || _draftIdx == null) return;
  const t = PK.topics[_draftIdx]; if (!t) return;
  const modal = document.querySelector('#draft-modal .modal.draft'); if (!modal) return;
  let box = document.getElementById('ct-dmx');
  if (!box) { box = document.createElement('div'); box.id = 'ct-dmx'; const anchor = document.getElementById('dm-section-anchor') || (document.getElementById('dm-meta') || modal.querySelector(':scope > .dm-section-lab')); modal.insertBefore(box, anchor); }
  const edit = typeof canEditContent === 'function' ? canEditContent() : true;
  const p = ctProblems(t, dmGetBody());
  const pRow = (q, k) => `<div><span>${esc(q.text)}</span>${q.fix && edit ? `<button class="ct-btn ghost sm" onclick="ctFix(${k})">${esc(q.fix)}</button>` : ''}</div>`;
  CT.fixes = [...p.block, ...p.warn];
  box.innerHTML = `<div class="ct-dmx"><div class="img" style="${t.image ? `background-image:url('${esc(t.image)}')` : ''}">${t.image ? '' : '<i class="fa-regular fa-image"></i>'}</div>
      <div><label>${t.kind === 'gbp_post' ? 'Post photo' : 'Featured image'}</label>
        <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px"><button class="ct-btn ghost sm" onclick="imgOpen()"${edit ? '' : ' disabled'}><i class="fa-solid fa-arrows-rotate"></i> ${t.image ? 'Swap' : 'Find an image'}</button>${t.image ? '<span style="font-size:12px;color:var(--s-mut)">Ships with the post</span>' : ''}</div>
        ${t.image ? `<label for="ct-alt">Alt text</label><input id="ct-alt" value="${esc(t.image_alt || t.keyword || '')}" onchange="ctSaveAlt(this.value)"${edit ? '' : ' disabled'}>` : ''}</div></div>
    ${p.block.length ? `<div class="ct-probs block${flash ? ' flash' : ''}"><h5>Fix before approving</h5>${p.block.map((q, k) => pRow(q, k)).join('')}</div>` : ''}
    ${p.warn.length ? `<div class="ct-probs"><h5>Worth a look</h5>${p.warn.map((q, k) => pRow(q, p.block.length + k)).join('')}</div>` : ''}`;
  if (flash) box.scrollIntoView({ behavior: 'smooth', block: 'center' });
}
function ctFix(k) {
  const q = (CT.fixes || [])[k]; if (!q || !q.instr) return;
  const box = document.getElementById('dm-instr'); if (!box) return;
  box.value = q.instr;
  requestRewrite();
}
async function ctSaveAlt(v) { const t = PK.topics[_draftIdx]; if (!t || !t.image) return; await setDraftImage(t.image, v.trim() || t.keyword || t.title, 'Alt text saved'); }

// ── after approval: say where it goes, and schedule it on a WordPress site ─
function ctAfterApprove(t) {
  const c = activeClient; if (!c) return;
  const site = ctSite(c) || 'the site';
  if (t.kind === 'gbp_post') {
    const s = typeof gbpSchedule === 'function' && gbpSchedule()[t._id || t.title];
    showToast(`Approved. It's on the posting list${s ? ' for ' + ctDay(s.when.getTime()) : ''}.`, false, true);
  } else if (ctWpOn(c) && c.wp_api_key && (!c.status || c.status === 'active')) {
    const when = typeof contentSchedule === 'function' && contentSchedule()[t._id || t.title];
    showToast(`Approved. It goes live${when ? ' on ' + ctDay(Date.parse(when)) : ''} on ${site}. Sending it to the site now.`, false, true);
    ctQueuePush();
  } else {
    showToast(`Approved. It's on the hand-off list for ${site}.`, false, true);
  }
  if (c) CT.extra[c.id] = null;
  ctRender();
}
function ctQueuePush() {
  clearTimeout(CT.pushTimer);
  const cid = activeClient && activeClient.id;
  CT.pushTimer = setTimeout(async () => {
    if (!activeClient || activeClient.id !== cid) return;
    if (CT.pushing) { ctQueuePush(); return; }
    if (typeof sfPushQuiet !== 'function') return;
    CT.pushing = true;
    try {
      const r = await sfPushQuiet();
      if (r.ok) showToast(`Scheduled on ${ctSite(activeClient)}${r.scheduled != null ? `: ${r.scheduled} post${r.scheduled === 1 ? '' : 's'} set to go live on their dates` : ''}.`, false, true);
      else showToast(`Approved, but it couldn't be sent to the site (${r.error || 'unknown problem'}). Use "Schedule posts on the site" from the menu to try again.`, true);
      if (typeof CS !== 'undefined') CS.extra[cid] = null;
      CT.extra[cid] = null;
      if (typeof csRender === 'function') csRender();
      ctRender();
    } finally { CT.pushing = false; }
  }, 6000);
}

// ── hooks into the console ─────────────────────────────────────────────────
if (typeof renderQueue === 'function') { const _ctRenderQueue = renderQueue; renderQueue = function () { _ctRenderQueue.apply(this, arguments); try { ctRender(); } catch (e) { console.warn('content studio', e); } }; }
if (typeof openDraft === 'function') { const _ctOpenDraft = openDraft; openDraft = function () { _ctOpenDraft.apply(this, arguments); try { ctDmExtras(); } catch (e) { console.warn('editor extras', e); } }; }
if (typeof renderDraftScore === 'function') { const _ctScore = renderDraftScore; renderDraftScore = function () { _ctScore.apply(this, arguments); if (document.getElementById('ct-dmx')) { clearTimeout(CT.dmT); CT.dmT = setTimeout(() => { try { ctDmExtras(); } catch (_) {} }, 400); } }; }
if (typeof setDraftImage === 'function') { const _ctSetImg = setDraftImage; setDraftImage = async function () { await _ctSetImg.apply(this, arguments); try { ctDmExtras(); } catch (_) {} }; }
if (typeof approveDraft === 'function') {
  const _ctApprove = approveDraft;
  approveDraft = function () {
    if (!document.body.classList.contains('ct-v2') || _draftIdx == null) return _ctApprove.apply(this, arguments);
    const t = PK.topics[_draftIdx]; if (!t) return;
    if (typeof canEditContent === 'function' && !canEditContent()) return;
    if (ctProblems(t, dmGetBody()).block.length) { ctDmExtras(true); showToast('Fix the item at the top first. Each one has a button that does it for you.', true); return; }
    const was = t.status;
    _ctApprove.apply(this, arguments);
    if (t.status === 'approved' && was !== 'approved') ctAfterApprove(t);
  };
}
