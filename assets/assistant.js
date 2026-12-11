// ════════════════════════════════════════════════════════════
//  CALL COACH ASSISTANT (console V5.92.0)
//  An "Ask" tab in the Call Coach window: a chat helper that knows the
//  platform and can act in it. The model runs behind the `assistant` Edge
//  Function (any OpenAI-compatible endpoint, set in Team & access). Its
//  tools run HERE, as the signed-in person, through the same code the
//  buttons use, so permissions and side effects match (campaign seeding,
//  Advice Local keyword sync, the calendar's site re-scheduling).
//  Read tools run on their own; anything that changes data shows a card
//  and only runs when the person clicks Do it.
//  Also: the Call coach assistant settings card on Team & access.
// ════════════════════════════════════════════════════════════
const AS = { msgs: [], view: [], busy: false, wait: null };
const AS_WRITE = new Set(['create_client', 'update_client', 'set_keywords', 'add_tactic', 'move_item', 'rerun_audit']);
const AS_TAB = { setup: 1, plan: 2, write: 3, publish: 4, report: 5 };
const AS_PAGE = { home: 'home', calendar: 'calendar', partners: 'groups', team: 'team', reputation: 'reputation' };
const AS_ROLE = { strategist: 'strategist', account_manager: 'am', super_admin: 'admin' };
const AS_ROLE_LABEL = { strategist: 'SEO strategist', am: 'Account manager', admin: 'Super Admin' };

// ── small helpers ──────────────────────────────────────────
const asGroupName = id => ((typeof GROUPS !== 'undefined' && GROUPS) || []).find(g => g.id === id)?.name || '';
const asUserName = id => (id && typeof userById === 'function' && userById(id) && userById(id).name) || '';
const asDay = iso => iso ? new Date(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/Chicago' }) : '';
const asYmd = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '').trim()); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], 15) : null; };
const asCleanUrl = u => String(u || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
function asScrub(o, depth) {   // never hand keys or tokens to the model
  if (depth > 6 || o == null) return o;
  if (Array.isArray(o)) return o.slice(0, 60).map(x => asScrub(x, depth + 1));
  if (typeof o !== 'object') return typeof o === 'string' && o.length > 1500 ? o.slice(0, 1500) + '…' : o;
  const r = {};
  for (const [k, v] of Object.entries(o)) { if (/key|token|secret|pass|auth/i.test(k)) continue; r[k] = asScrub(v, (depth || 0) + 1); }
  return r;
}
function asKeywords(iv) {
  const out = [];
  for (let i = 1; i <= 40; i++) { const k = String((iv || {})['kw' + i] || '').trim(); if (k) out.push({ keyword: k, location: String((iv || {})['kwl' + i] || '').trim() }); }
  return out;
}
async function asEnsureClient(id) {
  if (typeof activeClient !== 'undefined' && activeClient && activeClient.id === id) return activeClient;
  const { data: row, error } = await sb.from('clients').select('id, partner_group_id').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!row) throw new Error('No client with that id (or you can\'t see it).');
  if (!activeGroup || activeGroup.id !== row.partner_group_id || !(groupClients || []).some(c => c.id === id)) await openGroup(row.partner_group_id);
  await openClient(id);
  if (!activeClient || activeClient.id !== id) throw new Error('Could not open that client.');
  return activeClient;
}
function asCtx() {
  const c = typeof activeClient !== 'undefined' && activeClient ? activeClient : null;
  const page = typeof coachCtx === 'function' ? coachCtx() : (typeof currentView !== 'undefined' ? currentView : '');
  const tips = typeof COACH_PAGES !== 'undefined' && COACH_PAGES[page] ? COACH_PAGES[page].title : '';
  return {
    page, page_title: tips,
    open_client: c && (page.startsWith('client:') || page === 'draft' || page === 'guide' || (typeof SF !== 'undefined' && SF.mode === 'intake'))
      ? { id: c.id, name: c.name, website: c.url, plan: typeof planLabel === 'function' ? planLabel(c.tier) : c.tier, partner_group: asGroupName(c.partner_group_id) } : null,
    open_partner_group: typeof activeGroup !== 'undefined' && activeGroup ? { id: activeGroup.id, name: activeGroup.name } : null,
    intake_open: typeof SF !== 'undefined' && SF.mode === 'intake',
    me: { name: me && me.name, role: AS_ROLE_LABEL[me && me.role] || (me && me.role) },
  };
}

