// ════════════════════════════════════════════════════════════
//  FOURGE SITES (console V5.108.0)
//  A client's Fourge site connects to the platform by itself, by its address:
//  nobody copies a key. From then on the fourge-link function keeps the two in
//  step: the words, dates and approvals of a piece can be changed here or in the
//  site's own admin (SEO > SEO Package), and the other side has them.
//  In the console that takes three things:
//    • Connect now, on the client's Set up tab. A new client is asked right
//      away, quietly; an hourly job asks again until the site is there.
//    • The draft editor knows about edits made in Fourge: it opens with the
//      newest text and says who changed it there, and it doesn't save or approve
//      over a change that came in while the draft was open without asking.
//    • Text that came from the site isn't shown as "edits not sent yet"
//      (ctLoadExtra marks those drafts; pbEditedAt and pbContentState use it).
//  Uses the console's globals: sb, PK, CS, activeClient, groupClients, esc,
//  showToast, dmLoad, dmGetFull, calConfirm.
// ════════════════════════════════════════════════════════════
const FL = { base: null };   // base: the open draft's text as it was last read from or saved to the database
const flIs = c => !!c && String((c._intake || {}).site_platform || '').toLowerCase() === 'fourge';
const flOn = c => flIs(c) && !!c.wp_api_key;
const flTwoWay = wp => !!wp && !csOlder(wp.version, '1.14.192');   // the first Fourge that sends its own edits here
const flSame = (a, b) => String(a || '').replace(/\s+/g, ' ').trim() === String(b || '').replace(/\s+/g, ' ').trim();
const flWhen = iso => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// ── connecting ─────────────────────────────────────────────────────────────
// Ask the client's site to connect: { connected, reason, message }.
async function flConnect(c) {
  let r;
  try {
    const { data, error } = await sb.functions.invoke('fourge-link', { body: { action: 'connect', client_id: c.id } });
    if (error) { let m = error.message || ''; try { m = (await error.context.json()).error || m; } catch (_) {} throw new Error(/failed to send|not found|404/i.test(m) ? 'The fourge-link function isn\'t deployed yet.' : m); }
    r = data || {};
  } catch (e) { r = { connected: false, reason: 'error', message: String((e && e.message) || e) }; }
  if (r.connected) {
    const { data: u } = await sb.from('clients').select('wp_api_key,wp_connected').eq('id', c.id).maybeSingle();
    const same = [c, (typeof groupClients !== 'undefined' && groupClients || []).find(x => x.id === c.id), typeof activeClient !== 'undefined' && activeClient && activeClient.id === c.id ? activeClient : null];
    if (u) same.filter(Boolean).forEach(x => { x.wp_api_key = u.wp_api_key; x.wp = !!u.wp_connected; x._intake = { ...(x._intake || {}), site_platform: 'fourge' }; });
  }
  return r;
}
async function flConnectNow() {
  const c = activeClient; if (!c || CS.checking === c.id) return;
  CS.checking = c.id; csPaint();
  const r = await flConnect(c); CS.checking = null;
  if (!activeClient || activeClient.id !== c.id) return;
  if (r.connected) return csRecheck();
  CS.wp[c.id] = { connected: false, platform: 'fourge', reason: r.message || 'The site didn\'t connect.', at: new Date().toISOString() };
  csPaint(); showToast('Not connected yet. ' + (r.message || ''), true);
}
// The website card on Set up, for a client on Fourge that isn't connected.
function csFourgeCard(c, wp, host, platSel) {
  const busy = CS.checking === c.id, lost = !!c.wp_api_key, tried = wp && !wp.connected && wp.reason && wp.reason !== 'no key';
  return `<div class="su2-site ${lost ? 'bad' : 'wait'}"><span class="big"><i class="fa-solid ${busy ? 'fa-circle-notch fa-spin' : 'fa-plug'}"></i></span><div style="flex:1"><h4>${lost ? 'Fourge site: connection lost' : 'Fourge site: not connected yet'}</h4>
    <p>It connects by itself, by its address (<b>${esc(host)}</b>), usually within the hour. There is no key to copy. Once it has, pieces, dates and approvals can be changed here or in the site's own admin, and both sides stay the same.</p>
    ${tried ? csDiag(wp) : ''}
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><button class="su2-btn" onclick="flConnectNow()"${busy ? ' disabled' : ''}>${busy ? '<i class="fa-solid fa-circle-notch fa-spin"></i> Asking the site…' : '<i class="fa-solid fa-plug"></i> Connect now'}</button>${platSel}</div>
    <details class="fl-old" style="margin-top:12px;font-size:13px"><summary style="cursor:pointer;color:var(--s-mut);font-weight:700">The site runs a Fourge older than 1.14.192</summary>
      <p style="margin:8px 0">Update the site if you can: click the version number in its admin. Until then it takes a key: in the site's Fourge admin open the SEO platform page, then <b>Automated delivery</b>, press <b>Generate / rotate key</b> and paste it here.${lost ? ` The key on file ends in <b>${esc(String(c.wp_api_key).slice(-4))}</b>.` : ''}</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><input id="cs-fk" type="password" autocomplete="off" aria-label="SEO package key" placeholder="Paste the SEO package key" style="flex:1;min-width:220px;padding:9px 12px;border:1px solid var(--s-border);border-radius:999px;background:var(--s-card);color:var(--s-ink)" onkeydown="if(event.key==='Enter')csSaveSiteKey()">
        <button class="su2-btn ghost" onclick="csSaveSiteKey()"><i class="fa-solid fa-key"></i> ${lost ? 'Replace key' : 'Save key'}</button></div></details></div></div>`;
}
// A client was just added. If its address is a Fourge site, it is connected
// before anyone looks for it; if not, nothing happens.
if (typeof saveClient === 'function') {
  const _flSave = saveClient;
  saveClient = async function () {
    const before = new Set((groupClients || []).map(c => c.id)), adding = !EDIT_ID;
    const out = await _flSave.apply(this, arguments);
    const made = adding && !OFFLINE && (groupClients || []).find(c => !before.has(c.id));
    if (made) flConnect(made).then(r => { if (r.connected) { showToast(`${made.name || host0(made)}: its Fourge site is connected.`, false, true); if (activeClient && activeClient.id === made.id && typeof csRecheck === 'function') csRecheck(); } });
    return out;
  };
}

