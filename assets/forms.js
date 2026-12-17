// ════════════════════════════════════════════════════════════
//  FORMS + PARTNER CLIENT CARDS (console V5.73.0)
//  • Add client / Edit campaign opens as a side panel in the new design,
//    in four short sections: The client, Plan, Contract and People. The
//    plan is picked from three cards; the exact start and end dates sit
//    behind "Set exact dates" (most contracts don't need them). Every field
//    keeps its id, so saving works exactly as before.
//  • A partner's client list uses the same cards as Clients and My Day: the
//    client's name, plan, month and website status, the next step with one
//    button, the strategist and connections, and Edit / Notes.
// ════════════════════════════════════════════════════════════
const MF_PLANS = [
  { k: 'starter', name: 'SEO Starter', price: '$199/mo', line: '1 Business Profile post a month, listings, reviews and a monthly report' },
  { k: 'builder', name: 'SEO Pro', price: '$599/mo', line: '2 posts and 2 blogs a month, keyword strategy, site fixes and internal links' },
  { k: 'pro', name: 'AEO Pro', price: '$799/mo', line: '3 posts and 4 blogs a month, a pillar page, landing pages, schema and AI search work' },
];

function mfStyles() {
  if (document.getElementById('mf-css')) return;
  const s = document.createElement('style'); s.id = 'mf-css';
  s.textContent = `
  body:not(.sh-off) #modal{justify-content:flex-end;align-items:stretch;background:rgba(15,27,40,.38);z-index:80}
  body:not(.sh-off) #modal .modal{max-width:none;width:min(640px,100vw);height:100vh;max-height:100vh;border-radius:28px 0 0 28px;padding:0;display:flex;flex-direction:column;overflow:hidden;transform:translateX(40px);font-family:'Manrope',system-ui,sans-serif}
  body:not(.sh-off) #modal.open .modal{transform:none}
  #modal .mf-head{padding:28px 32px 18px;border-bottom:1px solid var(--s-border)}
  #modal .mf-head .modal-h{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin:0}
  #modal .mf-head h2{font-size:30px;font-weight:500;letter-spacing:-.02em;color:var(--s-head);margin:0;line-height:1.1}
  #modal .mf-head .modal-grp{font-size:14px;color:var(--s-mut);margin-top:8px;line-height:1.5;background:none;border:0;padding:0}
  #modal .mf-head .modal-grp b{color:var(--s-ink)}
  #modal .mf-head .xbtn{width:40px;height:40px;border-radius:999px;border:0;background:var(--s-sunk);color:var(--s-ink);font-size:16px;cursor:pointer;flex:none}
  #modal .mf-body{flex:1;overflow:auto;padding:8px 32px 24px}
  #modal .mf-sec{padding:22px 0;border-bottom:1px solid var(--s-border)} #modal .mf-sec:last-child{border-bottom:0}
  #modal .mf-sec h3{margin:0 0 4px;font-size:12px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#629AD0;display:flex;gap:8px;align-items:center}
  #modal .mf-sec>p{margin:0 0 14px;font-size:13.5px;color:var(--s-mut)}
  #modal .mfield{display:flex;flex-direction:column;gap:6px;margin:0 0 14px} #modal .mrow{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin:0}
  #modal .mfield>label{font-size:13px;font-weight:700;color:var(--s-ink);text-transform:none;letter-spacing:0}
  #modal .mfield input[type=text],#modal .mfield input[type=date],#modal .mfield select{width:100%;border:1.5px solid var(--s-border);border-radius:14px;padding:12px 14px;font:inherit;font-size:15px;background:var(--s-card);color:var(--s-ink);box-sizing:border-box;transition:border-color .15s,box-shadow .15s}
  #modal .mfield input:focus,#modal .mfield select:focus{outline:none;border-color:#629AD0;box-shadow:0 0 0 4px rgba(98,154,208,.18)}
  #modal .mf-plans{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:0 0 12px}
  #modal .mf-plan{border:1.5px solid var(--s-border);border-radius:18px;padding:14px 14px 12px;background:var(--s-card);cursor:pointer;text-align:left;font:inherit;color:inherit;transition:border-color .15s,background .15s}
  #modal .mf-plan:hover{border-color:#629AD0} #modal .mf-plan.on{border-color:#629AD0;background:var(--s-tint-blue);box-shadow:0 0 0 3px rgba(98,154,208,.18)}
  #modal .mf-plan b{display:block;font-size:15px;color:var(--s-head)} #modal .mf-plan .p{font-size:13px;font-weight:700;color:#629AD0;margin:2px 0 6px} #modal .mf-plan span{display:block;font-size:12px;color:var(--s-mut);line-height:1.4}
  #modal .mf-hide{display:none!important}
  #modal .mf-check{display:flex!important;align-items:center;gap:10px;font-size:14px!important;font-weight:600!important;color:var(--s-ink);cursor:pointer;border:1.5px solid var(--s-border);border-radius:14px;padding:12px 14px;margin:0 0 12px;text-transform:none!important;letter-spacing:0!important}
  #modal .mf-check input{width:18px;height:18px;accent-color:#629AD0}
  #modal .mf-check[style*="display: none"]{display:none!important}
  #modal .mf-more>summary{cursor:pointer;font-size:13.5px;font-weight:700;color:#629AD0;list-style:none;padding:4px 0 12px} #modal .mf-more>summary::-webkit-details-marker{display:none}
  #modal .mf-more>summary::before{content:"\\f067";font-family:"Font Awesome 6 Free";font-weight:900;font-size:11px;margin-right:8px} #modal .mf-more[open]>summary::before{content:"\\f068"}
  #modal .gen-note{font-size:13px;color:var(--s-mut);background:var(--s-sunk);border-radius:14px;padding:12px 14px;margin:14px 0 0;border:0}
  #modal .gen-note:empty{display:none}
  #modal .mfoot{display:flex;gap:10px;justify-content:flex-end;padding:16px 32px;border-top:1px solid var(--s-border);background:var(--s-card);margin:0}
  #modal .mbtn{border:0;border-radius:999px;padding:12px 22px;font:inherit;font-weight:700;font-size:14.5px;background:var(--s-sunk);color:var(--s-ink);cursor:pointer}
  #modal .mbtn.primary{background:#629AD0;color:#fff} #modal .mbtn.primary:hover{background:#4F88BF}
  @media (max-width:640px){body:not(.sh-off) #modal .modal{height:100dvh;max-height:100dvh}#modal .mfoot{padding-bottom:calc(16px + env(safe-area-inset-bottom))}#modal .mfoot .mbtn{flex:1}#modal .mf-plans{grid-template-columns:1fr}#modal .mrow{grid-template-columns:1fr}body:not(.sh-off) #modal .modal{border-radius:0}#modal .mf-head,#modal .mf-body,#modal .mfoot{padding-left:18px;padding-right:18px}}
  /* partner client cards */
  body:not(.sh-off) #client-rows.dh-accts{display:grid}
  .mf-cc .foot{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:14px;padding-top:12px;border-top:1px solid var(--s-border);font-size:12.5px;color:var(--s-mut)}
  .mf-cc .av{width:24px;height:24px;border-radius:99px;background:var(--s-tint-blue);color:var(--s-blue-text);display:inline-flex;align-items:center;justify-content:center;font-size:10.5px;font-weight:800}
  .mf-cc .cn{display:inline-flex;gap:4px} .mf-cc .cn i{height:22px;padding:0 7px;border-radius:7px;display:inline-flex;align-items:center;justify-content:center;font-size:10.5px;font-weight:800;font-style:normal;background:var(--s-sunk);color:var(--s-faint)} .mf-cc .cn i.on{background:var(--s-tint-green);color:var(--s-green-text)}
  .mf-cc .acts{margin-left:auto;display:flex;gap:6px} .mf-cc .acts button i{margin-right:4px} .mf-cc .acts button{border:0;border-radius:999px;padding:5px 11px;font:inherit;font-size:12px;font-weight:700;background:var(--s-sunk);color:var(--s-ink);cursor:pointer} .mf-cc .acts button:hover{background:var(--s-tint-blue);color:var(--s-blue-text)} .mf-cc .acts button.has{color:var(--s-blue-text)}
  `;
  document.head.appendChild(s);
}