// ── tools ──────────────────────────────────────────────────
const AS_TOOLS = {
  async find_clients(a) {
    const { data, error } = await sb.from('clients').select('id, name, url, tier, status, market, partner_group_id, strategist_id').order('name').limit(1000);
    if (error) throw new Error(error.message);
    const q = String(a.query || '').trim().toLowerCase(), g = String(a.partner_group || '').trim().toLowerCase();
    let rows = (data || []).filter(c => !q || String(c.name || '').toLowerCase().includes(q) || String(c.url || '').toLowerCase().includes(q));
    if (g) rows = rows.filter(c => c.partner_group_id === a.partner_group || asGroupName(c.partner_group_id).toLowerCase().includes(g));
    const lim = Math.min(50, Math.max(1, +a.limit || 20));
    return { total: rows.length, clients: rows.slice(0, lim).map(c => ({ id: c.id, name: c.name, website: c.url, partner_group: asGroupName(c.partner_group_id), plan: planLabel(c.tier), status: c.status, market: c.market, strategist: asUserName(c.strategist_id) || 'not assigned' })) };
  },
  async get_client(a) {
    const { data: c, error } = await sb.from('clients').select('id, name, url, market, tier, status, partner_group_id, strategist_id, engagement_start_date, contract_length_months, contract_is_evergreen, contract_end_on, addons, intake, setup, wp_connected, al_client_id, created_at').eq('id', a.client_id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!c) throw new Error('No client with that id (or you can\'t see it).');
    const iv = c.intake || {}, su = c.setup || {};
    const { data: dl } = await sb.from('deliverables').select('state, kind, month_offset').eq('client_id', c.id).limit(2000);
    const byState = {}; (dl || []).forEach(d => { byState[d.state] = (byState[d.state] || 0) + 1; });
    const site = (su.conn && su.conn.site) || {};
    return {
      id: c.id, name: c.name, website: c.url, market: c.market, plan: planLabel(c.tier), plan_code: c.tier, status: c.status,
      addons: c.addons || [], partner_group: asGroupName(c.partner_group_id), partner_group_id: c.partner_group_id,
      strategist: asUserName(c.strategist_id) || 'not assigned', strategist_id: c.strategist_id,
      start_date: c.engagement_start_date, contract: c.contract_is_evergreen ? 'evergreen' : `${c.contract_length_months || '?'} months`, contract_end: c.contract_end_on,
      current_month: typeof cycleOf === 'function' ? cycleOf(c) : null,
      website_platform: iv.site_platform || 'not recorded',
      website_connected: !!c.wp_connected, website_step_skipped: !!site.skipped, website_access_requested: !!site.requested_at,
      advice_local_linked: !!c.al_client_id, searches_to_win: asKeywords(iv),
      business_facts: { phone: iv.phone || '', street: iv.street || '', city: iv.city || '', state: iv.state || '', zip: iv.zip || '', hours: iv.hours ? 'set' : '', categories: iv.categories || '' },
      missing_basics: ['phone', 'street', 'city', 'state', 'zip'].filter(k => !iv[k]),
      handed_off: !!(su.handoff && (su.handoff.at || su.handoff.done_at)),
      plan_items_by_state: byState,
    };
  },
  async list_partner_groups() {
    if ((!GROUPS || !GROUPS.length) && typeof loadGroups === 'function') await loadGroups();
    return { partner_groups: (GROUPS || []).map(g => ({ id: g.id, name: g.name, account_manager: g.am || '' })) };
  },
  async list_people(a) {
    const want = a.role ? AS_ROLE[a.role] : null;
    return { people: (USERS || []).filter(u => !want || u.role === want).map(u => ({ id: u.id, name: u.name, role: AS_ROLE_LABEL[u.role] || u.role })) };
  },
  async get_plan(a) {
    let q = sb.from('deliverables').select('id, name, kind, engine, state, due_at, month_offset, extra, gbp_scheduled_at, topic_id').eq('client_id', a.client_id).order('due_at', { ascending: true, nullsFirst: false }).limit(400);
    if (a.month) q = q.eq('month_offset', +a.month);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    const T = typeof CAL_TYPES !== 'undefined' ? CAL_TYPES : {};
    return { items: (data || []).filter(d => d.state !== 'skipped').slice(0, 150).map(d => ({
      id: d.id, title: typeof calTitle === 'function' ? calTitle(d) : d.name, type: (T[d.kind] || T[d.engine] || [d.kind || d.engine])[0],
      month: d.month_offset || 1, due: asDay(d.due_at) || 'not scheduled', state: d.state === 'tray' ? 'removed (tray)' : d.state, extra: !!d.extra, gbp_marked_scheduled: !!d.gbp_scheduled_at })) };
  },
  async check_website(a) {
    const { data, error } = await sb.functions.invoke('publish-wp', { body: { client_id: a.client_id, check: true } });
    if (error) throw new Error(error.message || 'check failed');
    return asScrub(data || {}, 0);
  },
  async open_client(a) {
    const c = await asEnsureClient(a.client_id);
    if (a.tab && AS_TAB[a.tab] && typeof showPTab === 'function') showPTab(AS_TAB[a.tab]);
    return { ok: true, opened: c.name || c.url, tab: a.tab || 'default' };
  },
  async open_page(a) {
    const v = AS_PAGE[a.page]; if (!v) throw new Error('Unknown page');
    if (v === 'team' && me.role !== 'admin') throw new Error('Team & access is for Super Admins.');
    navigate(v); return { ok: true, page: a.page };
  },
  async create_client(a) {
    const gid = a.partner_group_id;
    if (!(GROUPS || []).some(g => g.id === gid)) throw new Error('Unknown partner group id. Use list_partner_groups.');
    const url = asCleanUrl(a.website); if (!url) throw new Error('A website is required.');
    const tier = ['starter', 'builder', 'pro'].includes(a.plan) ? a.plan : 'starter';
    const contract = ['3', '6', '12', 'evergreen'].includes(String(a.contract)) ? String(a.contract) : '6';
    await openGroup(gid);
    openAddModal();
    const md = document.getElementById('modal'); if (md) md.classList.remove('open');
    const set = (id, v) => { const el = document.getElementById(id); if (el) { if (el.type === 'checkbox') el.checked = !!v; else el.value = v; } };
    set('m-name', String(a.name || '').trim()); set('m-url', url); set('m-market', String(a.market || '').trim());
    set('m-tier', tier); set('m-addon-landing', tier !== 'pro' && !!a.landing_pages_addon);
    set('m-contract', contract);
    const cm = Math.max(0, parseInt(a.current_month || 0, 10) || 0);
    set('m-started', cm >= 2); set('m-startmonth', String(cm >= 2 ? cm : 2));
    set('m-startdate', a.start_date || ''); set('m-enddate', contract === 'evergreen' ? '' : (a.end_date || ''));
    const ss = document.getElementById('m-strat');
    if (ss) { const s = a.strategist_id || ''; if (s && !Array.from(ss.options).some(o => o.value === s)) ss.insertAdjacentHTML('beforeend', `<option value="${esc(s)}"></option>`); ss.value = s; }
    const before = new Set((groupClients || []).map(c => c.id));
    await saveClient();
    const made = (groupClients || []).find(c => !before.has(c.id));
    if (!made) { if (md) md.classList.remove('open'); throw new Error('The client was not created (see the message in the console).'); }
    return { ok: true, client_id: made.id, name: made.name, website: made.url, note: 'Campaign built; the package is generating' + (typeof SF !== 'undefined' && SF.mode === 'intake' ? ' and the intake is open.' : '.') };
  },
  async update_client(a) {
    const { data: c, error: e0 } = await sb.from('clients').select('id, name, url, market, strategist_id').eq('id', a.client_id).maybeSingle();
    if (e0) throw new Error(e0.message); if (!c) throw new Error('No client with that id.');
    const upd = {};
    if (a.name) upd.name = String(a.name).trim();
    if (a.website) upd.url = asCleanUrl(a.website);
    if (a.market) upd.market = String(a.market).trim();
    if (a.strategist_id && a.strategist_id !== c.strategist_id) {
      if (!(USERS || []).some(u => u.id === a.strategist_id)) throw new Error('Unknown strategist id. Use list_people.');
      Object.assign(upd, { strategist_id: a.strategist_id, assigned_by: me.id, assigned_at: new Date().toISOString() });
    }
    if (!Object.keys(upd).length) return { ok: true, changed: 'nothing' };
    const { error } = await sb.from('clients').update(upd).eq('id', c.id);
    if (error) throw new Error(error.message);
    const live = (groupClients || []).find(x => x.id === c.id); if (live) Object.assign(live, upd);
    if (activeClient && activeClient.id === c.id) Object.assign(activeClient, upd);
    if (upd.strategist_id && typeof reassignTrelloCard === 'function') try { reassignTrelloCard(live || Object.assign({}, c, upd), upd.strategist_id); } catch (_) {}
    try { if (typeof loadPage === 'function' && activeGroup) loadPage(); } catch (_) {}
    return { ok: true, changed: Object.keys(upd).filter(k => !/^assigned_/.test(k)) };
  },
  async set_keywords(a) {
    const { data: row, error: e0 } = await sb.from('clients').select('id, intake').eq('id', a.client_id).maybeSingle();
    if (e0) throw new Error(e0.message); if (!row) throw new Error('No client with that id.');
    const live = activeClient && activeClient.id === row.id ? activeClient : null;
    // a pending save of the form on screen wins over a stale copy
    if (live && typeof bfFlush === 'function' && typeof _bfTimer !== 'undefined' && _bfTimer) try { await bfFlush(); } catch (_) {}
    const iv = Object.assign({}, (live && live._intake) || row.intake || {});
    let list = asKeywords(iv);
    const norm = s => String(s || '').trim().toLowerCase();
    if (Array.isArray(a.replace_all)) list = a.replace_all.map(k => ({ keyword: String(k.keyword || '').trim(), location: String(k.location || '').trim() })).filter(k => k.keyword);
    if (Array.isArray(a.remove)) { const rm = new Set(a.remove.map(norm)); list = list.filter(k => !rm.has(norm(k.keyword))); }
    if (Array.isArray(a.add)) a.add.forEach(k => { const kw = String(k.keyword || '').trim(); if (kw && !list.some(x => norm(x.keyword) === norm(kw))) list.push({ keyword: kw, location: String(k.location || '').trim() }); });
    const dropped = list.length > 40 ? list.slice(40).map(k => k.keyword) : [];
    list = list.slice(0, 40);
    for (let i = 1; i <= 40; i++) { const k = list[i - 1]; iv['kw' + i] = k ? k.keyword : ''; iv['kwl' + i] = k ? k.location : ''; }
    const { error } = await sb.from('clients').update({ intake: iv }).eq('id', row.id);
    if (error) throw new Error(error.message);
    if (live) {
      live._intake = iv;
      try { if (typeof SF !== 'undefined' && SF.mode === 'intake' && typeof sfRenderIntake === 'function') sfRenderIntake(); } catch (_) {}
      try { if (document.getElementById('bizfacts') && typeof renderBizFacts === 'function') renderBizFacts(); } catch (_) {}
    }
    let al = null;
    try {
      const { data } = await sb.functions.invoke('advice-local', { body: { action: 'keywords', client_id: row.id } });
      al = data && data.skipped ? 'This client is not linked to Advice Local yet, so rank tracking was not changed.'
        : data ? `Advice Local rank tracking: ${(data.added || []).length} added, ${(data.removed || []).length} removed${data.warnings && data.warnings.length ? '. Warning: ' + data.warnings[0] : ''}.` : null;
      if (live && typeof kwSig === 'function') live._kwSigSynced = kwSig(iv);
    } catch (e) { al = 'Saved, but the Advice Local sync did not run: ' + String(e.message || e); }
    return { ok: true, searches_to_win: list, dropped_over_40: dropped, advice_local: al };
  },
  async add_tactic(a) {
    const c = await asEnsureClient(a.client_id);
    const at = a.date ? asYmd(a.date) : null;
    if (a.date && !at) throw new Error('Dates need to be YYYY-MM-DD.');
    const m = a.month ? +a.month : (typeof cycleOf === 'function' ? cycleOf(c) : 1);
    const saved = CAL.ctx; if (CAL.ctx && CAL.ctx.client && CAL.ctx.client.id !== c.id) CAL.ctx = null;
    let row = null;
    try { row = await calAddTactic(a.type, m, !!a.extra, at || undefined); } finally { if (CAL.ctx === null && saved) CAL.ctx = saved; }
    if (!row) throw new Error('It was not added (the message on screen says why).');
    return { ok: true, id: row.id, title: calTitle(row), month: row.month_offset, due: asDay(row.due_at), extra: !!row.extra };
  },
  async move_item(a) {
    await asEnsureClient(a.client_id);
    const day = asYmd(a.date); if (!day) throw new Error('Dates need to be YYYY-MM-DD.');
    const d = calFind(a.deliverable_id); if (!d) throw new Error('That tactic is not in this client\'s plan. Use get_plan for ids.');
    if (typeof calIsLive === 'function' && calIsLive(d)) throw new Error('That one is already live, so it can\'t be moved.');
    await calMoveToDay(d.id, day);
    const after = calFind(d.id) || d;
    return { ok: true, title: calTitle(after), due: asDay(after.due_at), month: after.month_offset };
  },
  async rerun_audit(a) {
    await asEnsureClient(a.client_id);
    if (typeof showPTab === 'function') showPTab(1);
    reRunAudit().catch(e => console.warn('re-audit', e));
    return { ok: true, note: 'The re-audit started. It takes a few minutes; the score and history update on the Set up tab when it finishes.' };
  },
};

