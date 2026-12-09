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
  { k: 'keys', label: 'Keys', icon: 'fa-key', ids: ['keys-list'], lead: 'Every outside service the platform calls. Values are never shown; paste a new one when a key is rotated.' },
];

function apStyles() {
  if (document.getElementById('ap-css')) return;
  const s = document.createElement('style'); s.id = 'ap-css';
  s.textContent = `
  /* ── partner groups ── */
  body:not(.sh-off) #v-groups>.wrap,body:not(.sh-off) #v-group>.wrap,body:not(.sh-off) #v-team,body:not(.sh-off) #v-rep>.wrap{padding-top:34px;padding-bottom:40px;font-family:'Manrope',system-ui,sans-serif}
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
  .ap-head{margin:0 0 30px} .ap-chips{display:flex;gap:10px;flex-wrap:wrap;margin-top:4px}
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
  body:not(.sh-off) #v-team .team-tbl select{border-radius:999px;padding:7px 12px}
  .ap-tabs{display:flex;gap:6px;flex-wrap:wrap;background:var(--s-card);border:1px solid var(--s-border);border-radius:999px;padding:5px;width:max-content;max-width:100%;margin:0 0 14px}
  .ap-tabs button{border:0;background:none;border-radius:999px;padding:10px 18px;font:inherit;font-size:14px;font-weight:700;color:var(--s-mut);cursor:pointer;display:inline-flex;gap:8px;align-items:center}
  .ap-tabs button.on{background:#2C4863;color:#fff} .ap-tabs button:hover:not(.on){background:var(--s-sunk);color:var(--s-ink)}
  .ap-lead{font-size:15px;color:var(--s-mut);margin:0 0 26px;max-width:760px}
  .ap-panel{display:none} .ap-panel.on{display:block;animation:dhUp .3s both}
  #ap-add-wrap{display:none} #ap-add-wrap.on{display:block}
  @media (max-width:900px){body:not(.sh-off) #v-group .ghero{flex-wrap:wrap} body:not(.sh-off) #v-group .ghero h1{font-size:30px} .ap-tabs{width:auto}}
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

// ── hooks ──────────────────────────────────────────────────────────────────
(function apInit() {
  if (window.SEOP_CLASSIC) return;
  apStyles();
  if (typeof renderStrip === 'function') { const _apStrip = renderStrip; renderStrip = async function () { const r = await _apStrip.apply(this, arguments); try { apGroupsHead(); } catch (e) { console.warn('groups head', e); } return r; }; }
  if (typeof renderGroups === 'function') { const _apGroups = renderGroups; renderGroups = function () { const r = _apGroups.apply(this, arguments); try { apGroupsHead(); } catch (_) {} return r; }; }
  if (typeof renderGroupHeader === 'function') { const _apGH = renderGroupHeader; renderGroupHeader = function () { const r = _apGH.apply(this, arguments); try { apGroupHead(); } catch (_) {} return r; }; }
  if (typeof teamCreate === 'function') { const _apCreate = teamCreate; teamCreate = async function () { const r = await _apCreate.apply(this, arguments); const w = document.getElementById('ap-add-wrap'); const n = document.getElementById('tu-name'); if (w && n && !n.value) w.classList.remove('on'); return r; }; }
  if (typeof navigate === 'function') { const _apNav = navigate; navigate = function (view) { const r = _apNav.apply(this, arguments); if (view === 'team') { try { apTeamMount(); } catch (e) { console.warn('team tabs', e); } } return r; }; }
})();