// ── the form: rebuilt once into sections, then refreshed on every open ──────
function mfMount() {
  const modal = document.querySelector('#modal .modal'); if (!modal || document.getElementById('mf-body')) return;
  const f = id => { const el = document.getElementById(id); return el ? el.closest('.mfield') : null; };
  const row = id => { const el = document.getElementById(id); return el ? el.closest('.mrow') : null; };
  const head = document.createElement('div'); head.className = 'mf-head';
  head.appendChild(modal.querySelector('.modal-h')); head.appendChild(document.getElementById('modal-grp'));
  const body = document.createElement('div'); body.className = 'mf-body'; body.id = 'mf-body';
  const sec = (icon, title, lead) => { const d = document.createElement('section'); d.className = 'mf-sec'; d.innerHTML = `<h3><i class="fa-solid ${icon}"></i> ${title}</h3>${lead ? `<p>${lead}</p>` : ''}`; body.appendChild(d); return d; };
  // 1. the client
  const s1 = sec('fa-building', 'The client', '');
  const r1 = document.createElement('div'); r1.className = 'mrow';
  [f('m-name'), f('m-url')].forEach(x => x && r1.appendChild(x)); s1.appendChild(r1);
  const mk = f('m-market'); if (mk) s1.appendChild(mk);
  // 2. plan
  const s2 = sec('fa-layer-group', 'Plan', 'What they bought. Changing it later only re-plans work that isn\'t written yet.');
  const planF = f('m-tier'), tier = document.getElementById('m-tier');
  const cards = document.createElement('div'); cards.className = 'mf-plans'; cards.id = 'mf-plans';
  cards.innerHTML = MF_PLANS.map(p => `<button type="button" class="mf-plan" data-k="${p.k}" onclick="mfPickPlan('${p.k}')"><b>${p.name}</b><div class="p">${p.price}</div><span>${p.line}</span></button>`).join('');
  s2.appendChild(cards);
  // grab the add-ons before the plan field (their old home) leaves the page, or the id lookups miss them
  const addon = document.getElementById('m-addon-wrap'), addon2 = document.getElementById('m-addon2-wrap');
  if (planF) { planF.classList.add('mf-hide'); s2.appendChild(planF); }
  if (addon) { addon.classList.add('mf-check'); s2.appendChild(addon); }
  if (addon2) { addon2.classList.add('mf-check'); s2.appendChild(addon2); }
  if (tier) tier.addEventListener('change', mfPaint);
  // 3. contract
  const s3 = sec('fa-file-signature', 'Contract', 'Length and where they are in it. The dates follow from these.');
  const r3 = row('m-contract'); if (r3) s3.appendChild(r3);
  const started = document.getElementById('m-started-wrap'); if (started) { const lab = started.querySelector('label'); if (lab) lab.classList.add('mf-check'); s3.appendChild(started); }
  const more = document.createElement('details'); more.className = 'mf-more'; more.id = 'mf-dates';
  more.innerHTML = '<summary>Set exact start or end dates</summary>';
  const rd = row('m-startdate');
  const hint = rd && rd.nextElementSibling && rd.nextElementSibling.classList.contains('mrow') && !rd.nextElementSibling.querySelector('select,input') ? rd.nextElementSibling : null;
  if (rd) more.appendChild(rd); if (hint) more.appendChild(hint);
  s3.appendChild(more);
  // 4. people
  const s4 = sec('fa-user-group', 'People', 'Who runs the work and who posts to their Business Profile.');
  const r4 = row('m-strat'); if (r4) s4.appendChild(r4);
  ['m-draft-note', 'gen-note'].forEach(id => { const el = document.getElementById(id); if (el) body.appendChild(el); });
  const foot = modal.querySelector('.mfoot');
  // anything left over keeps working at the end of the form
  [...modal.children].filter(n => n !== foot && n !== head && n !== body).forEach(n => body.appendChild(n));
  modal.insertBefore(head, modal.firstChild); head.after(body);
  if (foot) modal.appendChild(foot);
}
function mfPickPlan(k) {
  const t = document.getElementById('m-tier'); if (!t) return;
  t.value = k; t.dispatchEvent(new Event('change'));   // keeps the add-on rule (hidden on AEO Pro)
  mfPaint();
}
function mfPaint() {
  const t = document.getElementById('m-tier');
  document.querySelectorAll('#mf-plans .mf-plan').forEach(b => b.classList.toggle('on', !!t && b.dataset.k === t.value));
  const sd = document.getElementById('m-startdate'), ed = document.getElementById('m-enddate'), d = document.getElementById('mf-dates');
  if (d) d.open = !!((sd && sd.value) || (ed && ed.value));
  const title = document.getElementById('modal-title'); if (title) title.textContent = title.textContent.replace(/\.$/, '');
  // the intro line joins two sentences with a dash; split it into two
  const grp = document.getElementById('modal-grp'); if (grp && / — /.test(grp.innerHTML)) grp.innerHTML = grp.innerHTML.replace(/ — (\w)/, (_, c) => '. ' + c.toUpperCase());
}