// what a confirm card says
async function asDescribe(name, a) {
  const cn = async id => { if (activeClient && activeClient.id === id) return activeClient.name || activeClient.url; const { data } = await sb.from('clients').select('name, url').eq('id', id).maybeSingle(); return data ? (data.name || data.url) : 'this client'; };
  const kw = l => (l || []).map(k => k.keyword + (k.location ? ` (${k.location})` : '')).join(', ');
  if (name === 'create_client') return {
    title: 'Add a new client', lines: [
      ['Website', asCleanUrl(a.website)], ['Name', a.name || '(from the website)'], ['Partner', asGroupName(a.partner_group_id) || '?'],
      ['Market', a.market || ''], ['Plan', planLabel(a.plan || 'starter') + (a.landing_pages_addon && a.plan !== 'pro' ? ' + landing pages' : '')],
      ['Contract', String(a.contract || '6') === 'evergreen' ? 'Evergreen' : `${a.contract || 6} months`],
      ['Started', a.start_date ? `${a.start_date}${a.end_date ? ' to ' + a.end_date : ''}` : (a.current_month >= 2 ? `already in month ${a.current_month}` : 'starts now')],
      ['Strategist', asUserName(a.strategist_id) || 'assign later']].filter(x => x[1]) };
  if (name === 'update_client') return { title: 'Change ' + await cn(a.client_id), lines: [['Name', a.name], ['Website', a.website && asCleanUrl(a.website)], ['Market', a.market], ['Strategist', a.strategist_id && asUserName(a.strategist_id)]].filter(x => x[1]) };
  if (name === 'set_keywords') return { title: 'Update the searches to win for ' + await cn(a.client_id), lines: [['Replace with', kw(a.replace_all)], ['Add', kw(a.add)], ['Remove', (a.remove || []).join(', ')], ['Also', 'Syncs to Advice Local rank tracking']].filter(x => x[1]) };
  if (name === 'add_tactic') return { title: `Add a ${(CAL_TYPES[a.type] || ['tactic'])[0].toLowerCase()} for ${await cn(a.client_id)}`, lines: [['When', a.date ? asDay(new Date(asYmd(a.date) || Date.now()).toISOString()) : (a.month ? `Month ${a.month}` : 'this month')], ['Counts as', a.extra ? 'an Extra, on top of the contract' : 'part of the contract']] };
  if (name === 'move_item') return { title: 'Move a tactic for ' + await cn(a.client_id), lines: [['To', asDay(new Date(asYmd(a.date) || Date.now()).toISOString())]] };
  if (name === 'rerun_audit') return { title: 'Re-run the audit for ' + await cn(a.client_id), lines: [['What it does', 'Re-measures and re-scores the live site. The package is not touched.']] };
  return { title: name, lines: [] };
}

