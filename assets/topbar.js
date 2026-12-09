// ════════════════════════════════════════════════════════════
//  SHARED TOP BAR (console V5.67.0, redesign stage 6)
//    • Global search: a "Search clients, partners, content" pill in the top
//      bar, also on "/" and Ctrl+K / Cmd+K. Finds clients (name, website,
//      partner, strategist), partners, and content pieces by title; words
//      like "report", "blog", "fixes", "calendar", "setup" jump straight to
//      that step ("rollins report"). Arrow keys + Enter, Esc closes.
//    • Job pill: shows while something long runs (building the plan,
//      writing drafts, sending to a site, rebuilding a report...), with the
//      client and how long it has been going. Click for the list and "Open
//      client". Jobs keep running when you open another page or client.
//    • Live-site activity bell: everything the platform changed on client
//      sites in the last 7 days (date moves, sends, pages that went live),
//      with a dot for anything new and Undo on date moves. SEO strategists
//      see their own clients; everyone else sees all.
// ════════════════════════════════════════════════════════════
const TOP = { clients: null, loadedAt: 0, q: '', sel: 0, results: [], topics: [], tq: null, jobs: {}, seq: 0, acts: [], actsAt: 0, drawer: false, jobsOpen: false, poll: null };
const TOP_STEPS = [
  { re: /^(setup|set up|connect|connections?|facts|intake)$/, go: 'setup', label: 'Set up' },
  { re: /^(plan|calendar|audit|schedule)$/, go: 'calendar', label: 'Plan the work' },
  { re: /^(write|content|blogs?|drafts?|topics?|posts?|gbp)$/, go: 'content', label: 'Write content' },
  { re: /^(publish|fix|fixes|schema|deploy|site)$/, go: 'fixes', label: 'Publish it' },
  { re: /^(report|reports|renew|contract|looker)$/, go: 'report', label: 'Report and renew' },
];
const topAgo = ms => { const s = Math.max(0, Math.round((Date.now() - ms) / 1000)); return s < 60 ? s + 's' : s < 3600 ? Math.round(s / 60) + ' min' : Math.round(s / 3600) + ' h'; };
const topTime = iso => { const d = new Date(iso), today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' }) : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Chicago' }); };
const topHost = u => String(u || '').replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');

