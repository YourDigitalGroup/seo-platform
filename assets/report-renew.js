// ════════════════════════════════════════════════════════════
//  REPORT AND RENEW (console V5.66.0, redesign stage 5)
//  Step 5 of a client:
//    • Report readiness: "December report: 4 of 6 ready", one row per thing
//      the report needs (Search Console data, reviews, content live, fixes
//      applied, Business Profile posts, listings, the report itself, plus
//      the data checks from the Digital dashboard), each green / amber / red
//      with a button to the step that fixes it.
//    • The report: built date, sent status, Open / Print to PDF / Rebuild,
//      and the client's Looker Studio link (saved per client).
//    • Send: "Mark as sent to <partner>" records the date and who. With red
//      rows it says what will be blank and asks for a note.
//    • Contract: month N of M and the end date, Renew +3 / +6 / +12 months
//      (re-plans the calendar, Undo, the account manager gets an email),
//      Make evergreen, Let it end (asks why), Pause / Resume.
//    • Next month: when it starts and that its topics show up on Write.
//  Sent records, the Looker link and the contract decision live in
//  clients.setup (report_sent[YYYY-MM], looker_url, contract).
//  The older sections (progress report bar, deliverables, white-label
//  report preview, roadmap, engines) stay below in "More".
// ════════════════════════════════════════════════════════════
const RR = { extra: {}, sending: false, ending: false, renew: null, editLooker: false, busy: false };
const RR_END_REASONS = ['Budget', 'Not seeing results', 'Moving to another vendor', 'Business closed or sold', 'Other'];
const rrShort = ms => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Chicago' });
const rrLong = ms => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/Chicago' });
const rrDay = iso => Date.parse(String(iso).length === 10 ? iso + 'T12:00:00Z' : iso);
const rrMonthKey = (d = new Date()) => d.toISOString().slice(0, 7);
const rrMonthName = (d = new Date()) => d.toLocaleDateString('en-US', { month: 'long' });
function rrSetup(c) { return (typeof CS !== 'undefined' && CS.extra[c.id] && CS.extra[c.id].setup) || c.setup || {}; }

// ── data ───────────────────────────────────────────────────────────────────
async function rrLoad(c, force) {
  if (!force && RR.extra[c.id]) return RR.extra[c.id];
  let row = null;
  try { if (typeof dashLoad === 'function') { const rows = await dashLoad(force); row = rows.find(r => r.id === c.id) || null; } } catch (e) { console.warn('report readiness', e); }
  const { data: cl } = await sb.from('clients').select('setup,contract_end_date,contract_end_on,contract_length_months,contract_is_evergreen,status').eq('id', c.id).maybeSingle();
  if (cl) { c.setup = cl.setup || c.setup; ['contract_end_date', 'contract_end_on', 'contract_length_months', 'contract_is_evergreen', 'status'].forEach(k => { if (cl[k] !== undefined) c[k] = cl[k]; }); }
  return (RR.extra[c.id] = { row });
}
async function rrSaveSetup(patch) {
  const c = activeClient; if (!c) return false;
  const { data: cur, error: rErr } = await sb.from('clients').select('setup').eq('id', c.id).maybeSingle();
  if (rErr) { showToast('Not saved: ' + rErr.message, true); return false; }
  const setup = Object.assign({}, (cur && cur.setup) || {}, patch);
  const { error } = await sb.from('clients').update({ setup }).eq('id', c.id);
  if (error) { showToast('Not saved: ' + error.message, true); return false; }
  c.setup = setup; if (typeof CS !== 'undefined' && CS.extra[c.id]) CS.extra[c.id].setup = setup;
  const gc = typeof groupClients !== 'undefined' && groupClients.find(x => x.id === c.id); if (gc) gc.setup = setup;
  return true;
}