// ── the conversation loop ──────────────────────────────────
async function asSend(text) {
  text = String(text || '').trim(); if (!text || AS.busy) return;
  AS.msgs.push({ role: 'user', content: text }); AS.view.push({ k: 'user', t: text });
  AS.busy = true; asPaint();
  try {
    for (let turn = 0; turn < 8; turn++) {
      const r = await fnInvoke('assistant', { action: 'chat', messages: AS.msgs, context: asCtx() });
      const calls = r.tool_calls || [];
      AS.msgs.push(calls.length ? { role: 'assistant', content: r.content || '', tool_calls: calls } : { role: 'assistant', content: r.content || '' });
      if (r.content) { AS.view.push({ k: 'bot', t: r.content }); asPaint(); }
      if (!calls.length) { if (!r.content) AS.view.push({ k: 'bot', t: 'Done.' }); break; }
      for (const call of calls) {
        const name = call.function.name; let args = {};
        try { args = JSON.parse(call.function.arguments || '{}') || {}; } catch (_) { args = {}; }
        let result;
        if (AS_WRITE.has(name)) {
          const card = Object.assign({ k: 'act', name, state: 'ask' }, await asDescribe(name, args).catch(() => ({ title: name, lines: [] })));
          AS.view.push(card);
          const ok = await new Promise(res => { AS.wait = { card, res }; asPaint(); });
          AS.wait = null;
          if (!ok) { card.state = 'no'; asPaint(); result = { cancelled: true, note: 'The person chose not to do this. Do not try again unless they ask.' }; }
          else {
            card.state = 'run'; asPaint();
            try { result = await AS_TOOLS[name](args); card.state = 'done'; card.note = result && result.note; }
            catch (e) { result = { error: String(e.message || e) }; card.state = 'fail'; card.note = result.error; }
            asPaint();
          }
        } else {
          AS.view.push({ k: 'look', t: asLookLabel(name, args) }); asPaint();
          try { result = AS_TOOLS[name] ? await AS_TOOLS[name](args) : { error: 'unknown tool' }; }
          catch (e) { result = { error: String(e.message || e) }; }
        }
        AS.msgs.push({ role: 'tool', tool_call_id: call.id, name, content: JSON.stringify(result == null ? { ok: true } : result).slice(0, 12000) });
      }
    }
  } catch (e) {
    AS.view.push({ k: 'err', t: String(e.message || e) });
  }
  AS.busy = false; asPaint();
}
function asLookLabel(name, a) {
  return ({ find_clients: 'Looking up clients', get_client: 'Reading the client', list_partner_groups: 'Checking partner groups', list_people: 'Checking the team',
    get_plan: 'Reading the plan', check_website: 'Checking the website connection', open_client: 'Opening the client', open_page: 'Opening the page' })[name] || 'Working';
}
function asReset() { if (AS.busy) return; AS.msgs = []; AS.view = []; asPaint(); }

