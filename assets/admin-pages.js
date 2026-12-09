// ════════════════════════════════════════════════════════════
//  ADMIN PAGES (console V5.70.0)
//  Partner groups, a partner's client list, and Team & access in the new
//  design:
//    • Partner groups: a plain header ("43 partner groups", the client and
//      package totals as quiet chips) instead of four sparkline tiles, and
//      roomier partner cards (logo, account manager, strategist, counts).
//    • A partner: a calm header, filter chips and pill inputs, more room
//      between client cards.
//    • Team & access: the eight stacked panels become four tabs (People,
//      Connections, Emails, Keys). "Add a person" opens the form only when
//      it's needed. Every existing panel is moved, not rebuilt, so all of its
//      buttons keep working.
// ════════════════════════════════════════════════════════════
const AP = { tab: null };
const AP_TABS = [
  { k: 'people', label: 'People', icon: 'fa-users', ids: ['team-list', 'social-settings'], lead: 'Who can sign in, their role and team, which design and dashboard they see, and who posts to each partner\'s Business Profiles.' },
  { k: 'connections', label: 'Connections', icon: 'fa-plug', ids: ['gsc-oauth-settings', 'gbp-settings', 'trello-settings', 'ai-tracking-settings'], lead: 'The Google accounts, Trello board and AI tracking the platform works through. Each is connected once.' },
  { k: 'emails', label: 'Emails', icon: 'fa-envelope', ids: ['email-stats'], lead: 'The strategists\' weekly list and task reminders, with opens and clicks.' },
  { k: 'keys', label: 'Keys', icon: 'fa-key', ids: ['keys-list', 'api-access'], lead: 'Every outside service the platform calls, and the keys outside agents use to get in. Values are never shown; paste a new one when a key is rotated.' },
];