// ── the draft editor ───────────────────────────────────────────────────────
// The draft as the database has it now. site: { by, at } when its last change
// was made in Fourge (that edit's entry in the history has the draft's own time).
async function flLatest(t) {
  const { data: d } = await sb.from('content_drafts').select('id,body,revision,updated_at').eq('topic_id', t._id).order('revision', { ascending: false }).limit(1).maybeSingle();
  if (!d) return null;
  const { data: e } = await sb.from('content_revisions').select('instruction,created_at').eq('draft_id', d.id).eq('source', 'fourge').order('created_at', { ascending: false }).limit(1).maybeSingle();
  d.site = e && Date.parse(e.created_at) === Date.parse(d.updated_at) ? { by: e.instruction || 'Fourge', at: e.created_at } : null;
  return d;
}
function flNote(d) {
  let n = document.getElementById('fl-note'); const at = document.getElementById('dm-sub'); if (!at) return;
  if (!n) { n = document.createElement('div'); n.id = 'fl-note'; n.style.cssText = 'font-size:12.5px;font-weight:700;color:var(--s-blue-text,#2F6FA8);margin-top:6px'; at.after(n); }
  n.hidden = !(d && d.site); n.innerHTML = d && d.site ? `<i class="fa-solid fa-pen-to-square"></i> Last edited in Fourge by ${esc(d.site.by)}, ${esc(flWhen(d.site.at))}` : '';
}
function flTake(t, d) { t.body = d.body; t.revision = d.revision; FL.base = d.body; dmLoad(t); if (typeof renderDraftScore === 'function') renderDraftScore(); flNote(d); }
// Before a save or an approval: did the text change in the meantime?
async function flGuard(what) {
  const t = _draftIdx != null && PK.topics[_draftIdx];
  if (!t || !t._id || OFFLINE || !flOn(activeClient) || FL.base == null) return true;
  let d; try { d = await flLatest(t); } catch (_) { return true; }
  if (PK.topics[_draftIdx] !== t) return false;   // closed meanwhile
  if (!d || flSame(d.body, FL.base) || flSame(d.body, dmGetFull())) return true;
  const who = d.site ? `${d.site.by} changed this in Fourge on ${flWhen(d.site.at)}` : 'Someone changed this';
  if (flSame(dmGetFull(), FL.typed)) {            // nothing typed here: take the newer text
    flTake(t, d); FL.typed = dmGetFull();
    showToast(`${who}. The new text is in the editor now${what === 'approve' ? ': read it, then approve' : ''}.`, true); return false;
  }
  if (!(await calConfirm('Changed in the meantime', `${who}, while you had it open. ${what === 'approve' ? 'Approve' : 'Save'} your text over it? The other one stays in its history.`, what === 'approve' ? 'Approve mine' : 'Save mine'))) return false;
  try { await sb.from('content_revisions').insert({ draft_id: d.id, revision: d.revision || 1, source: 'console', instruction: 'Before a save over an edit made elsewhere', body: d.body, created_by: (typeof me !== 'undefined' && me.id) || null }); } catch (_) {}
  return true;
}
if (typeof openDraft === 'function') {
  const _flOpen = openDraft;
  openDraft = function (i) {
    _flOpen.apply(this, arguments);
    const t = PK.topics[i]; flNote(null); FL.base = t ? t.body : null; FL.typed = dmGetFull();
    if (!t || !t._id || OFFLINE || !flOn(activeClient)) return;
    flLatest(t).then(d => {
      if (!d || PK.topics[_draftIdx] !== t) return;
      flNote(d);
      if (flSame(d.body, t.body)) FL.base = d.body;
      else if (flSame(dmGetFull(), FL.typed)) { flTake(t, d); FL.typed = dmGetFull(); }   // newer than what this window had loaded
    }).catch(() => {});
  };
}
if (typeof saveDraft === 'function') {
  const _flSaveDraft = saveDraft;
  saveDraft = async function () {
    if (!(await flGuard('save'))) return;
    const out = _flSaveDraft.apply(this, arguments), t = _draftIdx != null && PK.topics[_draftIdx];
    if (t) { FL.base = t.body; FL.typed = dmGetFull(); flNote(null); }
    return out;
  };
}
if (typeof approveDraft === 'function') {
  const _flApprove = approveDraft;
  approveDraft = async function () { if (!(await flGuard('approve'))) return; return _flApprove.apply(this, arguments); };
}

// ── what is on the site ────────────────────────────────────────────────────
// Marks the drafts whose last change came from the client's Fourge site.
async function flMarkDrafts(c, drafts) {
  const list = Object.values(drafts || {}); if (!flOn(c) || !list.length) return;
  const by = new Map(list.map(d => [d.id, d]));
  const { data } = await sb.from('content_revisions').select('draft_id,instruction,created_at').eq('source', 'fourge').in('draft_id', [...by.keys()]);
  (data || []).forEach(e => { const d = by.get(e.draft_id); if (d && Date.parse(e.created_at) === Date.parse(d.updated_at)) d.site = { by: e.instruction, at: e.created_at }; });
}
// The site said it holds this piece, waiting for its date (fourge-link's plan, or a date moved from here).
const flWaits = d => !!(d && d.site_sync && d.site_sync.on === 'scheduled');