// ── styles + mount ─────────────────────────────────────────────────────────
function topStyles() {
  if (document.getElementById('top-css')) return;
  const s = document.createElement('style'); s.id = 'top-css';
  s.textContent = `
  .top-gs{display:flex;align-items:center;gap:9px;border:0;background:var(--s-sunk2);border-radius:999px;padding:8px 14px;min-width:260px;font:inherit;font-size:13px;color:var(--s-faint);cursor:pointer;font-family:'Manrope',system-ui,sans-serif;transition:box-shadow .15s}
  .top-gs:hover{box-shadow:inset 0 0 0 1.5px #629AD0} .top-gs kbd{margin-left:auto;font:inherit;font-size:11px;font-weight:700;border:1px solid var(--s-border);border-radius:6px;padding:0 6px;color:var(--s-mut);background:var(--s-card)}
  .top-new{display:inline-flex;align-items:center;gap:7px;border:0;border-radius:999px;padding:8px 15px;background:#629AD0;color:#fff;font:inherit;font-weight:700;font-size:13px;cursor:pointer;font-family:'Manrope',system-ui,sans-serif;white-space:nowrap} .top-new:hover{background:#4F88BF}
  .top-job{display:none;align-items:center;gap:8px;border:0;border-radius:999px;padding:7px 13px;background:var(--s-tint-blue);color:var(--s-blue-text);font:inherit;font-weight:700;font-size:12.5px;cursor:pointer;max-width:330px;font-family:'Manrope',system-ui,sans-serif}
  .top-job.on{display:inline-flex} .top-job span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .top-bell{position:relative} .top-bell .dot{position:absolute;top:7px;right:8px;width:8px;height:8px;border-radius:50%;background:#E1483B;box-shadow:0 0 0 2px var(--s-card);display:none} .top-bell.new .dot{display:block}
  .top-ov{position:fixed;inset:0;z-index:90;background:rgba(15,27,40,.35);backdrop-filter:blur(3px);display:flex;justify-content:center;align-items:flex-start;padding-top:12vh;animation:topFade .15s both}
  .top-pal{width:min(640px,94vw);background:var(--s-card);border-radius:22px;box-shadow:0 30px 80px -20px rgba(15,27,40,.5);overflow:hidden;font-family:'Manrope',system-ui,sans-serif;animation:topIn .2s both}
  .top-pal .in{display:flex;gap:10px;align-items:center;padding:14px 18px;border-bottom:1px solid var(--s-border)} .top-pal .in i{color:var(--s-mut)}
  .top-pal input{flex:1;border:0;outline:0;background:none;font:inherit;font-size:16px;color:var(--s-ink)}
  .top-pal .res{max-height:56vh;overflow:auto;padding:6px}
  .top-pal h6{margin:8px 12px 4px;font-size:11px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#629AD0}
  .top-pal .it{display:flex;gap:12px;align-items:center;padding:9px 12px;border-radius:12px;cursor:pointer;color:var(--s-ink)} .top-pal .it.sel{background:var(--s-tint-blue)}
  .top-pal .it .ic{width:32px;height:32px;border-radius:10px;background:var(--s-sunk);display:flex;align-items:center;justify-content:center;color:var(--s-mut);flex:none}
  .top-pal .it b{display:block;font-size:14px;color:var(--s-head);font-weight:700} .top-pal .it small{display:block;font-size:12px;color:var(--s-mut)}
  .top-pal .it .go{margin-left:auto;font-size:12px;color:var(--s-mut);white-space:nowrap}
  .top-pal .empty{padding:22px;text-align:center;color:var(--s-mut);font-size:13.5px} .top-pal .foot{display:flex;gap:14px;padding:8px 16px;border-top:1px solid var(--s-border);font-size:11.5px;color:var(--s-mut)}
  .top-pop{position:fixed;z-index:80;top:62px;background:var(--s-card);border:1px solid var(--s-border);border-radius:18px;box-shadow:0 20px 40px -14px rgba(15,27,40,.35);padding:8px;min-width:320px;max-width:94vw;font-family:'Manrope',system-ui,sans-serif;animation:topIn .18s both}
  .top-pop .row{display:flex;gap:10px;align-items:center;padding:9px 10px;border-radius:12px;font-size:13px} .top-pop .row b{color:var(--s-head)} .top-pop .row small{display:block;color:var(--s-mut)}
  .top-drawer{position:fixed;top:0;right:0;bottom:0;width:min(440px,100vw);z-index:85;background:var(--s-card);box-shadow:-20px 0 60px -20px rgba(15,27,40,.4);display:flex;flex-direction:column;font-family:'Manrope',system-ui,sans-serif;animation:topSlide .22s both}
  .top-drawer .hd{display:flex;align-items:center;gap:10px;padding:18px 20px;border-bottom:1px solid var(--s-border)} .top-drawer .hd h3{margin:0;flex:1;font-size:18px;font-weight:800;color:var(--s-head)}
  .top-drawer .hd small{display:block;font-size:12px;font-weight:600;color:var(--s-mut)}
  .top-drawer .ls{flex:1;overflow:auto;padding:8px 14px}
  .top-act{display:grid;grid-template-columns:30px minmax(0,1fr);gap:10px;padding:11px 4px;border-top:1px solid var(--s-border);font-size:13px} .top-act:first-child{border-top:0}
  .top-act .ic{width:30px;height:30px;border-radius:9px;display:flex;align-items:center;justify-content:center;background:var(--s-sunk);color:var(--s-mut);font-size:12px}
  .top-act.ok .ic{background:var(--s-tint-green);color:var(--s-green-text)} .top-act.bad .ic{background:var(--s-tint-crit);color:#C0392B} .top-act.move .ic{background:var(--s-tint-blue);color:var(--s-blue-text)}
  .top-act .t{color:var(--s-ink)} .top-act .t b{color:var(--s-head)} .top-act .m{display:flex;gap:8px;align-items:center;margin-top:4px;font-size:11.5px;color:var(--s-mut);flex-wrap:wrap}
  .top-act.new{background:linear-gradient(90deg,rgba(98,154,208,.08),transparent)}
  .top-btn{border:0;border-radius:999px;padding:4px 11px;font:inherit;font-weight:700;font-size:11.5px;background:var(--s-card);color:var(--s-ink);box-shadow:inset 0 0 0 1.5px var(--s-border);cursor:pointer} .top-btn:hover{box-shadow:inset 0 0 0 1.5px #629AD0} .top-btn:disabled{opacity:.5;cursor:default}
  @keyframes topFade{from{opacity:0}to{opacity:1}} @keyframes topIn{from{opacity:0;transform:translateY(-8px) scale(.98)}to{opacity:1;transform:none}} @keyframes topSlide{from{transform:translateX(40px);opacity:0}to{transform:none;opacity:1}}
  @media (max-width:900px){.top-gs{min-width:0;padding:8px 11px}.top-gs .lab,.top-gs kbd,.top-new .lab{display:none}.top-new{padding:8px 11px}.top-job{max-width:150px}}
  `;
  document.head.appendChild(s);
}
function topMount() {
  const right = document.querySelector('.topbar .tb-right'); if (!right || document.getElementById('top-gs')) return;
  topStyles();
  const gs = document.createElement('button'); gs.id = 'top-gs'; gs.className = 'top-gs'; gs.type = 'button'; gs.title = 'Search everything (/ or Ctrl+K)';
  gs.innerHTML = '<i class="fa-solid fa-magnifying-glass"></i><span class="lab">Search clients, partners, content</span><kbd>/</kbd>';
  gs.onclick = () => topOpenSearch();
  const job = document.createElement('button'); job.id = 'top-job'; job.className = 'top-job'; job.type = 'button'; job.onclick = e => { e.stopPropagation(); topJobsToggle(); };
  const bell = document.createElement('button'); bell.id = 'top-bell'; bell.className = 'iconbtn top-bell'; bell.type = 'button'; bell.title = 'Live-site activity';
  bell.innerHTML = '<i class="fa-regular fa-bell" style="font-size:16px"></i><span class="dot"></span>'; bell.onclick = () => topDrawer();
  const nc = document.createElement('button'); nc.id = 'top-new'; nc.className = 'top-new'; nc.type = 'button'; nc.title = 'Add a new client';
  nc.innerHTML = '<i class="fa-solid fa-plus"></i><span class="lab">New client</span>'; nc.onclick = () => topNewClient();
  right.insertBefore(job, right.firstChild); right.insertBefore(nc, right.firstChild); right.insertBefore(gs, right.firstChild);
  const theme = document.getElementById('themebtn'); right.insertBefore(bell, theme || null);
  document.addEventListener('keydown', topKey);
}