// ── readiness ──────────────────────────────────────────────────────────────
function rrReadiness(c) {
  const x = RR.extra[c.id] || {}, r = x.row, rows = [];
  const nowM = typeof ctNowMonth === 'function' ? ctNowMonth(c) : 1;
  const monthOf = t => (typeof ctMonthOf === 'function' ? ctMonthOf(t) : 0);
  const go = (label, js) => ({ label, js });
  // Search Console
  if (r) {
    const h = r.health;
    if (!r.gsc) rows.push({ lv: 'bad', name: 'Search Console data', text: 'No data. Search Console isn\'t connected.', act: go('Connect it', "showPTab(1);csScrollTo('su2-conn')") });
    else if (h && h.status && h.status !== 'success') rows.push({ lv: 'bad', name: 'Search Console data', text: 'The last pull failed' + (h.error ? ': ' + h.error : '') + '.', act: go('Check it', "showPTab(1);csOpenMore('gsc')") });
    else if (h && h.ok_at) rows.push({ lv: Date.now() - Date.parse(h.ok_at) > 10 * 864e5 ? 'warn' : 'ok', name: 'Search Console data', text: 'Pulled ' + rrShort(Date.parse(h.ok_at)) + '.', act: null });
    else rows.push({ lv: 'warn', name: 'Search Console data', text: 'Connected, not pulled yet.', act: go('Check it', "showPTab(1);csOpenMore('gsc')") });
    // reviews
    if (!r.rep_on) rows.push({ lv: 'bad', name: 'Reviews', text: 'No review source linked.', act: go('Link it', "showPTab(1);csScrollTo('su2-conn')") });
    else if (!r.rep) rows.push({ lv: 'warn', name: 'Reviews', text: 'Linked, not collected yet.', act: go('Open reviews', "showPTab(1);csOpenMore('rep')") });
    else rows.push({ lv: 'ok', name: 'Reviews', text: `${r.rep.rating ? Number(r.rep.rating).toFixed(1) + ' stars, ' : ''}${r.rep.total || 0} reviews${r.rep.new ? `, ${r.rep.new} new` : ''}.`, act: null });
    // listings
    if (r.llo_on) rows.push(r.llo ? { lv: Number(r.llo.attn) > 0 ? 'warn' : 'ok', name: 'Listings', text: `${r.llo.live || 0} of ${r.llo.total || 0} directories live${Number(r.llo.attn) > 0 ? `, ${r.llo.attn} need attention` : ''}.`, act: Number(r.llo.attn) > 0 ? go('Open listings', "showPTab(1);csOpenMore('llo')") : null } : { lv: 'warn', name: 'Listings', text: 'Not synced yet.', act: go('Open listings', "showPTab(1);csOpenMore('llo')") });
  } else {
    rows.push({ lv: 'warn', name: 'Search Console and reviews', text: c.status && c.status !== 'active' ? 'Not checked while the client is ' + c.status + '.' : 'Checking…', act: null });
  }
  // content live this month
  const site = (PK.topics || []).filter(t => t.kind !== 'gbp_post' && monthOf(t) === nowM && t.status !== 'retired');
  const liveN = site.filter(t => { if (typeof deliveredAt === 'function' && deliveredAt(t)) return true; const ev = typeof PB !== 'undefined' && PB.extra[c.id] && PB.extra[c.id].live[t._id]; return ev && ev.published_at && Date.parse(ev.published_at) <= Date.now(); }).length;
  if (site.length) rows.push({ lv: liveN >= site.length ? 'ok' : liveN ? 'warn' : 'bad', name: 'Content live this month', text: `${liveN} of ${site.length} live.`, act: liveN < site.length ? go('Publish', 'showPTab(4)') : null });
  // fixes applied
  const fx = (PK.fixes || []).filter(f => f.status !== 'dismissed');
  if (fx.length) { const ap = fx.filter(f => f.status === 'pushed' || f.status === 'verified').length;
    const onSite = typeof PB !== 'undefined' && PB.extra[c.id] && typeof pbFixState === 'function' ? fx.filter(f => { const s = pbFixState(f, pbMode(c), PB.extra[c.id]); return s && s.k === 'applied'; }).length : ap;
    rows.push({ lv: onSite ? (onSite >= fx.length ? 'ok' : 'warn') : 'bad', name: 'Fixes applied', text: `${onSite} of ${fx.length} applied.`, act: onSite < fx.length ? go('Open the fix sheet', 'showPTab(4)') : null }); }
  // GBP posts
  const posts = (PK.topics || []).filter(t => t.kind === 'gbp_post' && monthOf(t) === nowM);
  if (posts.length) { const pn = posts.filter(t => deliveredAt(t)).length; rows.push({ lv: pn >= posts.length ? 'ok' : pn ? 'warn' : 'bad', name: 'Business Profile posts', text: `${pn} of ${posts.length} posted.`, act: pn < posts.length ? go('Open the post calendar', 'showPTab(3)') : null }); }
  // the report itself + data checks from the Digital dashboard
  const built = r && r.snap && (r.snap.built_at || r.snap.report_date);
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  rows.push(built && new Date(built) >= monthStart ? { lv: 'ok', name: 'Report', text: 'Built ' + rrShort(Date.parse(built)) + '.', act: null } : { lv: 'warn', name: 'Report', text: `Not built for ${rrMonthName()} yet.`, act: go('Build it', 'rrRebuild()') });
  if (r && typeof dashReportCheck === 'function') {
    dashReportCheck(r).flags.filter(f => /match|down|review|window|0 impressions|Business Profile stats/i.test(f[1])).forEach(f => rows.push({ lv: f[0], name: 'Data check', text: f[1] + (f[2] ? '. ' + f[2] + '.' : '.'), act: null }));
  }
  return rows;
}

