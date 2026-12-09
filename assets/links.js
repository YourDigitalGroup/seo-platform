// ════════════════════════════════════════════════════════════
//  LINKS (console V5.80.0)
//  The address bar always points at where you are, so any page can be
//  shared with the team: copy it from the browser, or use Copy link in the
//  top bar, on a calendar item, or in the draft editor. Opening a link signs
//  in as usual and lands on the same place.
//    ?view=clients|calendar|admin|groups|reputation   a page
//    ?view=team&tab=people|connections|emails|keys     Team & access tab
//    ?group=<id>                                       a partner's page
//    ?client=<id>&go=setup|calendar|content|publish|report|all
//    ?client=<id>&topic=<topic id>                     a draft, opened
//    ?client=<id>&go=calendar&item=<deliverable id>    a calendar item, opened
// ════════════════════════════════════════════════════════════
(function () {
  const LK = { item: null };
  const TAB_GO = { 1: 'setup', 2: 'calendar', 3: 'content', 4: 'publish', 5: 'report', all: 'all' };
  const uuid = v => /^[0-9a-f-]{36}$/i.test(String(v || ''));

  // links that index.html's own reader doesn't know: pages, partners, items
  try {
    const q = new URLSearchParams(location.search);
    if (typeof DEEP !== 'undefined') {
      if (DEEP && q.get('item') && uuid(q.get('item'))) DEEP.item = q.get('item');
      if (!DEEP && uuid(q.get('group'))) DEEP = { group: q.get('group') };
      else if (!DEEP && /^(clients|calendar|admin|groups|team|reputation)$/.test(q.get('view') || '')) DEEP = { view: q.get('view'), tab: q.get('tab') || '' };
    }
  } catch (_) {}

  function params() {
    const q = new URLSearchParams();
    const v = typeof currentView !== 'undefined' ? currentView : '';
    if (v === 'package' && typeof activeClient !== 'undefined' && activeClient) {
      q.set('client', activeClient.id);
      const go = TAB_GO[typeof _ptab !== 'undefined' ? _ptab : 1];
      if (go && go !== 'setup') q.set('go', go);
      const di = typeof _draftIdx !== 'undefined' ? _draftIdx : null;
      const t = di != null && typeof PK !== 'undefined' && PK.topics ? PK.topics[di] : null;
      if (t && t._id && document.getElementById('draft-modal')?.classList.contains('open')) q.set('topic', t._id);
      else if (LK.item && go === 'calendar') q.set('item', LK.item);
    } else if (v === 'group' && typeof activeGroup !== 'undefined' && activeGroup) q.set('group', activeGroup.id);
    else if (v === 'team') { q.set('view', 'team'); const tab = typeof AP !== 'undefined' && AP.tab; if (tab && tab !== 'people') q.set('tab', tab); }
    else if (v && v !== 'login' && v !== 'home') q.set('view', v);
    return q;
  }
  function sync() {
    if (typeof DEEP !== 'undefined' && DEEP) return;          // a link is still being opened
    if (typeof currentView === 'undefined' || currentView === 'login') return;
    try {
      const q = params(), url = location.pathname + (q.toString() ? '?' + q : '');
      if (url !== location.pathname + location.search) history.replaceState(null, '', url);
    } catch (_) {}
  }
  window.linkSync = sync;
  window.linkTo = p => location.origin + location.pathname + '?' + new URLSearchParams(p);
  window.linkCopy = async function (url, what) {
    if (!url) { sync(); url = location.href; }
    try { await navigator.clipboard.writeText(url); }
    catch (_) { const t = document.createElement('textarea'); t.value = url; t.style.position = 'fixed'; t.style.opacity = '0'; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); } catch (__) {} t.remove(); }
    if (typeof showToast === 'function') showToast((what || 'Link') + ' copied. Anyone on the team can open it.');
  };
  window.linkSetItem = id => { LK.item = id || null; sync(); };

  // keep the address bar in step with every move
  const after = name => {
    const f = window[name]; if (typeof f !== 'function') return;
    window[name] = function () {
      if (name === 'navigate' || name === 'openClient' || name === 'showPTab') LK.item = null;
      const r = f.apply(this, arguments);
      if (r && typeof r.then === 'function') r.then(() => sync(), () => {}); else sync();
      return r;
    };
  };
  ['navigate', 'openGroup', 'openClient', 'showPTab', 'openDraft', 'closeDraft', 'apTab'].forEach(after);

  // pages, partners and items: open them once signed in
  if (typeof openDeep === 'function') {
    const _open = openDeep;
    window.openDeep = openDeep = async function () {
      const d = DEEP;
      if (d && d.group) {
        DEEP = null;
        if ((typeof GROUPS !== 'undefined' ? GROUPS : []).some(g => g.id === d.group)) await openGroup(d.group);
        else { navigate('groups'); if (typeof showToast === 'function') showToast('That partner could not be opened', true); }
        sync(); return;
      }
      if (d && d.view) {
        DEEP = null;
        navigate(d.view === 'admin' || d.view === 'team' ? d.view : d.view);
        if (d.view === 'team' && d.tab && typeof apTab === 'function') setTimeout(() => apTab(d.tab), 50);
        sync(); return;
      }
      const item = d && d.item;
      const r = await _open.apply(this, arguments);
      if (item) linkOpenItem(item);
      return r;
    };
  }
  // open a calendar item's details once the client's calendar has drawn
  window.linkOpenItem = function (id, tries) {
    tries = tries || 0;
    const el = document.querySelector(`#cal-client [data-id="${CSS.escape(id)}"]`);
    if (el && typeof calOpen === 'function') { if (typeof _ptab !== 'undefined' && _ptab !== 2 && _ptab !== 'all' && typeof showPTab === 'function') showPTab(2); el.scrollIntoView({ block: 'center', behavior: 'smooth' }); setTimeout(() => calOpen(id, el), 350); LK.item = id; sync(); return; }
    if (tries === 0 && typeof showPTab === 'function') { showPTab(2); if (typeof CAL !== 'undefined') CAL.view = 'months'; if (typeof calRenderClient === 'function') calRenderClient(); }
    if (tries < 20) setTimeout(() => linkOpenItem(id, tries + 1), 300);
    else if (typeof showToast === 'function') showToast('That calendar item is no longer in the plan', true);
  };

  // Copy link: top bar and the draft editor
  function mount() {
    if (!document.getElementById('top-link')) {
      const bell = document.getElementById('top-bell');
      if (bell && bell.parentNode) {
        const b = document.createElement('button'); b.id = 'top-link'; b.className = 'iconbtn'; b.type = 'button';
        b.title = 'Copy a link to this page'; b.setAttribute('aria-label', 'Copy a link to this page');
        b.innerHTML = '<i class="fa-solid fa-link"></i>'; b.onclick = () => linkCopy(null, 'Link to this page');
        bell.parentNode.insertBefore(b, bell);
      }
    }
    const head = document.querySelector('#draft-modal .dm-head');
    if (head && !document.getElementById('dm-link')) {
      const b = document.createElement('button'); b.id = 'dm-link'; b.type = 'button'; b.className = 'tbtn';
      b.style.cssText = 'margin-left:auto;margin-right:8px;display:inline-flex;gap:6px;align-items:center;white-space:nowrap';
      b.innerHTML = '<i class="fa-solid fa-link"></i> Copy link';
      b.onclick = () => linkCopy(null, 'Link to this draft');
      const x = head.querySelector('.xbtn,button:last-child');
      if (x && x.parentNode === head) head.insertBefore(b, x); else head.appendChild(b);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
  setTimeout(mount, 1500);
})();