// ── global search ──────────────────────────────────────────────────────────
async function topLoadClients(force) {
  if (!force && TOP.clients && Date.now() - TOP.loadedAt < 5 * 60000) return TOP.clients;
  const { data, error } = await sb.from('clients').select('id,name,url,status,partner_group_id,strategist_id,tier').order('name').limit(3000);
  if (error) throw new Error(error.message);
  TOP.clients = data || []; TOP.loadedAt = Date.now();
  return TOP.clients;
}
function topGroupName(id) { const g = (typeof GROUPS !== 'undefined' && GROUPS || []).find(x => x.id === id); return g ? g.name : ''; }
function topStratName(id) { const u = id && typeof userById === 'function' ? userById(id) : null; return u ? u.name : ''; }
function topOpenSearch() {
  if (document.getElementById('top-ov')) return;
  topJobsClose(); TOP.q = ''; TOP.sel = 0; TOP.topics = [];
  const ov = document.createElement('div'); ov.id = 'top-ov'; ov.className = 'top-ov';
  ov.innerHTML = `<div class="top-pal" role="dialog" aria-label="Search"><div class="in"><i class="fa-solid fa-magnifying-glass"></i><input id="top-q" placeholder="Search clients, partners, content. Try &quot;rollins report&quot;" autocomplete="off"><button class="top-btn" onclick="topCloseSearch()">Esc</button></div><div class="res" id="top-res"></div><div class="foot"><span><b>↑↓</b> to move</span><span><b>Enter</b> to open</span><span>Add a word like <b>report</b>, <b>blog</b>, <b>fixes</b> or <b>calendar</b> to jump to that step</span></div></div>`;
  ov.addEventListener('mousedown', e => { if (e.target === ov) topCloseSearch(); });
  document.body.appendChild(ov);
  const inp = document.getElementById('top-q');
  inp.addEventListener('input', () => { TOP.q = inp.value; TOP.sel = 0; topRunSearch(); });
  inp.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); TOP.sel = Math.min(TOP.results.length - 1, TOP.sel + 1); topPaintResults(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); TOP.sel = Math.max(0, TOP.sel - 1); topPaintResults(); }
    else if (e.key === 'Enter') { e.preventDefault(); topPick(TOP.sel); }
    else if (e.key === 'Escape') { e.preventDefault(); topCloseSearch(); }
  });
  inp.focus();
  topPaintResults();
  topLoadClients().then(() => topRunSearch()).catch(e => { const r = document.getElementById('top-res'); if (r) r.innerHTML = `<div class="empty">Couldn't load clients: ${esc(e.message)}</div>`; });
}
function topCloseSearch() { const ov = document.getElementById('top-ov'); if (ov) ov.remove(); clearTimeout(TOP.tq); }
function topRunSearch() {
  const raw = String(TOP.q || '').toLowerCase().trim();
  const words = raw.split(/\s+/).filter(Boolean);
  let step = null; const rest = [];
  words.forEach(w => { const s = TOP_STEPS.find(x => x.re.test(w)); if (s && !step && words.length > 1) step = s; else rest.push(w); });
  const q = rest.join(' ');
  const res = [];
  const clients = TOP.clients || [];
  if (raw) {
    const score = c => { const hay = [c.name, c.url, topGroupName(c.partner_group_id), topStratName(c.strategist_id)].join(' ').toLowerCase();
      if (!rest.every(w => hay.includes(w))) return 0;
      const n = String(c.name || '').toLowerCase(); return (n.startsWith(q) ? 3 : n.includes(q) ? 2 : 1) + (c.status === 'active' ? 0.5 : 0); };
    const hits = clients.map(c => ({ c, s: score(c) })).filter(x => x.s > 0).sort((a, b) => b.s - a.s).slice(0, step ? 5 : 7);
    hits.forEach(({ c }) => res.push({ group: step ? 'Jump to' : 'Clients', icon: step ? 'fa-arrow-right' : 'fa-building', title: step ? `${c.name || c.url}: ${step.label}` : (c.name || c.url),
      sub: [topHost(c.url), topGroupName(c.partner_group_id), topStratName(c.strategist_id), c.status && c.status !== 'active' ? c.status : ''].filter(Boolean).join(' · '), go: step ? step.label : 'Open', run: () => topOpenClient(c.id, step ? step.go : null) }));
    if (!step) {
      const groups = (typeof GROUPS !== 'undefined' && GROUPS || []).filter(g => String(g.name || '').toLowerCase().includes(raw)).slice(0, 4);
      groups.forEach(g => res.push({ group: 'Partners', icon: 'fa-handshake', title: g.name, sub: `${clients.filter(c => c.partner_group_id === g.id).length} clients${g.am ? ' · AM ' + g.am : ''}`, go: 'Open', run: () => { topCloseSearch(); openGroup(g.id); } }));
    }
    TOP.topics.filter(t => rest.every(w => String(t.title || '').toLowerCase().includes(w))).forEach(t => res.push({ group: 'Content', icon: 'fa-pen-nib', title: t.title, sub: `${(typeof CAL_TYPES !== 'undefined' && CAL_TYPES[t.kind] || [t.kind])[0]} · ${t.client_name || ''} · ${t.status === 'approved' ? 'Approved' : t.status === 'drafted' ? 'Needs review' : t.status || ''}`, go: 'Open', run: () => topOpenTopic(t) }));
  } else {
    // nothing typed: recent / my clients
    const mine = clients.filter(c => c.status === 'active' && me && c.strategist_id === (me.viewing ? me.viewing.id : me.id)).slice(0, 6);
    (mine.length ? mine : clients.filter(c => c.status === 'active').slice(0, 6)).forEach(c => res.push({ group: mine.length ? 'Your clients' : 'Clients', icon: 'fa-building', title: c.name || c.url, sub: [topHost(c.url), topGroupName(c.partner_group_id)].filter(Boolean).join(' · '), go: 'Open', run: () => topOpenClient(c.id) }));
    res.push({ group: 'Go to', icon: 'fa-house', title: 'My Day', sub: 'Your home dashboard', go: '', run: () => { topCloseSearch(); navigate('home'); } });
    res.push({ group: 'Go to', icon: 'fa-calendar', title: 'Calendar', sub: 'Every tactic, drag to reschedule', go: '', run: () => { topCloseSearch(); navigate('calendar'); } });
  }
  TOP.results = res; if (TOP.sel >= res.length) TOP.sel = 0;
  topPaintResults();
  // content titles (server search), debounced
  clearTimeout(TOP.tq);
  if (q.length >= 3 && !step) TOP.tq = setTimeout(() => topSearchTopics(q), 250); else if (TOP.topics.length && (q.length < 3 || step)) { TOP.topics = []; }
}
async function topSearchTopics(q) {
  try {
    const like = '%' + q.replace(/[%_]/g, ' ') + '%';
    const { data } = await sb.from('content_topics').select('id,title,kind,status,packages!inner(client_id)').ilike('title', like).neq('status', 'retired').limit(8);
    const byId = {}; (TOP.clients || []).forEach(c => { byId[c.id] = c; });
    TOP.topics = (data || []).map(t => { const cid = t.packages && (Array.isArray(t.packages) ? t.packages[0] : t.packages).client_id; return { id: t.id, title: t.title, kind: t.kind, status: t.status, client_id: cid, client_name: byId[cid] ? byId[cid].name : '' }; }).filter(t => t.client_id);
    if (document.getElementById('top-ov') && String(TOP.q || '').toLowerCase().includes(q)) topRunSearch();
  } catch (e) { console.warn('topic search', e); }
}
function topPaintResults() {
  const el = document.getElementById('top-res'); if (!el) return;
  if (!TOP.results.length) { el.innerHTML = `<div class="empty">${TOP.clients ? 'Nothing matches that.' : '<i class="fa-solid fa-circle-notch fa-spin"></i> Loading…'}</div>`; return; }
  let last = '', h = '';
  TOP.results.forEach((r, i) => { if (r.group !== last) { h += `<h6>${esc(r.group)}</h6>`; last = r.group; }
    h += `<div class="it${i === TOP.sel ? ' sel' : ''}" onmousemove="if(TOP.sel!==${i}){TOP.sel=${i};topPaintResults()}" onclick="topPick(${i})"><span class="ic"><i class="fa-solid ${r.icon}"></i></span><span style="min-width:0"><b>${esc(r.title)}</b><small>${esc(r.sub || '')}</small></span><span class="go">${esc(r.go || '')}</span></div>`; });
  el.innerHTML = h;
  const s = el.querySelector('.it.sel'); if (s && s.scrollIntoView) s.scrollIntoView({ block: 'nearest' });
}
function topPick(i) { const r = TOP.results[i]; if (r) r.run(); }
async function topOpenClient(id, go) {
  topCloseSearch();
  DEEP = { client: id, go: go || 'setup', topic: '' };
  await openDeep();
}
async function topOpenTopic(t) {
  topCloseSearch();
  DEEP = { client: t.client_id, go: 'content', topic: t.id };
  await openDeep();
}
function topKey(e) {
  if (document.getElementById('sf-ov') || document.querySelector('.overlay.open')) return;   // a wizard or dialog is open
  const tag = (e.target && e.target.tagName) || '', typing = /INPUT|TEXTAREA|SELECT/.test(tag) || (e.target && e.target.isContentEditable);
  if ((e.key === 'k' || e.key === 'K') && (e.ctrlKey || e.metaKey)) { e.preventDefault(); topOpenSearch(); return; }
  if (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) { if (document.getElementById('v-app') && document.getElementById('v-app').style.display === 'none') return; e.preventDefault(); topOpenSearch(); return; }
  if (e.key === 'Escape') { if (TOP.drawer) topDrawerClose(); topJobsClose(); }
}