// ── styles ─────────────────────────────────────────────────────────────────
function rrStyles() {
  if (document.getElementById('rr-css')) return;
  const s = document.createElement('style'); s.id = 'rr-css';
  s.textContent = `
  #v-package.v2 #ptab-5>.howto,#v-package.v2 #ptab-5>.section-h,#rr-old-slot>.howto{display:none}
  .rr{font-family:'Manrope',system-ui,sans-serif;color:var(--s-ink)}
  .rr-top{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin:0 0 16px} .rr-top .sum{flex:1;font-size:13.5px;color:var(--s-mut)}
  .rr-grid{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);gap:18px;align-items:start}
  .rr-sec{margin:0 0 18px} .rr-sec>h3{margin:0 0 10px;font-size:20px;font-weight:500;color:var(--s-head)} .rr-sec>h3 strong{font-weight:800} .rr-sec>h3 small{font-size:13px;color:var(--s-mut);font-weight:600;margin-left:10px}
  .rr-card{background:var(--s-card);border:1px solid var(--s-border);border-radius:22px;padding:14px 18px;box-shadow:0 1px 0 rgba(44,72,99,.04),0 8px 24px -12px rgba(44,72,99,.12)}
  .rr-row{display:grid;grid-template-columns:26px minmax(0,1fr) auto;gap:10px;align-items:center;padding:10px 0;border-top:1px solid var(--s-border);font-size:13.5px} .rr-row:first-child{border-top:0}
  .rr-row .d{width:22px;height:22px;border-radius:99px;display:flex;align-items:center;justify-content:center;font-size:11px}
  .rr-row.ok .d{background:var(--s-tint-green);color:var(--s-green-text)} .rr-row.warn .d{background:var(--s-tint-warn);color:var(--s-warn-text)} .rr-row.bad .d{background:var(--s-tint-crit);color:#C0392B}
  .rr-row b{color:var(--s-head);font-weight:700;margin-right:6px}
  .rr-meter{height:8px;border-radius:99px;background:var(--s-sunk);overflow:hidden;margin:2px 0 10px} .rr-meter i{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,#629AD0,#A2D29C);transition:width .5s}
  .rr-btn{border:0;border-radius:999px;padding:8px 14px;font:inherit;font-weight:700;font-size:12.5px;background:#629AD0;color:#fff;cursor:pointer;display:inline-flex;gap:7px;align-items:center;white-space:nowrap;text-decoration:none}
  .rr-btn:hover{background:#4F88BF} .rr-btn.ghost{background:var(--s-card);color:var(--s-ink);box-shadow:inset 0 0 0 1.5px var(--s-border)} .rr-btn.ghost:hover{box-shadow:inset 0 0 0 1.5px #629AD0}
  .rr-btn.big{padding:11px 20px;font-size:14px} .rr-btn.mint{background:#A2D29C;color:#1B3145} .rr-btn.mint:hover{background:#8FC688} .rr-btn.red{background:var(--s-tint-crit);color:#C0392B} .rr-btn:disabled{opacity:.55;cursor:default}
  .rr-acts{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
  .rr-k{font-size:11px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:var(--s-mut);margin:0 0 4px}
  .rr-big{font-size:16px;font-weight:800;color:var(--s-head);margin:0 0 4px} .rr-p{font-size:13.5px;color:var(--s-mut);margin:0 0 12px}
  .rr-hr{border:0;border-top:1px solid var(--s-border);margin:14px 0}
  .rr-in{width:100%;border:1px solid var(--s-border);border-radius:12px;padding:9px 12px;font:inherit;font-size:13px;background:var(--s-card);color:var(--s-ink);box-sizing:border-box}
  .rr-warnbox{background:var(--s-tint-warn);border-radius:14px;padding:10px 12px;font-size:13px;margin:0 0 10px;color:var(--s-ink)}
  .rr-chip{display:inline-flex;gap:5px;align-items:center;border-radius:999px;padding:2px 9px;font-size:11.5px;font-weight:700;background:var(--s-sunk);color:var(--s-mut)}
  .rr-chip.ok{background:var(--s-tint-green);color:var(--s-green-text)} .rr-chip.warn{background:var(--s-tint-warn);color:var(--s-warn-text)} .rr-chip.bad{background:var(--s-tint-crit);color:#C0392B}
  .rr-renew{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:8px 0}
  .rr-renew button{border:1.5px solid var(--s-border);background:var(--s-card);border-radius:16px;padding:10px;font:inherit;cursor:pointer;text-align:center;color:var(--s-ink)} .rr-renew button:hover,.rr-renew button.on{border-color:#629AD0;background:var(--s-tint-blue)}
  .rr-renew b{display:block;font-size:16px;color:var(--s-head)} .rr-renew small{font-size:11.5px;color:var(--s-mut)}
  .rr-next{display:flex;gap:10px;align-items:center;font-size:13.5px;color:var(--s-mut);background:var(--s-sunk);border-radius:16px;padding:12px 16px;margin:0 0 18px} .rr-next b{color:var(--s-ink)}
  .rr-more{margin-top:8px} .rr-more>summary{cursor:pointer;font-size:14px;font-weight:800;color:var(--s-head);padding:10px 2px;list-style:none} .rr-more>summary::-webkit-details-marker{display:none}
  .rr-more>summary::before{content:"\\f054";font-family:"Font Awesome 6 Free";font-weight:900;font-size:10px;margin-right:9px;display:inline-block;transition:transform .2s} .rr-more[open]>summary::before{transform:rotate(90deg)}
  @media (max-width:1000px){.rr-grid{grid-template-columns:1fr}} @media (max-width:600px){.rr-row{grid-template-columns:26px 1fr}.rr-row .rr-acts{grid-column:2}}
  `;
  document.head.appendChild(s);
}