// ── partner client cards ───────────────────────────────────────────────────
function mfClientCards(rows) {
  const el = document.getElementById('client-rows'); if (!el) return false;
  if (!rows.length) return false;
  if (typeof dashStyles === 'function') dashStyles();
  const byId = {}; ((typeof DASH !== 'undefined' && DASH.rows) || []).forEach(r => { byId[r.id] = r; });
  if (typeof DASH !== 'undefined' && !DASH.rows && typeof dashLoad === 'function' && !mfClientCards.loading) {
    mfClientCards.loading = true; dashLoad().then(() => { mfClientCards.loading = false; try { renderRows(rows); } catch (_) {} }).catch(() => { mfClientCards.loading = false; });
  }
  el.classList.add('dh-accts');
  el.innerHTML = rows.map((c, i) => {
    const r = byId[c.id], n = r && typeof dashNext === 'function' ? dashNext(r) : null;
    const su = typeof userById === 'function' ? userById(c.strategist_id) : null;
    const st = c.status || 'active';
    const stChip = st === 'active' ? '' : `<span class="dh-st ${st === 'churned' ? 'mut' : 'warn'}">${esc(st === 'suspended' ? 'Paused' : cap(st))}</span>`;
    const month = typeof campaignMonthLabel === 'function' ? campaignMonthLabel(c) : '';
    const endSoon = typeof nearContractEnd === 'function' && nearContractEnd(c);
    const site = c.wp ? '<span class="dh-st ok"><i class="fa-solid fa-circle" style="font-size:7px"></i> Website connected</span>' : '<span class="dh-st mut">Website not connected</span>';
    const conn = (typeof PLATFORMS !== 'undefined' ? PLATFORMS : []).map(p => `<i class="${c[p.key] ? 'on' : ''}" title="${esc(p.name)}: ${c[p.key] ? 'connected' : 'not connected'}">${esc(p.short)}</i>`).join('');
    const nextTxt = n ? n.text : (st === 'active' ? (c.pkg_status === 'none' || !c.last_audit ? 'Build the plan' : 'Open the client') : st === 'suspended' ? 'Paused. Resume it from Report and renew.' : 'Open the client');
    const go = n ? n.go : 'setup';
    const noteHas = String(c.notes || '').trim();
    return `<div class="dh-acct md-card mf-cc" style="animation-delay:${Math.min(i, 12) * 30}ms" onclick="dashGo('${esc(c.id)}','${go}')">
      <div style="display:flex;gap:8px;justify-content:space-between;align-items:flex-start"><div style="min-width:0"><h4>${esc(c.name || c.url)}</h4><div class="g">${esc(c.url || '')}${c.market ? ' · ' + esc(c.market) : ''}</div></div>${stChip}</div>
      <div class="row2"><span class="dh-st mut">${esc(typeof planLabel === 'function' ? planLabel(c.tier) : c.tier || '')}</span>${month ? `<span class="dh-st ${endSoon ? 'warn' : 'mut'}">${esc(month)}</span>` : ''}${site}</div>
      <div class="md-next"><span class="lbl">Next</span><span class="tx">${esc(nextTxt)}</span><button class="dh-btn" onclick="event.stopPropagation();dashGo('${esc(c.id)}','${go}')">${esc(n ? n.btn : 'Open')} <i class="fa-solid fa-arrow-right"></i></button></div>
      <div class="foot">${su ? `<span class="av">${esc(su.initials || '')}</span>${esc(su.name)}` : '<span style="color:#C0392B;font-weight:700">No strategist yet</span>'}<span class="cn">${conn}</span>
        <span class="acts">${OFFLINE ? '' : `<button class="${noteHas ? 'has' : ''}" title="${esc(noteHas ? noteHas.slice(0, 240) : 'Add notes about this client')}" onclick="event.stopPropagation();openNotesModal('${esc(c.id)}')"><i class="fa-regular fa-note-sticky"></i> Notes</button><button onclick="event.stopPropagation();openEditModal('${esc(c.id)}')"><i class="fa-solid fa-pen"></i> Edit</button>`}</span></div></div>`;
  }).join('');
  return true;
}

// ── hooks ──────────────────────────────────────────────────────────────────
(function mfInit() {
  if (window.SEOP_CLASSIC) return;
  mfStyles();
  const wrapOpen = name => {
    if (typeof window[name] !== 'function') return;
    const orig = window[name];
    window[name] = function () { try { mfMount(); } catch (e) { console.warn('form mount', e); } const r = orig.apply(this, arguments); try { mfPaint(); } catch (_) {} return r; };
  };
  wrapOpen('openAddModal'); wrapOpen('openEditModal');
  if (typeof renderRows === 'function') {
    const _mfRows = renderRows;
    renderRows = function (rows) { try { if (mfClientCards(rows || [])) return; } catch (e) { console.warn('client cards', e); } const el = document.getElementById('client-rows'); if (el) el.classList.remove('dh-accts'); return _mfRows.apply(this, arguments); };
  }
})();