// ── coach window: Tips | Ask ───────────────────────────────
const AS_CSS = `
  #as-tabs{position:fixed;top:9px;right:10px;z-index:6;display:flex;gap:2px;background:rgba(255,255,255,.14);border-radius:99px;padding:3px}
  #as-tabs button{border:0;background:transparent;color:#DCE7F2;font:inherit;font-size:12px;font-weight:700;padding:5px 11px;border-radius:99px;cursor:pointer;display:inline-flex;gap:6px;align-items:center}
  #as-tabs button.on{background:#fff;color:#2C4863}
  #as-root .msgs{padding:12px 14px 150px}
  .as-u{margin:0 0 10px auto;max-width:85%;width:fit-content;background:#629AD0;color:#fff;border-radius:14px 14px 4px 14px;padding:8px 12px;white-space:pre-wrap;word-wrap:break-word}
  .as-b{margin:0 auto 10px 0;max-width:92%;background:#fff;border:1px solid #E3E6EA;border-radius:14px 14px 14px 4px;padding:9px 12px;word-wrap:break-word}
  .as-b p{margin:0 0 6px} .as-b p:last-child{margin:0} .as-b ul,.as-b ol{margin:4px 0 6px;padding-left:20px} .as-b code{background:#F1F4F7;border-radius:5px;padding:0 4px;font-size:12.5px}
  .as-l{font-size:12px;color:#6B7280;margin:0 0 8px 4px;display:flex;gap:6px;align-items:center}
  .as-e{background:#FDECEC;border:1px solid #F5B5B5;color:#9B1C1C;border-radius:12px;padding:8px 12px;margin:0 0 10px;font-size:13px}
  .as-a{background:#fff;border:1.5px solid #C9DDF1;border-radius:14px;padding:11px 13px;margin:0 0 10px}
  .as-a h3{margin:0 0 6px;font-size:13.5px;font-weight:800;display:flex;gap:7px;align-items:center;color:#1B3145}
  .as-a dl{margin:0;display:grid;grid-template-columns:auto 1fr;gap:3px 10px;font-size:13px} .as-a dt{color:#6B7280} .as-a dd{margin:0;font-weight:600;color:#1F2933;word-break:break-word}
  .as-a .row{display:flex;gap:8px;margin-top:10px}
  .as-a .row button{border:0;border-radius:99px;padding:8px 14px;font:inherit;font-weight:700;font-size:13px;cursor:pointer;background:#629AD0;color:#fff;display:inline-flex;gap:7px;align-items:center}
  .as-a .row button.g{background:#EEF1F4;color:#1F2933}
  .as-a .st{margin-top:8px;font-size:12.5px;font-weight:700;display:flex;gap:6px;align-items:center}
  .as-a.done{border-color:#A2D29C} .as-a.done .st{color:#2E7D32} .as-a.fail{border-color:#F5B5B5} .as-a.fail .st{color:#9B1C1C} .as-a.no{opacity:.7} .as-a.no .st{color:#6B7280}
  .as-empty{color:#51708D;font-size:13.5px;padding:6px 2px 10px}
  .as-empty b{display:block;color:#1F2933;font-size:14.5px;margin-bottom:4px}
  .as-sug{display:flex;flex-direction:column;gap:6px;margin-top:10px}
  .as-sug button{text-align:left;border:1px solid #D7E3EF;background:#fff;border-radius:12px;padding:8px 11px;font:inherit;font-size:13px;color:#1B3145;cursor:pointer}
  .as-sug button:hover{border-color:#629AD0}
  .as-in{position:fixed;left:0;right:0;bottom:0;background:#fff;border-top:1px solid #E3E6EA;padding:10px 12px;display:flex;gap:8px;align-items:flex-end}
  .as-in textarea{flex:1;min-height:42px;max-height:140px;resize:none;border:1px solid #D8DDE3;border-radius:12px;padding:9px 11px;font:inherit;font-size:14px;color:#1F2933}
  .as-in textarea:focus{outline:none;border-color:#629AD0;box-shadow:0 0 0 3px rgba(98,154,208,.2)}
  .as-in button{border:0;border-radius:99px;width:42px;height:42px;flex:0 0 42px;background:#629AD0;color:#fff;font-size:15px;cursor:pointer}
  .as-in button:disabled{opacity:.45;cursor:default}
  .as-in .clr{background:#EEF1F4;color:#51708D}
  .as-dots{display:inline-flex;gap:4px} .as-dots i{width:6px;height:6px;border-radius:50%;background:#9DB3C8;animation:asb 1s infinite ease-in-out} .as-dots i:nth-child(2){animation-delay:.15s} .as-dots i:nth-child(3){animation-delay:.3s}
  @keyframes asb{0%,80%,100%{opacity:.3;transform:translateY(0)}40%{opacity:1;transform:translateY(-3px)}}`;