// ── new client: pick the partner, then the usual Add client form ─────────
function topNewClient() {
  if (document.getElementById('top-ov')) return;
  const groups = (typeof GROUPS !== 'undefined' && GROUPS || []).slice().sort((a, b) => String(a.name).localeCompare(String(b.name)));
  if (activeGroup && document.getElementById('v-group') && document.getElementById('v-group').style.display !== 'none') { openAddModal(); return; }
  const ov = document.createElement('div'); ov.id = 'top-ov'; ov.className = 'top-ov';
  ov.innerHTML = `<div class="top-pal" role="dialog" aria-label="New client"><div class="in"><i class="fa-solid fa-handshake"></i><input id="top-q" placeholder="Which partner is the new client for?" autocomplete="off"><button class="top-btn" onclick="topCloseSearch()">Esc</button></div><div class="res" id="top-res"></div><div class="foot"><span>The client's package goes out in this partner's brand. Then fill in the client form as usual.</span></div></div>`;
  ov.addEventListener('mousedown', e => { if (e.target === ov) topCloseSearch(); });
  document.body.appendChild(ov);
  const inp = document.getElementById('top-q');
  const paint = () => { const q = inp.value.toLowerCase().trim();
    TOP.results = groups.filter(g => !q || String(g.name).toLowerCase().includes(q)).slice(0, 40).map(g => ({ group: 'Partners', icon: 'fa-handshake', title: g.name, sub: g.am ? 'AM ' + g.am : '', go: 'Add client here', run: async () => { topCloseSearch(); await openGroup(g.id); openAddModal(); } }));
    if (TOP.sel >= TOP.results.length) TOP.sel = 0; topPaintResults(); };
  TOP.sel = 0;
  inp.addEventListener('input', () => { TOP.sel = 0; paint(); });
  inp.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); TOP.sel = Math.min(TOP.results.length - 1, TOP.sel + 1); topPaintResults(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); TOP.sel = Math.max(0, TOP.sel - 1); topPaintResults(); }
    else if (e.key === 'Enter') { e.preventDefault(); topPick(TOP.sel); }
    else if (e.key === 'Escape') { e.preventDefault(); topCloseSearch(); }
  });
  inp.focus(); paint();
}