function apStyles() {
  if (document.getElementById('ap-css')) return;
  const s = document.createElement('style'); s.id = 'ap-css';
  s.textContent = `
  /* ── partner groups ── */
  body:not(.sh-off) #v-groups>.wrap,body:not(.sh-off) #v-group>.wrap,body:not(.sh-off) #v-team,body:not(.sh-off) #v-rep{padding-top:34px;padding-bottom:40px;font-family:'Manrope',system-ui,sans-serif}
  body:not(.sh-off) #v-groups #strip{display:none}
  body:not(.sh-off) #v-groups .widget{background:none;border:0;box-shadow:none;padding:0;margin:0}
  body:not(.sh-off) #v-groups .widget-h{align-items:center;margin:0 0 26px}
  body:not(.sh-off) #v-groups .widget-h>div:first-child{display:none}
  body:not(.sh-off) #v-groups .gsearch{width:100%;gap:12px}
  body:not(.sh-off) #v-groups .gsearch input,body:not(.sh-off) #v-group .fbar input.search{flex:1 1 300px;width:auto;border-radius:999px;padding:11px 18px;background:var(--s-card);border:1px solid var(--s-border);font-size:14px}
  body:not(.sh-off) #v-groups .gsearch select,body:not(.sh-off) #v-group .fsel{border-radius:999px;padding:10px 16px;border:1px solid var(--s-border);background:var(--s-card);font-size:13.5px}
  body:not(.sh-off) #v-groups .gsearch .add-btn{display:none}
  body:not(.sh-off) .groups{grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:22px;margin-bottom:20px}
  body:not(.sh-off) .gcard{border-radius:24px;border:1px solid var(--s-border);box-shadow:0 1px 0 rgba(44,72,99,.04),0 10px 30px -18px rgba(44,72,99,.18);transition:transform .2s,box-shadow .2s}
  body:not(.sh-off) .gcard:hover{transform:translateY(-3px);box-shadow:0 20px 40px -22px rgba(44,72,99,.4)}
  body:not(.sh-off) .gcard .gtop{height:3px;opacity:.85}
  body:not(.sh-off) .gcard .gbody{padding:24px 26px 22px}
  body:not(.sh-off) .gcard .ghead{gap:14px;margin-bottom:20px} body:not(.sh-off) .glogo{width:48px;height:48px;border-radius:14px}
  body:not(.sh-off) .gname{font-size:17px;letter-spacing:-.01em;color:var(--s-head)} body:not(.sh-off) .gpeople{font-size:13px;margin-top:4px}
  body:not(.sh-off) .gstats{gap:28px;padding-top:16px;border-top:1px solid var(--s-border)}
  body:not(.sh-off) .gstat .gv{font-size:22px} body:not(.sh-off) .gstat .gl{font-size:11px;letter-spacing:.08em;margin-top:3px}
  body:not(.sh-off) .gcard .gbody{padding-bottom:52px} body:not(.sh-off) .ginactive{position:absolute;top:auto;bottom:20px;left:26px;right:auto;font-size:10px;padding:4px 10px;letter-spacing:.06em}
  body:not(.sh-off) .gcard .gstats{align-items:flex-end}
  .ap-head{margin:0 0 30px} body:not(.sh-off) #ap-groups-head{margin:0 0 22px}
  body:not(.sh-off) .gcard .ginactive{background:var(--s-sunk);color:var(--s-mut);border-radius:999px}
  body:not(.sh-off) .gpeople .ap-none,body:not(.sh-off) #gh-meta .ap-none{color:var(--s-mut);font-style:normal} .ap-chips{display:flex;gap:10px;flex-wrap:wrap;margin-top:4px}
  .ap-chip{display:inline-flex;gap:8px;align-items:center;border-radius:999px;padding:7px 14px;background:var(--s-card);border:1px solid var(--s-border);font-size:13.5px;color:var(--s-ink)} .ap-chip b{font-weight:800;color:var(--s-head)}
  .ap-chip i{color:#629AD0} .ap-chip.warn i{color:#B7791F}
  /* ── one partner ── */
  body:not(.sh-off) #v-group .ghero{background:none!important;border:0!important;box-shadow:none!important;padding:0!important;margin:10px 0 26px!important;gap:20px;align-items:center}
  body:not(.sh-off) #v-group #crumb,body:not(.sh-off) .crumb{font-size:13px;font-weight:700;letter-spacing:.04em}
  body:not(.sh-off) #v-group .ghero .glogo{width:72px;height:72px;border-radius:20px;font-size:24px}
  body:not(.sh-off) #v-group .ghero h1{font-size:40px;font-weight:500;letter-spacing:-.02em;color:var(--s-head);line-height:1.08}
  body:not(.sh-off) #v-group .ghero .ghmeta{font-size:15px;margin-top:8px}
  body:not(.sh-off) #v-group .ghrouting{font-size:13px;color:var(--s-mut);background:var(--s-card);border:1px solid var(--s-border);border-radius:18px;padding:12px 16px;line-height:1.6}
  body:not(.sh-off) #v-group .ttabs{margin:0 0 18px;gap:10px}
  body:not(.sh-off) #v-group .ttab{padding:9px 16px;font-size:13.5px;border-width:1.5px} body:not(.sh-off) #v-group .ttab.active{background:#2C4863;border-color:#2C4863}
  body:not(.sh-off) #v-group .fbar{gap:12px;margin:0 0 26px}
  body:not(.sh-off) #v-group .fbar .add-btn{border-radius:999px}
  body:not(.sh-off) .ccards{gap:20px} body:not(.sh-off) .ccard{border-radius:22px;padding:22px 22px 18px;box-shadow:0 1px 0 rgba(44,72,99,.04),0 10px 30px -18px rgba(44,72,99,.18)}
  body:not(.sh-off) .ccard .dn{font-size:16.5px} body:not(.sh-off) .ccard-mid{margin:16px 0} body:not(.sh-off) .ccard-foot{padding-top:14px}
  .ap-eyebrow-row{display:flex;gap:10px;align-items:center;margin:0 0 14px}
  /* ── team & access ── */
  body:not(.sh-off) #v-team .widget{border-radius:24px;padding:28px 30px;margin:0 0 28px;box-shadow:0 1px 0 rgba(44,72,99,.04),0 10px 30px -18px rgba(44,72,99,.18)}
  body:not(.sh-off) #v-team .widget-h{margin-bottom:20px} body:not(.sh-off) #v-team .widget-h h2{font-size:22px;font-weight:500;letter-spacing:-.01em}
  body:not(.sh-off) #v-team .widget-h .wmeta{font-size:13.5px;color:var(--s-mut);margin-top:6px;max-width:760px;line-height:1.5}
  body:not(.sh-off) #v-team .widget-h .add-btn{border-radius:999px}
  body:not(.sh-off) #v-team .team-tbl{font-size:14px} body:not(.sh-off) #v-team .team-tbl th{padding:12px 14px;font-size:11px} body:not(.sh-off) #v-team .team-tbl td{padding:14px}
  body:not(.sh-off) #v-team select,body:not(.sh-off) #v-team input[type=text],body:not(.sh-off) #v-team input[type=email],body:not(.sh-off) #v-team input[type=number],body:not(.sh-off) #v-team input[type=password]{border:1.5px solid var(--s-border);border-radius:12px;background-color:var(--s-card);color:var(--s-ink);font-family:inherit;font-size:14px;padding:9px 12px;box-sizing:border-box}
  body:not(.sh-off) #v-team select:focus,body:not(.sh-off) #v-team input:focus{outline:none;border-color:#629AD0;box-shadow:0 0 0 3px rgba(98,154,208,.18)}
  body:not(.sh-off) #v-team .team-tbl select{border-radius:999px;padding:7px 12px}
  body:not(.sh-off) #v-team .team-people{table-layout:auto} body:not(.sh-off) #v-team .team-people th{white-space:nowrap}
  body:not(.sh-off) #v-team .team-people td{padding:12px 8px;vertical-align:middle} body:not(.sh-off) #v-team #team-list{overflow-x:auto}
  body:not(.sh-off) #v-team .team-people tbody tr:hover td{background:var(--s-sunk)}
  body:not(.sh-off) #v-team .team-people select{max-width:150px;font-size:13px}
  .tp-who{display:flex;align-items:center;gap:12px;min-width:0}
  .tp-av{flex:0 0 36px;width:36px;height:36px;border-radius:50%;display:grid;place-items:center;font-size:12.5px;font-weight:800;color:#fff;background:linear-gradient(180deg,#5E82C9,#4067B5)}
  .tp-av.api{background:var(--s-sunk2);color:var(--s-mut)}
  .tp-id{min-width:0;display:flex;flex-wrap:wrap;align-items:center;gap:2px 6px}
  .tp-id b{color:var(--s-head);font-size:14px}
  .tp-mail{flex-basis:100%;font-size:12.5px;color:var(--s-mut);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:190px}
  .tp-tag{font-size:10.5px;font-weight:700;padding:1px 7px;border-radius:999px;background:var(--s-tint-blue);color:var(--s-blue-text)}
  .tp-tag.api{background:var(--s-sunk2);color:var(--s-mut)}
  .tp-at{display:flex;align-items:center;border:1px solid var(--s-border);border-radius:999px;padding:0 4px 0 11px;background:var(--s-card);width:122px}
  .tp-at span{color:var(--s-mut);font-size:13px} .tp-at .team-at{border:0;background:none;width:100%;padding:7px 6px 7px 2px;font-size:13px;outline:none}
  .tp-at:focus-within{border-color:var(--s-blue-text);box-shadow:0 0 0 3px var(--s-tint-blue)}
  .tp-when{white-space:nowrap;color:var(--s-mut);font-size:13px}
  .tp-acts{white-space:nowrap;text-align:right}
  .tp-ic{width:34px;height:34px;border-radius:50%;border:1px solid var(--s-border);background:var(--s-card);color:var(--s-mut);cursor:pointer;margin-left:6px}
  .tp-ic:hover{color:var(--s-blue-text);border-color:var(--s-blue-text)} .tp-ic.danger:hover{color:#D9534F;border-color:#D9534F}
  @media(max-width:1430px){.tp-mail{max-width:140px} body:not(.sh-off) #v-team .team-people select{max-width:112px} .tp-at{width:96px} body:not(.sh-off) #v-team .team-people td{padding:12px 5px} body:not(.sh-off) #v-team .team-people select{font-size:12.5px;padding:7px 8px}}
  .ap-tabs{display:flex;gap:6px;flex-wrap:wrap;background:var(--s-card);border:1px solid var(--s-border);border-radius:999px;padding:5px;width:max-content;max-width:100%;margin:0 0 14px}
  .ap-tabs button{border:0;background:none;border-radius:999px;padding:10px 18px;font:inherit;font-size:14px;font-weight:700;color:var(--s-mut);cursor:pointer;display:inline-flex;gap:8px;align-items:center}
  .ap-tabs button.on{background:#2C4863;color:#fff} body[data-theme=dark]:not(.sh-off) .ap-tabs button.on,body[data-theme=dark]:not(.sh-off) #v-group .ttab.active,body[data-theme=dark]:not(.sh-off) #v-rep .rep-f.on{background:#629AD0;border-color:#629AD0;color:#fff} .ap-tabs button:hover:not(.on){background:var(--s-sunk);color:var(--s-ink)}
  .ap-lead{font-size:15px;color:var(--s-mut);margin:0 0 26px;max-width:760px}
  .ap-panel{display:none} .ap-panel.on{display:block;animation:dhUp .3s both}
  #ap-add-wrap{display:none} #ap-add-wrap.on{display:block}
  /* ── reputation ── */
  body:not(.sh-off) #v-rep>.widget{background:none;border:0;box-shadow:none;padding:0;margin:0}
  body:not(.sh-off) #v-rep>.widget>.widget-h{display:none}
  body:not(.sh-off) #v-rep .rep-filters{gap:10px;margin:0 0 22px}
  body:not(.sh-off) #v-rep .rep-f{padding:9px 16px;font-size:13.5px;border-width:1.5px;border-color:var(--s-border)} body:not(.sh-off) #v-rep .rep-f.on{background:#2C4863;border-color:#2C4863}
  body:not(.sh-off) #rep-list{background:var(--s-card);border:1px solid var(--s-border);border-radius:24px;padding:6px 8px;box-shadow:0 1px 0 rgba(44,72,99,.04),0 10px 30px -18px rgba(44,72,99,.18)}
  body:not(.sh-off) #rep-list .team-tbl{font-size:14px} body:not(.sh-off) #rep-list .team-tbl th{padding:16px 16px 12px;font-size:11px} body:not(.sh-off) #rep-list .team-tbl td{padding:16px;vertical-align:top}
  body:not(.sh-off) #rep-list .team-tbl tbody tr{transition:background .15s} body:not(.sh-off) #rep-list .team-tbl tbody tr:hover td{background:var(--s-sunk)}
  body:not(.sh-off) #rep-list .team-tbl td a{color:var(--s-head);text-decoration:none} body:not(.sh-off) #rep-list .team-tbl td a:hover{color:#629AD0}
  .ap-kpis{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:18px;margin:0 0 30px}
  .ap-kpi{background:var(--s-card);border:1px solid var(--s-border);border-radius:22px;padding:20px 22px;cursor:pointer;transition:transform .2s,box-shadow .2s;text-align:left;font:inherit;color:inherit}
  .ap-kpi:hover{transform:translateY(-2px);box-shadow:0 18px 36px -20px rgba(44,72,99,.35)} .ap-kpi.on{box-shadow:inset 0 0 0 2px #629AD0}
  .ap-kpi b{display:flex;align-items:baseline;white-space:nowrap;font-size:34px;font-weight:800;line-height:1;color:var(--s-head)} .ap-kpi span{display:block;font-size:13.5px;color:var(--s-mut);margin-top:8px}
  .ap-kpi.bad b{color:#C0392B} .ap-kpi.good b{color:var(--s-green-text)} .ap-kpi .st{color:#E0A100;font-size:24px;margin-left:4px}
  .ap-warn{display:flex;gap:10px;align-items:center;background:var(--s-tint-warn);color:var(--s-warn-text);border-radius:16px;padding:12px 16px;font-size:14px;font-weight:600;margin:0 0 22px}
  .ap-row{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin:0 0 16px}
  @media (max-width:1100px){.ap-kpis{grid-template-columns:repeat(3,minmax(0,1fr))}} @media (max-width:640px){.ap-kpis{grid-template-columns:1fr 1fr}}
  @media (max-width:900px){body:not(.sh-off) #v-group .ghero{flex-wrap:wrap} body:not(.sh-off) #v-group .ghero h1{font-size:30px} .ap-tabs{width:auto}}
  @media (max-width:640px){.ap-tabs{display:grid;grid-template-columns:1fr 1fr;border-radius:22px} .ap-tabs button{justify-content:center;padding:10px 12px}}
  `;
  document.head.appendChild(s);
}