// ── mount + paint ──────────────────────────────────────────────────────────
function rrMount() {
  const tab = document.getElementById('ptab-5'); if (!tab) return false;
  if (document.getElementById('rr')) return true;
  const wrap = document.createElement('div'); wrap.id = 'rr'; wrap.className = 'rr';
  wrap.innerHTML = `<div id="rr-main"></div><details class="rr-more" id="rr-old"><summary>More: progress report, deliverables, report preview, roadmap and engines</summary><div id="rr-old-slot"></div></details>`;
  tab.insertBefore(wrap, tab.firstChild);
  const slot = document.getElementById('rr-old-slot');
  [...tab.children].filter(n => n !== wrap).forEach(n => slot.appendChild(n));
  return true;
}
function rrRender(force) {
  const c = activeClient; if (!c || OFFLINE || typeof PK === 'undefined' || !PK) return;
  rrStyles(); if (!rrMount()) return;
  rrPaint();
  const cid = c.id;
  rrLoad(c, force).then(() => { if (activeClient && activeClient.id === cid) rrPaint(); }).catch(e => console.warn('report and renew', e));
}
function rrContract(c) {
  const ever = !!c.contract_is_evergreen, len = typeof contractLengthOf === 'function' ? contractLengthOf(c) : c.contract_length_months;
  const m = typeof ctNowMonth === 'function' ? ctNowMonth(c) : 1;
  const endIso = c.contract_end_date || c.contract_end_on || null;
  const endMs = !ever && endIso ? rrDay(endIso) : null;
  const days = endMs != null ? Math.round((endMs - Date.now()) / 864e5) : null;
  return { ever, len, m, endMs, days, ending: days != null && days <= 45 };
}
function rrPaint() {
  const c = activeClient, el = document.getElementById('rr-main'); if (!c || !el) return;
  const setup = rrSetup(c), key = rrMonthKey(), sent = (setup.report_sent || {})[key], dec = setup.contract || null;
  const g = (typeof groupOf === 'function' && groupOf(c)) || {};
  const partner = g.name && g.name !== '—' ? g.name : 'the partner';
  const rows = rrReadiness(c), good = rows.filter(r => r.lv === 'ok').length, bad = rows.filter(r => r.lv === 'bad');
  const ct = rrContract(c), paused = c.status && c.status !== 'active';
  const x = RR.extra[c.id] || {}, snap = x.row && x.row.snap;
  const builtAt = (snap && (snap.built_at || snap.report_date)) || (PK.report_meta && PK.report_meta.built_at) || null;
  const hasHtml = !!(PK.report_html && PK.report_html.length > 500);
  const decided = dec && dec.decision && (!dec.for_end || dec.for_end === (c.contract_end_date || c.contract_end_on));
  // primary action
  let primary;
  if (ct.ending && !decided && !paused) primary = `<button class="rr-btn big" onclick="document.getElementById('rr-contract').scrollIntoView({behavior:'smooth',block:'center'})">Renew contract <i class="fa-solid fa-arrow-right"></i></button>`;
  else if (!sent) primary = `<button class="rr-btn big" onclick="rrSendOpen()">Mark as sent <i class="fa-solid fa-arrow-right"></i></button>`;
  else primary = `<button class="rr-btn big ghost" onclick="navigate('home')">Back to My Day</button>`;
  const rowHtml = r => `<div class="rr-row ${r.lv}"><span class="d"><i class="fa-solid ${r.lv === 'ok' ? 'fa-check' : r.lv === 'warn' ? 'fa-exclamation' : 'fa-xmark'}"></i></span><span><b>${esc(r.name)}</b>${esc(r.text)}</span><span class="rr-acts">${r.act ? `<button class="rr-btn ghost" onclick="${r.act.js}">${esc(r.act.label)}</button>` : ''}</span></div>`;
  // report card
  const looker = setup.looker_url || '';
  const sendBox = RR.sending ? `<div class="rr-hr"></div>${bad.length ? `<div class="rr-warnbox"><b>${bad.length} section${bad.length > 1 ? 's' : ''} will be blank or wrong:</b> ${bad.map(b => esc(b.name.toLowerCase())).join(', ')}. Fix ${bad.length > 1 ? 'them' : 'it'} first, or send anyway and add a note.</div>` : ''}
      <textarea class="rr-in" id="rr-note" rows="2" placeholder="Note for the record (optional${bad.length ? ', recommended' : ''})"></textarea>
      <div class="rr-acts" style="margin-top:8px"><button class="rr-btn" onclick="rrMarkSent()"><i class="fa-solid fa-check"></i> Mark as sent to ${esc(partner)}</button><button class="rr-btn ghost" onclick="RR.sending=false;rrPaint()">Cancel</button></div>` : '';
  const reportCard = `<div class="rr-card"><div class="rr-k">The report</div>
      <div class="rr-big">${builtAt ? 'Built ' + esc(rrShort(Date.parse(builtAt))) : 'Not built yet'}${sent ? ` · sent ${esc(rrShort(Date.parse(sent.at)))}` : builtAt ? ' · not sent yet' : ''}</div>
      <p class="rr-p">${sent ? `Marked sent to ${esc(partner)} by ${esc(sent.by_name || 'someone')}${sent.note ? `: "${esc(sent.note)}"` : '.'}` : `Check it, then send it to ${esc(partner)} and mark it sent here.`}</p>
      <div class="rr-acts"><button class="rr-btn ghost" onclick="openReport()" ${hasHtml ? '' : 'disabled'}><i class="fa-regular fa-file-lines"></i> Open</button><button class="rr-btn ghost" onclick="printReport()" ${hasHtml ? '' : 'disabled'}><i class="fa-solid fa-print"></i> Print to PDF</button><button class="rr-btn ghost" onclick="rrRebuild()" ${RR.busy ? 'disabled' : ''}><i class="fa-solid fa-rotate"></i> Rebuild</button></div>
      <div class="rr-hr"></div><div class="rr-k">Looker Studio dashboard</div>
      ${looker && !RR.editLooker ? `<div class="rr-acts"><a class="rr-btn" href="${esc(looker)}" target="_blank" rel="noopener"><i class="fa-solid fa-chart-line"></i> Open live dashboard</a><button class="rr-btn ghost" onclick="rrCopy('${esc(looker)}')"><i class="fa-regular fa-copy"></i> Copy link</button><button class="rr-btn ghost" onclick="RR.editLooker=true;rrPaint()">Change</button></div>`
        : `<div class="rr-acts"><input class="rr-in" id="rr-looker" style="flex:1;min-width:200px" placeholder="Paste the Looker Studio link for this client" value="${esc(looker)}"><button class="rr-btn ghost" onclick="rrSaveLooker()">Save</button></div>`}
      ${sent ? `<div class="rr-hr"></div><div class="rr-acts"><span class="rr-chip ok"><i class="fa-solid fa-check"></i> Sent for ${esc(rrMonthName())}</span><button class="rr-btn ghost" onclick="rrUnsend()">Undo</button></div>` : sendBox || `<div class="rr-hr"></div><button class="rr-btn" onclick="rrSendOpen()"><i class="fa-regular fa-paper-plane"></i> Mark as sent to ${esc(partner)}</button>`}</div>`;
  // contract card
  let cBody;
  if (ct.ever) cBody = `<div class="rr-big">Evergreen</div><p class="rr-p">Month ${ct.m}. Runs until someone ends it.</p>`;
  else cBody = `<div class="rr-big">Month ${ct.m}${ct.len ? ' of ' + ct.len : ''}</div><p class="rr-p">${ct.endMs ? `${ct.days >= 0 ? 'Ends' : 'Ended'} ${esc(rrLong(ct.endMs))} (${ct.days >= 0 ? ct.days + ' days' : -ct.days + ' days ago'}).` : 'No end date set.'}</p>`;
  const decLine = decided ? `<div class="rr-warnbox" style="background:var(--s-sunk)"><b>${dec.decision === 'end' ? 'Set to end' : dec.decision === 'renewed' ? `Renewed for ${esc(dec.months)} months` : dec.decision === 'evergreen' ? 'Made evergreen' : esc(dec.decision)}</b>${dec.reason ? ` (${esc(dec.reason)})` : ''} by ${esc(dec.by_name || 'someone')} on ${esc(rrShort(Date.parse(dec.at)))}.${dec.decision === 'end' ? ` <button class="rr-btn ghost" style="margin-left:6px" onclick="rrUndoEnd()">Undo</button>` : ''}</div>` : '';
  const renewPick = RR.renew ? (() => { const n = RR.renew, newEnd = ct.endMs ? rrAddMonths(ct.endMs, n) : null;
    return `<div class="rr-warnbox" style="background:var(--s-tint-blue)">Renewing adds <b>${n} months</b>${newEnd ? `: the contract runs to <b>${esc(rrLong(newEnd))}</b>` : ''}. The calendar gets ${n} more months of tactics, and the account manager gets an email. You can undo it right after.<div class="rr-acts" style="margin-top:8px"><button class="rr-btn" onclick="rrRenew(${n})" ${RR.busy ? 'disabled' : ''}>Renew for ${n} months</button><button class="rr-btn ghost" onclick="RR.renew=null;rrPaint()">Cancel</button></div></div>`; })() : '';
  const endPick = RR.ending ? `<div class="rr-warnbox"><b>What stops:</b> after ${ct.endMs ? esc(rrLong(ct.endMs)) : 'the end date'} no new topics are planned and reports stop. Nothing already live comes down. Why is it ending?<div class="rr-acts" style="margin-top:8px">${RR_END_REASONS.map(r => `<button class="rr-btn ghost" onclick="rrLetEnd('${r}')">${r}</button>`).join('')}<button class="rr-btn ghost" onclick="RR.ending=false;rrPaint()">Cancel</button></div></div>` : '';
  const contractCard = `<div class="rr-card" id="rr-contract"><div class="rr-k">Contract</div>${cBody}
      ${ct.ending && !decided && !ct.ever ? `<div class="rr-warnbox"><i class="fa-solid fa-triangle-exclamation"></i> ${ct.days >= 0 ? `Ends in ${ct.days} days.` : 'The contract has ended.'} Decide: renew, make it evergreen, or let it end.</div>` : ''}
      ${decLine}
      ${!ct.ever ? `<div class="rr-k" style="margin-top:4px">Renew</div><div class="rr-renew">${[3, 6, 12].map(n => `<button class="${RR.renew === n ? 'on' : ''}" onclick="RR.renew=${n};RR.ending=false;rrPaint()"><b>+${n}</b><small>months</small></button>`).join('')}</div>${renewPick}` : ''}
      <div class="rr-acts" style="margin-top:6px">${!ct.ever ? `<button class="rr-btn ghost" onclick="rrEvergreen()" ${RR.busy ? 'disabled' : ''}>Make evergreen</button>` : `<button class="rr-btn ghost" onclick="openEditModal('${esc(c.id)}')">Set an end date</button>`}${!decided ? `<button class="rr-btn ghost" onclick="RR.ending=!RR.ending;RR.renew=null;rrPaint()">Let it end</button>` : ''}</div>
      ${endPick}
      <div class="rr-hr"></div><div class="rr-k">Pause</div>
      ${paused ? `<p class="rr-p">This client is <b>${esc(c.status)}</b>${c.suspend_reason ? ` (${esc(c.suspend_reason)})` : ''}. Daily audits and reports are stopped; the calendar keeps its place.</p><button class="rr-btn mint" onclick="resumeCampaign()"><i class="fa-solid fa-play"></i> Resume</button>`
        : `<p class="rr-p">Pausing stops daily audits and reports and takes the client off My Day. The calendar keeps its place. Posts already scheduled on their site still go live.</p><button class="rr-btn ghost" onclick="suspendCampaign()"><i class="fa-solid fa-pause"></i> Pause client</button>`}</div>`;
  // next month line
  let next = '';
  if (c.engagement_start_date && typeof calWindow === 'function' && (ct.ever || !ct.len || ct.m < ct.len)) next = `<div class="rr-next"><i class="fa-regular fa-calendar"></i><span><b>Month ${ct.m + 1}</b> starts ${esc(rrShort(calWindow(c.engagement_start_date, ct.m + 1).start))}. Its topics show up on Write content then, and on My Day.</span></div>`;
  else if (!ct.ever && ct.len && ct.m >= ct.len) next = `<div class="rr-next"><i class="fa-regular fa-calendar"></i><span>This is the <b>last month</b> of the contract. Nothing more is planned unless it's renewed.</span></div>`;
  el.innerHTML = `<div class="rr-top"><div class="sum">${esc(rrMonthName())} report for <b>${esc(c.name || c.url)}</b>${sent ? ` · <span class="rr-chip ok"><i class="fa-solid fa-check"></i> sent</span>` : ''}</div>${primary}</div>
    ${next}
    <div class="rr-grid"><section class="rr-sec"><h3>${esc(rrMonthName())} report: <strong>${good} of ${rows.length}</strong> ready</h3><div class="rr-card"><div class="rr-meter"><i style="width:${rows.length ? Math.round(100 * good / rows.length) : 0}%"></i></div>${rows.map(rowHtml).join('')}</div></section>
      <div><section class="rr-sec"><h3><strong>Send</strong> it</h3>${reportCard}</section><section class="rr-sec"><h3>The <strong>contract</strong></h3>${contractCard}</section></div></div>`;
}