// ── jobs ───────────────────────────────────────────────────────────────────
function topJobStart(label, clientId, clientName) { const id = ++TOP.seq; TOP.jobs[id] = { label, clientId, clientName, at: Date.now() }; topPaintJobs(); return id; }
function topJobEnd(id, ok) { const j = TOP.jobs[id]; delete TOP.jobs[id]; topPaintJobs(); if (j && ok === false) console.warn('job failed', j.label); }
function topPaintJobs() {
  const b = document.getElementById('top-job'); if (!b) return;
  const list = Object.values(TOP.jobs).sort((a, z) => a.at - z.at);
  if (!list.length) { b.classList.remove('on'); topJobsClose(); clearInterval(TOP.tick); TOP.tick = null; return; }
  const j = list[0];
  b.classList.add('on');
  b.innerHTML = `<i class="fa-solid fa-circle-notch fa-spin"></i><span>${esc(j.label)}${j.clientName ? ' for ' + esc(j.clientName) : ''}${list.length > 1 ? ` +${list.length - 1}` : ''}</span>`;
  b.title = list.map(x => x.label + (x.clientName ? ' for ' + x.clientName : '')).join('\n');
  if (!TOP.tick) TOP.tick = setInterval(() => { if (TOP.jobsOpen) topJobsPaintPop(); }, 5000);
  if (TOP.jobsOpen) topJobsPaintPop();
}
function topJobsToggle() { if (TOP.jobsOpen) topJobsClose(); else { TOP.jobsOpen = true; topJobsPaintPop(); setTimeout(() => document.addEventListener('click', topJobsAway), 0); } }
function topJobsAway(e) { const p = document.getElementById('top-jobs'); if (p && p.contains(e.target)) return; topJobsClose(); }
function topJobsClose() { TOP.jobsOpen = false; const p = document.getElementById('top-jobs'); if (p) p.remove(); document.removeEventListener('click', topJobsAway); }
function topJobsPaintPop() {
  const b = document.getElementById('top-job'); if (!b) return;
  let p = document.getElementById('top-jobs');
  if (!p) { p = document.createElement('div'); p.id = 'top-jobs'; p.className = 'top-pop'; document.body.appendChild(p); }
  const r = b.getBoundingClientRect(); p.style.left = Math.max(8, Math.min(window.innerWidth - 340, r.left)) + 'px';
  const list = Object.values(TOP.jobs).sort((a, z) => a.at - z.at);
  p.innerHTML = list.length ? list.map(j => `<div class="row"><i class="fa-solid fa-circle-notch fa-spin" style="color:#629AD0"></i><span style="flex:1"><b>${esc(j.label)}</b><small>${j.clientName ? esc(j.clientName) + ' · ' : ''}running ${topAgo(j.at)}</small></span>${j.clientId && (!activeClient || activeClient.id !== j.clientId) ? `<button class="top-btn" onclick="topJobsClose();topOpenClient('${esc(j.clientId)}')">Open client</button>` : ''}</div>`).join('') + '<div class="row" style="color:var(--s-mut);font-size:12px">These keep going if you open another page or client.</div>' : '<div class="row">Nothing running.</div>';
}
// wrap the long-running console actions so they show in the pill
function topTrack(name, label) {
  if (typeof window[name] !== 'function') return;
  const orig = window[name];
  window[name] = function () {
    const c = activeClient, id = topJobStart(label, c && c.id, c && (c.name || c.url));
    let out;
    try { out = orig.apply(this, arguments); } catch (e) { topJobEnd(id, false); throw e; }
    if (out && typeof out.then === 'function') return out.then(v => { topJobEnd(id, true); return v; }, e => { topJobEnd(id, false); throw e; });
    topJobEnd(id, true); return out;
  };
}