function asMd(s) {
  const inl = t => t.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*\w])\*([^*\n]+?)\*(?![*\w])/g, '$1<i>$2</i>').replace(/`([^`]+)`/g, '<code>$1</code>');
  const lines = esc(String(s || '')).split('\n');
  let html = '', list = null;
  const close = () => { if (list) { html += `</${list}>`; list = null; } };
  for (const ln of lines) {
    const ul = /^\s*[-*•]\s+(.*)$/.exec(ln), ol = /^\s*\d+[.)]\s+(.*)$/.exec(ln);
    if (ul || ol) { const t = ul ? 'ul' : 'ol'; if (list !== t) { close(); html += `<${t}>`; list = t; } html += `<li>${inl((ul || ol)[1])}</li>`; }
    else { close(); if (ln.trim()) html += `<p>${inl(ln)}</p>`; }
  }
  close(); return html;
}
function asCss(d) { if (!d.getElementById('as-css')) { const st = d.createElement('style'); st.id = 'as-css'; st.textContent = AS_CSS; d.head.appendChild(st); } }
function asTabs(d) {
  let t = d.getElementById('as-tabs');
  if (!t) {
    t = d.createElement('div'); t.id = 'as-tabs';
    t.innerHTML = '<button data-t="tips"><i class="fa-solid fa-lightbulb"></i> Tips</button><button data-t="ask"><i class="fa-solid fa-wand-magic-sparkles"></i> Ask</button>';
    t.addEventListener('click', e => { const b = e.target.closest('button[data-t]'); if (!b) return; asSetTab(b.dataset.t); });
    d.body.appendChild(t);
  }
  t.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.t === (SF.coachTab || 'tips')));
}
function asSetTab(tab) {
  const w = SF.coachWin; if (!w || w.closed) return;
  if ((SF.coachTab || 'tips') === tab) return;
  SF.coachTab = tab;
  w.document.body.innerHTML = '';   // each side rebuilds its own frame
  SF.coachKey = null; SF.coachPageKey = null;
  sfRenderCoach();
  if (tab === 'ask') setTimeout(() => { try { w.document.getElementById('as-q').focus(); } catch (_) {} }, 30);
}
function asRenderAsk() {
  const w = SF.coachWin; if (!w || w.closed) return;
  const d = w.document;
  if (!d.getElementById('as-root')) {
    d.body.innerHTML = `<div id="as-root"><div class="h" id="as-h"></div><div class="msgs" id="as-msgs"></div>
      <div class="as-in"><button class="clr" id="as-clr" title="Start over"><i class="fa-solid fa-rotate-left"></i></button><textarea id="as-q" rows="1" placeholder="Ask, or tell it what to do"></textarea><button id="as-go" title="Send"><i class="fa-solid fa-paper-plane"></i></button></div></div>`;
    const q = d.getElementById('as-q');
    const go = () => { const v = q.value; if (!v.trim() || AS.busy) return; q.value = ''; q.style.height = ''; asSend(v); };
    d.getElementById('as-go').addEventListener('click', go);
    d.getElementById('as-clr').addEventListener('click', () => asReset());
    q.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(); } });
    q.addEventListener('input', () => { q.style.height = 'auto'; q.style.height = Math.min(140, q.scrollHeight) + 'px'; });
    d.getElementById('as-msgs').addEventListener('click', e => {
      const b = e.target.closest('[data-as]'); if (!b) return;
      if (b.dataset.as === 'yes' || b.dataset.as === 'no') { if (AS.wait) AS.wait.res(b.dataset.as === 'yes'); }
      else if (b.dataset.as === 'sug') asSend(b.textContent);
    });
  }
  const c = typeof activeClient !== 'undefined' && activeClient && (asCtx().open_client) ? activeClient : null;
  d.getElementById('as-h').innerHTML = `<span class="tag"><i class="fa-solid fa-wand-magic-sparkles"></i> Assistant · only you see this</span>${c ? `<div class="cl">${esc(c.name || c.url || '')}</div>` : ''}
    <div class="sec">Ask how anything works, or tell it what to do</div>`;
  asTabs(d);
  asPaint();
}
function asPaint() {
  const w = SF.coachWin; if (!w || w.closed || SF.coachTab !== 'ask') return;
  const d = w.document, box = d.getElementById('as-msgs'); if (!box) return;
  const icon = { ask: 'fa-hand-pointer', run: 'fa-circle-notch fa-spin', done: 'fa-circle-check', fail: 'fa-triangle-exclamation', no: 'fa-ban' };
  const stText = c => ({ run: 'Working on it…', done: 'Done' + (c.note ? '. ' + c.note : ''), fail: 'Did not work: ' + (c.note || ''), no: 'Cancelled' })[c.state] || '';
  const c = asCtx().open_client;
  const sugs = c ? [`What's still missing for ${c.name || c.website}?`, 'Update the searches to win', 'Is the website connected? If not, why?', 'Add an extra blog this month']
    : ['Add a new client', 'Which of my clients are missing a strategist?', 'How do I connect a Fourge site?', 'How do GBP posts get scheduled?'];
  const body = AS.view.map(v => {
    if (v.k === 'user') return `<div class="as-u">${esc(v.t)}</div>`;
    if (v.k === 'bot') return `<div class="as-b">${asMd(v.t)}</div>`;
    if (v.k === 'look') return `<div class="as-l"><i class="fa-solid fa-magnifying-glass"></i> ${esc(v.t)}</div>`;
    if (v.k === 'err') return `<div class="as-e"><i class="fa-solid fa-triangle-exclamation"></i> ${esc(v.t)}</div>`;
    if (v.k === 'act') return `<div class="as-a ${v.state}"><h3><i class="fa-solid fa-pen-to-square"></i> ${esc(v.title)}</h3>
      ${v.lines && v.lines.length ? `<dl>${v.lines.map(l => `<dt>${esc(l[0])}</dt><dd>${esc(l[1])}</dd>`).join('')}</dl>` : ''}
      ${v.state === 'ask' ? '<div class="row"><button data-as="yes"><i class="fa-solid fa-check"></i> Do it</button><button class="g" data-as="no">Cancel</button></div>'
        : `<div class="st"><i class="fa-solid ${icon[v.state] || ''}"></i> ${esc(stText(v))}</div>`}</div>`;
    return '';
  }).join('');
  const empty = !AS.view.length ? `<div class="as-empty"><b>How can I help?</b>I know how the console works and can do things for you, like add a client, update the searches to win, add a tactic or move a date. I always check with you before changing anything.
      <div class="as-sug">${sugs.map(s => `<button data-as="sug">${esc(s)}</button>`).join('')}</div></div>` : '';
  box.innerHTML = empty + body + (AS.busy && !AS.wait ? '<div class="as-l"><span class="as-dots"><i></i><i></i><i></i></span></div>' : '');
  const go = d.getElementById('as-go'); if (go) go.disabled = AS.busy;
  try { w.scrollTo(0, d.body.scrollHeight); } catch (_) {}
}
(function () {
  if (typeof sfRenderCoach !== 'function') return;
  const _render = sfRenderCoach;
  window.sfRenderCoach = sfRenderCoach = function () {
    const w = SF.coachWin;
    if (!w || w.closed) return _render.apply(this, arguments);
    asCss(w.document);
    if (SF.coachTab === 'ask') { asRenderAsk(); return; }
    if (w.document.getElementById('as-root')) w.document.body.innerHTML = '';
    const r = _render.apply(this, arguments);
    asTabs(w.document);
    return r;
  };
})();