// ── actions ────────────────────────────────────────────────────────────────
function rrAddMonths(ms, n) { const d = new Date(ms); const day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n); const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); d.setUTCDate(Math.min(day, last)); return d.getTime(); }
function rrCopy(t) { navigator.clipboard.writeText(t).then(() => showToast('Copied', false, true), e => showToast('Copy failed: ' + e.message, true)); }
async function rrRebuild() {
  if (RR.busy) return; RR.busy = true; rrPaint();
  try { await rebuildReport(); } finally { RR.busy = false; if (activeClient) RR.extra[activeClient.id] = null; rrRender(true); }
}
function rrSendOpen() { RR.sending = true; rrPaint(); setTimeout(() => { const n = document.getElementById('rr-note'); if (n) { n.scrollIntoView({ behavior: 'smooth', block: 'center' }); n.focus(); } }, 60); }
async function rrMarkSent() {
  const c = activeClient; if (!c) return;
  const note = String((document.getElementById('rr-note') || {}).value || '').trim();
  const all = Object.assign({}, rrSetup(c).report_sent || {});
  all[rrMonthKey()] = { at: new Date().toISOString(), by: me.id || null, by_name: me.name || '', note: note || null, blank: rrReadiness(c).filter(r => r.lv === 'bad').map(r => r.name) };
  if (!(await rrSaveSetup({ report_sent: all }))) return;
  RR.sending = false; rrPaint();
  showToast(`Marked sent for ${rrMonthName()}.`, false, true);
}
async function rrUnsend() {
  const c = activeClient; if (!c) return;
  const all = Object.assign({}, rrSetup(c).report_sent || {}); delete all[rrMonthKey()];
  if (await rrSaveSetup({ report_sent: all })) { rrPaint(); showToast('Back to not sent'); }
}
async function rrSaveLooker() {
  const v = String((document.getElementById('rr-looker') || {}).value || '').trim();
  if (v && !/^https:\/\/(lookerstudio|datastudio)\.google\.com\//.test(v)) { showToast('That doesn\'t look like a Looker Studio link (https://lookerstudio.google.com/…)', true); return; }
  if (await rrSaveSetup({ looker_url: v || null })) { RR.editLooker = false; rrPaint(); showToast(v ? 'Looker link saved' : 'Looker link removed', false, !!v); }
}
async function rrNotifyAm(text) {
  const c = activeClient; if (!c) return;
  const g = (typeof groupOf === 'function' && groupOf(c)) || {};
  try { const { data, error } = await sb.functions.invoke('notify-handoff', { body: { action: 'contract', client_id: c.id, text, am_email: g.amEmail || '' } });
    if (error || (data && data.error)) console.warn('contract email', (data && data.error) || error.message); } catch (e) { console.warn('contract email', e); }
}
async function rrUpdateClient(upd) {
  const c = activeClient; if (!c) return false;
  const { error } = await sb.from('clients').update(upd).eq('id', c.id);
  if (error) { showToast('Not saved: ' + error.message, true); return false; }
  Object.assign(c, upd);
  const gc = typeof groupClients !== 'undefined' && groupClients.find(x => x.id === c.id); if (gc) Object.assign(gc, upd);
  try { const { data } = await sb.from('clients').select('contract_end_date').eq('id', c.id).maybeSingle(); if (data && data.contract_end_date !== undefined) { c.contract_end_date = data.contract_end_date; if (gc) gc.contract_end_date = data.contract_end_date; } } catch (_) {}
  return true;
}
async function rrReplan() {
  const c = activeClient; if (!c || typeof replanCampaign !== 'function') return null;
  const res = await replanCampaign(c);
  try { await loadCampaign(); if (typeof renderRoadmap === 'function') renderRoadmap(); if (typeof calRenderClient === 'function') calRenderClient(true); } catch (_) {}
  return res;
}
async function rrRenew(n) {
  const c = activeClient; if (!c || RR.busy) return;
  RR.busy = true; rrPaint();
  try {
    const prev = { contract_length_months: c.contract_length_months || 6, contract_end_on: c.contract_end_on || null, contract_is_evergreen: !!c.contract_is_evergreen };
    const upd = { contract_length_months: (c.contract_length_months || 6) + n };
    if (c.contract_end_on) upd.contract_end_on = new Date(rrAddMonths(rrDay(c.contract_end_on), n)).toISOString().slice(0, 10);
    if (!(await rrUpdateClient(upd))) return;
    const prevSetup = rrSetup(c).contract || null;
    await rrSaveSetup({ contract: { decision: 'renewed', months: n, by: me.id || null, by_name: me.name || '', at: new Date().toISOString(), for_end: c.contract_end_date || c.contract_end_on || null } });
    const res = await rrReplan();
    const end = c.contract_end_date || c.contract_end_on;
    rrNotifyAm(`Renewed for ${n} more months by ${me.name}.${end ? ` The contract now runs to ${rrLong(rrDay(end))}.` : ''}`);
    RR.renew = null;
    const msg = `Renewed for ${n} months.${res ? ` ${res.added} tactic${res.added === 1 ? '' : 's'} added to the calendar.` : ''}`;
    const undo = async () => {
      if (!(await rrUpdateClient(prev))) return;
      await rrSaveSetup({ contract: prevSetup });
      await rrReplan();
      rrNotifyAm(`The ${n}-month renewal was undone by ${me.name}.`);
      showToast('Renewal undone', false, true); rrRender(true); if (typeof csRender === 'function') csRender();
    };
    if (typeof calToast === 'function') calToast(msg, 'The account manager has been emailed.', '', undo); else showToast(msg, false, true);
  } finally { RR.busy = false; rrRender(true); if (typeof csRender === 'function') csRender(); }
}
async function rrEvergreen() {
  const c = activeClient; if (!c || RR.busy) return;
  if (!confirm('Make this contract evergreen? It runs month to month until someone ends it.')) return;
  RR.busy = true; rrPaint();
  try {
    const prev = { contract_is_evergreen: !!c.contract_is_evergreen, contract_end_on: c.contract_end_on || null };
    if (!(await rrUpdateClient({ contract_is_evergreen: true, contract_end_on: null }))) return;
    await rrSaveSetup({ contract: { decision: 'evergreen', by: me.id || null, by_name: me.name || '', at: new Date().toISOString() } });
    await rrReplan();
    rrNotifyAm(`Made evergreen by ${me.name}. It runs month to month now.`);
    const undo = async () => { if (await rrUpdateClient(prev)) { await rrSaveSetup({ contract: null }); await rrReplan(); rrNotifyAm(`Evergreen was undone by ${me.name}.`); showToast('Undone', false, true); rrRender(true); if (typeof csRender === 'function') csRender(); } };
    if (typeof calToast === 'function') calToast('Contract is evergreen now.', 'The account manager has been emailed.', '', undo); else showToast('Contract is evergreen now.', false, true);
  } finally { RR.busy = false; rrRender(true); if (typeof csRender === 'function') csRender(); }
}
async function rrLetEnd(reason) {
  const c = activeClient; if (!c) return;
  RR.ending = false;
  const end = c.contract_end_date || c.contract_end_on || null;
  if (!(await rrSaveSetup({ contract: { decision: 'end', reason, by: me.id || null, by_name: me.name || '', at: new Date().toISOString(), for_end: end } }))) return;
  rrNotifyAm(`Set to end${end ? ' on ' + rrLong(rrDay(end)) : ''} by ${me.name}. Reason: ${reason}.`);
  rrPaint(); showToast('Recorded. The account manager has been emailed.', false, true);
}
async function rrUndoEnd() {
  const c = activeClient; if (!c) return;
  const was = rrSetup(c).contract;
  if (!(await rrSaveSetup({ contract: null }))) return;
  if (was && was.decision === 'end') rrNotifyAm(`The decision to let it end was undone by ${me.name}.`);
  rrPaint(); showToast('Decision cleared');
}

// ── hooks ──────────────────────────────────────────────────────────────────
if (typeof renderReportBar === 'function') { const _rrBar = renderReportBar; renderReportBar = function () { _rrBar.apply(this, arguments); try { rrRender(); } catch (e) { console.warn('report and renew', e); } }; }
if (typeof renderQueue === 'function') { const _rrQueue = renderQueue; renderQueue = function () { _rrQueue.apply(this, arguments); try { if (document.getElementById('rr')) rrPaint(); } catch (_) {} }; }
if (typeof renderFixes === 'function') { const _rrFixes = renderFixes; renderFixes = function () { _rrFixes.apply(this, arguments); try { if (document.getElementById('rr')) rrPaint(); } catch (_) {} }; }