// ── live-site activity ─────────────────────────────────────────────────────
function topSeen() { try { return Number(localStorage.getItem('seop_bell_seen') || 0); } catch (_) { return 0; } }
function topMarkSeen() { try { localStorage.setItem('seop_bell_seen', String(Date.now())); } catch (_) {} }
function topMineOnly() { const who = (me && me.viewing) || me; return typeof dashTeamOf === 'function' && who && dashTeamOf(who) === 'seo'; }
async function topLoadActs(force) {
  if (!force && Date.now() - TOP.actsAt < 60000) return TOP.acts;
  if (typeof OFFLINE !== 'undefined' && OFFLINE) return [];
  await topLoadClients().catch(() => {});
  const since = new Date(Date.now() - 7 * 864e5).toISOString();
  const [ch, ps, ev] = await Promise.all([
    sb.from('plan_changes').select('id,client_id,deliverable_id,title,changed_at,from_due,to_due,from_month,to_month,site_result,undone_at').gte('changed_at', since).order('changed_at', { ascending: false }).limit(60),
    sb.from('site_pushes').select('id,client_id,pushed_at,ok,scheduled,published,applied,error').gte('pushed_at', since).order('pushed_at', { ascending: false }).limit(40),
    sb.from('wp_publish_events').select('id,client_id,title,url,published_at').gte('published_at', since).lte('published_at', new Date().toISOString()).order('published_at', { ascending: false }).limit(40),
  ]);
  const byId = {}; (TOP.clients || []).forEach(c => { byId[c.id] = c; });
  const who = (me && me.viewing) || me, mine = topMineOnly();
  const keep = cid => !mine || (byId[cid] && byId[cid].strategist_id === who.id);
  const name = cid => byId[cid] ? (byId[cid].name || byId[cid].url) : 'a client';
  const host = cid => byId[cid] ? topHost(byId[cid].url) : 'the site';
  const fmt = iso => iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Chicago' }) : '';
  const acts = [];
  (ch.data || []).filter(x => keep(x.client_id)).forEach(x => {
    const moved = x.to_due || x.to_month;
    const rejected = /^Topic rejected:/.test(x.title || '');
    acts.push({ id: 'c' + x.id, raw: x, at: x.changed_at, cid: x.client_id, cls: rejected ? '' : 'move', icon: rejected ? 'fa-ban' : 'fa-calendar',
      html: rejected ? `<b>${esc(name(x.client_id))}</b>: ${esc(x.title)}${x.site_result ? ` (${esc(String(x.site_result).replace(/^Rejected: /, ''))})` : ''}`
        : `Rescheduled <b>"${esc(x.title || 'an item')}"</b> for ${esc(name(x.client_id))}${moved ? `: ${x.from_due ? esc(fmt(x.from_due)) : 'Month ' + esc(x.from_month)} to ${x.to_due ? esc(fmt(x.to_due)) : 'Month ' + esc(x.to_month)}` : ''}.${x.site_result ? ' ' + esc(x.site_result) : ''}`,
      undo: !rejected && !x.undone_at && x.deliverable_id && (x.from_due || x.from_month), undone: !!x.undone_at });
  });
  (ps.data || []).filter(x => keep(x.client_id)).forEach(x => acts.push({ id: 'p' + x.id, at: x.pushed_at, cid: x.client_id, cls: x.ok ? 'ok' : 'bad', icon: x.ok ? 'fa-paper-plane' : 'fa-triangle-exclamation',
    html: x.ok ? `Sent to <b>${esc(host(x.client_id))}</b>: ${x.scheduled || 0} scheduled, ${x.published || 0} published now, ${x.applied || 0} changes applied.` : `Couldn't send to <b>${esc(host(x.client_id))}</b>: ${esc(String(x.error || 'unknown problem').slice(0, 120))}` }));
  (ev.data || []).filter(x => keep(x.client_id)).forEach(x => acts.push({ id: 'e' + x.id, at: x.published_at, cid: x.client_id, cls: 'ok', icon: 'fa-globe', url: x.url,
    html: `Went live on <b>${esc(host(x.client_id))}</b>: ${esc(x.title || 'a page')}` }));
  acts.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  TOP.acts = acts.slice(0, 80); TOP.actsAt = Date.now();
  topPaintBell();
  return TOP.acts;
}
function topPaintBell() { const b = document.getElementById('top-bell'); if (!b) return; const seen = topSeen(); b.classList.toggle('new', TOP.acts.some(a => Date.parse(a.at) > seen)); }
async function topDrawer() {
  if (TOP.drawer) { topDrawerClose(); return; }
  TOP.drawer = true; topJobsClose();
  const d = document.createElement('div'); d.id = 'top-drawer'; d.className = 'top-drawer'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Live-site activity');
  d.innerHTML = `<div class="hd"><h3>Live-site activity<small>${topMineOnly() ? 'Your clients' : 'All clients'} · last 7 days</small></h3><button class="top-btn" onclick="topLoadActs(true).then(topPaintDrawer)"><i class="fa-solid fa-rotate"></i></button><button class="top-btn" onclick="topDrawerClose()" aria-label="Close"><i class="fa-solid fa-xmark"></i></button></div><div class="ls" id="top-acts"><div class="top-act"><span></span><span><i class="fa-solid fa-circle-notch fa-spin"></i> Loading…</span></div></div>`;
  document.body.appendChild(d);
  setTimeout(() => document.addEventListener('mousedown', topDrawerAway), 0);
  TOP.seenBefore = topSeen();
  try { await topLoadActs(true); } catch (e) { const l = document.getElementById('top-acts'); if (l) l.innerHTML = `<div class="top-act"><span></span><span>Couldn't load: ${esc(e.message)}</span></div>`; return; }
  topPaintDrawer(); topMarkSeen(); topPaintBell();
}
function topDrawerAway(e) { const d = document.getElementById('top-drawer'), b = document.getElementById('top-bell'); if (d && !d.contains(e.target) && !(b && b.contains(e.target)) && !e.target.closest('.cal-toast')) topDrawerClose(); }
function topDrawerClose() { TOP.drawer = false; const d = document.getElementById('top-drawer'); if (d) d.remove(); document.removeEventListener('mousedown', topDrawerAway); }
function topPaintDrawer() {
  const l = document.getElementById('top-acts'); if (!l) return;
  const seen = TOP.seenBefore || 0;
  l.innerHTML = TOP.acts.length ? TOP.acts.map(a => `<div class="top-act ${a.cls || ''}${Date.parse(a.at) > seen ? ' new' : ''}"><span class="ic"><i class="fa-solid ${a.icon}"></i></span><div><div class="t">${a.html}</div>
      <div class="m"><span>${esc(topTime(a.at))}</span>${a.undo ? `<button class="top-btn" onclick="topUndo('${esc(a.id)}',this)">Undo</button>` : ''}${a.undone ? '<span>Undone</span>' : ''}${a.url ? `<a href="${esc(a.url)}" target="_blank" rel="noopener" style="color:var(--s-blue-text);font-weight:700;text-decoration:none">View</a>` : ''}${a.cid && (!activeClient || activeClient.id !== a.cid) ? `<button class="top-btn" onclick="topDrawerClose();topOpenClient('${esc(a.cid)}','${a.cls === 'move' ? 'calendar' : 'fixes'}')">Open client</button>` : ''}</div></div></div>`).join('')
    : '<div class="top-act"><span></span><span style="color:var(--s-mut)">Nothing changed on a client site in the last 7 days.</span></div>';
}
async function topUndo(aid, btn) {
  const a = TOP.acts.find(x => x.id === aid); if (!a || !a.raw || typeof calApplyMove !== 'function') return;
  if (btn) { btn.disabled = true; btn.textContent = 'Undoing…'; }
  const x = a.raw;
  const { data: d, error } = await sb.from('deliverables').select(typeof CAL_COLS !== 'undefined' ? CAL_COLS : '*').eq('id', x.deliverable_id).maybeSingle();
  if (error || !d) { showToast('That item is no longer in the plan', true); if (btn) btn.remove(); return; }
  if ((d.due_at || null) !== (x.to_due || null) && x.to_due && d.due_at && Math.abs(Date.parse(d.due_at) - Date.parse(x.to_due)) > 60000) {
    if (!confirm('This item has been moved again since. Put it back to ' + (x.from_due ? new Date(x.from_due).toLocaleDateString() : 'Month ' + x.from_month) + ' anyway?')) { if (btn) { btn.disabled = false; btn.textContent = 'Undo'; } return; }
  }
  const local = typeof calFind === 'function' && calFind(d.id);
  await calApplyMove(local || d, { due_at: x.from_due || null, month_offset: x.from_month || d.month_offset || 1 }, { undo: true });
  await sb.from('plan_changes').update({ undone_at: new Date().toISOString() }).eq('id', x.id);
  if (typeof ctPaint === 'function' && activeClient && activeClient.id === d.client_id) { try { ctPaint(); } catch (_) {} }
  await topLoadActs(true); topPaintDrawer();
}

// ── start ──────────────────────────────────────────────────────────────────
(function topInit() {
  if (window.SEOP_CLASSIC) return;
  topMount();
  [['generatePackage', 'Building the plan'], ['liveGenerateDrafts', 'Writing drafts'], ['autoFixFlagged', 'Fixing flagged drafts'], ['invokeGenFixes', 'Writing fixes'],
   ['rebuildReport', 'Rebuilding the report'], ['sfPushQuiet', 'Sending to the site'], ['sfPushGo', 'Sending to the site'], ['ctWriteTopic', 'Writing a draft'],
   ['redraftTopic', 'Redrafting'], ['suggestTopics', 'Suggesting topics'], ['pbApplyAll', 'Applying fixes'], ['rrRenew', 'Renewing the contract']].forEach(([n, l]) => topTrack(n, l));
  // the bell dot: check now and every 3 minutes while the tab is visible
  const tick = () => { if (document.visibilityState === 'visible' && typeof me !== 'undefined' && me && me.id && document.getElementById('v-app') && document.getElementById('v-app').style.display !== 'none') topLoadActs().catch(() => {}); };
  setTimeout(tick, 4000); TOP.poll = setInterval(tick, 180000);
})();