// ── Team & access: Call coach assistant settings (Super Admins) ──────────
async function asLoadSettings() {
  const el = document.getElementById('assistant-settings'); if (!el) return;
  if (!me || me.role !== 'admin') { el.innerHTML = '<div class="wmeta">Super Admins only.</div>'; return; }
  try { asPaintSettings(await fnInvoke('assistant', { action: 'settings_get' })); }
  catch (e) { el.innerHTML = `<div class="wmeta" style="color:#c0392b">Could not load the assistant settings: ${esc(String(e.message || e))}</div>`; }
}
function asPaintSettings(s, status) {
  const el = document.getElementById('assistant-settings'); if (!el) return;
  el.innerHTML = `<div class="as-set">
      <label class="as-f"><span>Endpoint URL</span><input id="as-url" type="url" value="${esc(s.url || '')}" placeholder="https://ask.example.com/v1/chat/completions" spellcheck="false" autocomplete="off"></label>
      <label class="as-f"><span>API key</span><input id="as-key" type="password" value="" placeholder="${s.has_key ? 'Key saved on server. Paste a new one to replace it.' : 'Paste the API key'}" autocomplete="new-password" spellcheck="false"></label>
      <label class="as-f"><span>Model</span><input id="as-model" type="text" value="${esc(s.model || '')}" placeholder="ai" spellcheck="false" autocomplete="off"></label>
      <div class="as-acts">
        <button class="ds-save" id="as-save" onclick="asSaveSettings()">Save</button>
        <button class="tbtn" id="as-test" onclick="asTestSettings()"${s.has_key && s.url ? '' : ' disabled'}>Test connection</button>
        <span class="key-chip ${s.has_key ? 'ok' : 'off'}">${s.has_key ? '<i class="fa-solid fa-lock"></i> Key saved on server' : 'No key yet'}</span>
      </div>
      <div class="wmeta" id="as-status">${status || ''}</div></div>`;
  ensureAsSetCss();
}
function ensureAsSetCss() {
  if (document.getElementById('as-set-css')) return;
  const st = document.createElement('style'); st.id = 'as-set-css';
  st.textContent = `.as-set{display:grid;gap:12px;max-width:640px}
    .as-f{display:grid;gap:5px} .as-f span{font-size:12px;font-weight:700;color:var(--ink,#1F2933)}
    .as-f input{border:1px solid var(--line,#D8DDE3)!important;border-radius:10px;padding:9px 11px;font:inherit;font-size:14px;background:#fff;color:#1F2933;width:100%;box-sizing:border-box}
    .as-f input:focus{outline:none;border-color:#629AD0!important;box-shadow:0 0 0 3px rgba(98,154,208,.18)}
    .as-acts{display:flex;gap:10px;align-items:center;flex-wrap:wrap}`;
  document.head.appendChild(st);
}
async function asSaveSettings() {
  const b = document.getElementById('as-save'); if (b) { b.disabled = true; b.textContent = 'Saving…'; }
  const keyEl = document.getElementById('as-key');
  try {
    const s = await fnInvoke('assistant', { action: 'settings_save', url: document.getElementById('as-url').value, model: document.getElementById('as-model').value, api_key: keyEl ? keyEl.value : '' });
    if (keyEl) keyEl.value = '';
    asPaintSettings(s, '<span style="color:#2e9d5b;font-weight:700"><i class="fa-solid fa-check"></i> Saved.</span> Use Test connection to check it.');
  } catch (e) {
    const st = document.getElementById('as-status'); if (st) st.innerHTML = `<span style="color:#c0392b;font-weight:700">${esc(String(e.message || e))}</span>`;
    if (b) { b.disabled = false; b.textContent = 'Save'; }
  }
}
async function asTestSettings() {
  const b = document.getElementById('as-test'), st = document.getElementById('as-status');
  if (b) { b.disabled = true; b.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Testing…'; }
  try {
    const r = await fnInvoke('assistant', { action: 'test' });
    if (st) st.innerHTML = `<span style="color:#2e9d5b;font-weight:700"><i class="fa-solid fa-circle-check"></i> Connected</span> in ${(r.ms / 1000).toFixed(1)}s. ` +
      (r.tools === 'native' ? 'Tool calling works, so the assistant can take actions.' : 'This endpoint has no tool calling, so the assistant uses a text fallback to take actions. It works, but a model with tool calling is more reliable.');
  } catch (e) { if (st) st.innerHTML = `<span style="color:#c0392b;font-weight:700"><i class="fa-solid fa-triangle-exclamation"></i> ${esc(String(e.message || e))}</span>`; }
  if (b) { b.disabled = false; b.textContent = 'Test connection'; }
}
(function () {
  if (typeof loadKeys !== 'function') return;
  const _lk = loadKeys;
  window.loadKeys = loadKeys = function () { const r = _lk.apply(this, arguments); asLoadSettings(); return r; };
})();