// ── partner groups ─────────────────────────────────────────────────────────
function apGroupsHead() {
  const v = document.getElementById('v-groups'); if (!v) return;
  const wrap = v.querySelector('.wrap'); if (!wrap) return;
  let h = document.getElementById('ap-groups-head');
  if (!h) { h = document.createElement('div'); h.id = 'ap-groups-head'; h.className = 'ap-head sh-page'; h.style.padding = '0'; h.style.maxWidth = 'none'; wrap.insertBefore(h, wrap.firstChild); }
  const num = sel => { const el = document.querySelectorAll('#strip .kn')[sel]; return el ? Number(el.dataset.n || 0) : 0; };
  const total = typeof ROLLUP !== 'undefined' ? Object.values(ROLLUP).reduce((a, r) => a + (r.total || 0), 0) : 0;
  const n = (typeof GROUPS !== 'undefined' && GROUPS || []).length;
  h.innerHTML = `<div class="sh-eyebrow">Admin · Partner groups</div><h1 class="sh-h1"><b class="sh-hl">${n}</b> partner group${n === 1 ? '' : 's'}</h1>
    <p class="sh-lead" style="margin-bottom:16px">The white-label partners we deliver for. Open one for its clients, account manager and where its work is sent.</p>
    <div class="ap-chips"><span class="ap-chip"><i class="fa-regular fa-address-book"></i><b>${total}</b> clients</span><span class="ap-chip"><i class="fa-solid fa-box"></i><b>${num(1)}</b> packages ready to deploy</span><span class="ap-chip"><i class="fa-solid fa-globe"></i><b>${num(2)}</b> live on client sites</span>${num(3) ? `<span class="ap-chip warn"><i class="fa-solid fa-magnifying-glass-chart"></i><b>${num(3)}</b> need an audit</span>` : ''}</div>`;
}
function apGroupHead() {
  const v = document.getElementById('v-group'); if (!v || typeof activeGroup === 'undefined' || !activeGroup) return;
  const hero = v.querySelector('.ghero'); if (!hero) return;
  const name = document.getElementById('gh-name'); if (name) name.textContent = activeGroup.name;
  // "— · social media strategist" reads as broken: say plainly who's missing
  const meta = document.getElementById('gh-meta');
  if (meta) meta.querySelectorAll('b').forEach(b => { if (b.textContent.trim() !== '—') return; const t = b.nextSibling; const m = t && t.nodeType === 3 && t.textContent.match(/^\s*·\s*([^·]+?)\s*(·|$)/); if (!m) return; const s = document.createElement('span'); s.className = 'ap-none'; s.textContent = 'No ' + m[1].trim() + ' yet'; t.textContent = t.textContent.slice(m[0].length - m[2].length); b.replaceWith(s); });
}
function apGroupCards() {
  document.querySelectorAll('#v-groups .gpeople').forEach(el => { const m = el.textContent.trim().match(/^—\s*·\s*(.+)$/); if (m) el.innerHTML = `<span class="ap-none">No ${m[1] === 'AM' ? 'account manager' : m[1].toLowerCase()} yet</span>`; });
}

// ── team & access ──────────────────────────────────────────────────────────
function apTeamMount() {
  const v = document.getElementById('v-team'); if (!v || document.getElementById('ap-tabs')) return;
  const widgetOf = id => { const el = document.getElementById(id); return el ? el.closest('.widget') : null; };
  const head = document.createElement('div'); head.className = 'sh-page'; head.style.padding = '0'; head.style.maxWidth = 'none';
  head.innerHTML = `<div class="sh-eyebrow">Admin · Team &amp; access</div><h1 class="sh-h1">Team &amp; <b class="sh-hl">access</b></h1>
    <div class="ap-tabs" id="ap-tabs" role="tablist">${AP_TABS.map(t => `<button role="tab" data-k="${t.k}" onclick="apTab('${t.k}')"><i class="fa-solid ${t.icon}"></i> ${t.label}</button>`).join('')}</div>
    <p class="ap-lead" id="ap-lead"></p>`;
  v.insertBefore(head, v.firstChild);
  AP_TABS.forEach(t => {
    const panel = document.createElement('div'); panel.className = 'ap-panel'; panel.id = 'ap-panel-' + t.k;
    t.ids.forEach(id => { const w = widgetOf(id); if (w) panel.appendChild(w); });
    v.insertBefore(panel, v.querySelector("footer"));
  });
  // "Add a person": the create-user form, shown on demand above the list
  const form = widgetOf('tu-name'), people = document.getElementById('ap-panel-people');
  if (form && people) {
    const wrap = document.createElement('div'); wrap.id = 'ap-add-wrap'; wrap.appendChild(form);
    people.insertBefore(wrap, people.firstChild);
    const listH = (widgetOf('team-list') || {}).querySelector ? widgetOf('team-list').querySelector('.widget-h') : null;
    if (listH) { const b = document.createElement('button'); b.className = 'add-btn'; b.style.cssText = 'padding:9px 18px;font-size:13px;margin-left:auto'; b.innerHTML = '<i class="fa-solid fa-user-plus"></i> Add a person'; b.onclick = () => apToggleAdd(); listH.insertBefore(b, listH.querySelector('.add-btn')); }
  }
  // anything else still sitting loose in the page goes under People
  [...v.querySelectorAll(':scope > .widget')].forEach(w => people && people.appendChild(w));
  let k = null; try { k = localStorage.getItem('seop_team_tab'); } catch (_) {}
  apTab(AP_TABS.some(t => t.k === k) ? k : 'people');
}
function apTab(k) {
  AP.tab = k; try { localStorage.setItem('seop_team_tab', k); } catch (_) {}
  document.querySelectorAll('#ap-tabs button').forEach(b => { const on = b.dataset.k === k; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  document.querySelectorAll('.ap-panel').forEach(p => p.classList.toggle('on', p.id === 'ap-panel-' + k));
  const t = AP_TABS.find(x => x.k === k), lead = document.getElementById('ap-lead'); if (lead && t) lead.textContent = t.lead;
}
function apToggleAdd() {
  const w = document.getElementById('ap-add-wrap'); if (!w) return;
  w.classList.toggle('on');
  if (w.classList.contains('on')) { const n = document.getElementById('tu-name'); if (n) setTimeout(() => n.focus(), 50); }
}

// ── reputation ─────────────────────────────────────────────────────────────
function apRepHead() {
  const v = document.getElementById('v-rep'); if (!v) return;
  let h = document.getElementById('ap-rep-head');
  if (!h) {
    h = document.createElement('div'); h.id = 'ap-rep-head'; h.className = 'sh-page'; h.style.padding = '0'; h.style.maxWidth = 'none';
    h.innerHTML = `<div class="sh-eyebrow">Admin · Reputation</div><h1 class="sh-h1">Reviews across <b class="sh-hl">every client</b></h1>
      <p class="sh-lead" style="margin-bottom:24px">Google ratings and every review site linked through Local Incite, checked daily. Click a client to see its reviews and reply status.</p>
      <div id="ap-rep-warn"></div><div class="ap-kpis" id="ap-rep-kpis"></div>
      <div class="ap-row"><input class="sh-in q" id="ap-rep-q" placeholder="Search clients by name or website" oninput="REP_FILTER.q=this.value;renderReputation()">
        <button class="sh-btn" id="ap-rep-all" style="display:none" onclick="repCollectAll()"><i class="fa-solid fa-rotate"></i> Check all now</button>
        <button class="sh-btn" onclick="loadReputation()"><i class="fa-solid fa-arrows-rotate"></i> Refresh</button></div>`;
    v.insertBefore(h, v.firstChild);
  }
  const ab = document.getElementById('ap-rep-all'); if (ab) ab.style.display = typeof me !== 'undefined' && me.role === 'admin' ? '' : 'none';
  if (typeof REP === 'undefined' || !REP) return;
  const all = REP.clients || [];
  const best = c => (c.li && c.li.latest && c.li.latest.review_count ? c.li.latest : null) || c.latest;
  const checked = all.filter(c => best(c));
  const avg = checked.length ? checked.reduce((a, c) => a + (Number(best(c).rating) || 0), 0) / checked.length : null;
  const bad = c => (!c.latest && !(c.li && c.li.latest)) || (REP.google_key_set && c.last_error) || (c.li && c.li.last_error);
  const nNew = all.reduce((a, c) => a + (c.new_reviews_7d || 0), 0), nLow = all.filter(c => c.low_reviews_7d > 0).length, nBad = all.filter(bad).length;
  const missing = [!REP.google_key_set && 'Google Places', !REP.local_incite_key_set && 'Local Incite'].filter(Boolean);
  document.getElementById('ap-rep-warn').innerHTML = missing.length ? `<div class="ap-warn"><i class="fa-solid fa-triangle-exclamation"></i> No ${missing.join(' or ')} key yet. Add it in Team &amp; access, under Keys.</div>` : '';
  const k = (n, l, f, cls) => `<button class="ap-kpi ${cls || ''}${f && REP_FILTER.only === f ? ' on' : ''}" ${f ? `onclick="REP_FILTER.only=REP_FILTER.only==='${f}'?'all':'${f}';renderReputation()"` : 'style="cursor:default"'}><b>${n}</b><span>${l}</span></button>`;
  document.getElementById('ap-rep-kpis').innerHTML = k(`${checked.length}<small style="font-size:16px;color:var(--s-mut);font-weight:700"> / ${all.length}</small>`, 'clients tracked', 'all')
    + k(avg != null ? `${avg.toFixed(2)}<span class="st"><i class="fa-solid fa-star"></i></span>` : '—', 'average rating', '')
    + k(nNew, 'new reviews this week', 'new', nNew ? 'good' : '')
    + k(nLow, 'clients with a low review this week', 'low', nLow ? 'bad' : '')
    + k(nBad, 'need attention', 'problem', nBad ? 'bad' : '');
}

// ── hooks ──────────────────────────────────────────────────────────────────
(function apInit() {
  if (window.SEOP_CLASSIC) return;
  apStyles();
  if (typeof renderStrip === 'function') { const _apStrip = renderStrip; renderStrip = async function () { const r = await _apStrip.apply(this, arguments); try { apGroupsHead(); } catch (e) { console.warn('groups head', e); } return r; }; }
  if (typeof renderGroups === 'function') { const _apGroups = renderGroups; renderGroups = function () { const r = _apGroups.apply(this, arguments); try { apGroupsHead(); apGroupCards(); } catch (_) {} return r; }; }
  if (typeof renderGroupHeader === 'function') { const _apGH = renderGroupHeader; renderGroupHeader = function () { const r = _apGH.apply(this, arguments); try { apGroupHead(); } catch (_) {} return r; }; }
  if (typeof teamCreate === 'function') { const _apCreate = teamCreate; teamCreate = async function () { const r = await _apCreate.apply(this, arguments); const w = document.getElementById('ap-add-wrap'); const n = document.getElementById('tu-name'); if (w && n && !n.value) w.classList.remove('on'); return r; }; }
  if (typeof renderReputation === 'function') { const _apRep = renderReputation; renderReputation = function () { const r = _apRep.apply(this, arguments); try { apRepHead(); } catch (e) { console.warn('rep head', e); } return r; }; }
  if (typeof loadReputation === 'function') { const _apLoadRep = loadReputation; loadReputation = async function () { try { apRepHead(); } catch (_) {} return _apLoadRep.apply(this, arguments); }; }
  if (typeof navigate === 'function') { const _apNav = navigate; navigate = function (view) { const r = _apNav.apply(this, arguments); if (view === 'team') { try { apTeamMount(); } catch (e) { console.warn('team tabs', e); } } if (['reputation', 'groups', 'group'].includes(view)) { const sw = document.getElementById('tb-search-wrap'); if (sw) sw.style.display = 'none'; } if (view === 'group') { const t = document.getElementById('tb-title'); if (t) t.textContent = t.textContent.replace(/\.$/, ''); } return r; }; }
})();
