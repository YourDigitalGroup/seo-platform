// ════════════════════════════════════════════════════════════
//  COACH EVERYWHERE (console V5.83.0)
//  The Call Coach used to work only inside the client intake. Now it opens
//  anywhere (press C twice outside a text box, or the headset button in the
//  top bar) and shows tips for the page you're on. It follows you as you
//  move: the New client screen, My Day for your team, a client's tabs, a
//  draft, the calendar, partners, Team & access and so on. Inside the intake
//  it still shows the screen-by-screen call coaching from setup-coach.js.
//  Each page has its own note box (saved per person, like the intake notes).
// ════════════════════════════════════════════════════════════
const COACH_PAGES = {
  'new-client': {
    title: 'Add the new client', sub: 'From the signed contract',
    need: ['The partner the client came through.', 'The website address they want to grow, exactly as typed in a browser.', 'The plan and contract length from the signed agreement.', 'A start date, if the work already started.'],
    why: 'The plan and contract set how many posts, pages and fixes go out each month, and the start date sets every due date.',
    help: ['Read the website back to them letter by letter. Small typos are the most common setup problem.', 'If they have more than one site, use the main one that brings in customers.', 'The business name is how customers know them, not the legal name.'],
    good: [['The campaign already started?', 'Open "Already running, or exact dates?" and pick the current month. We only plan what\'s left.'], ['Not sure of the plan?', 'Check the signed agreement: SEO Starter $199, SEO Pro $599, AEO Pro $799.'], ['No strategist yet?', 'Leave it on Assign later. Admins pick one from My Day.']],
  },
  guide: {
    title: 'Guided setup', sub: 'For the strategist, after the hand-off',
    need: ['Check the intake answers the account manager collected.', 'Connect the website so posts and fixes publish by themselves.', 'Build the plan, then approve the first month of topics.'],
    why: 'Nothing is written until topics are approved, so the first month only starts once you finish here.',
    help: ['Work top to bottom; each step says what is still missing.', 'If something in the intake looks off, ask the account manager from the Questions box rather than guessing.'],
    good: [['Website won\'t connect?', 'Send the "Copy request" note to their web person and mark it requested. It shows on My Day if it waits too long.']],
  },
  draft: {
    title: 'Reviewing a draft', sub: 'Write content',
    need: ['Read it as the client would: is it accurate, local and in their voice?', 'Approve it, or ask for changes in plain words.'],
    why: 'Approved drafts are what get scheduled and published to the client\'s site or Business Profile.',
    help: ['Check names, phone numbers, prices and service areas first. Those are what clients notice.', 'Ask for changes like you\'d brief a writer: "Shorter intro, mention free estimates."'],
    good: [['Too long for a Business Profile post?', 'The character count turns red. Ask for a shorter version before approving.'], ['Need to share it?', 'Use Copy link at the top so a teammate opens this exact draft.']],
  },
  'home:seo': {
    title: 'My Day', sub: 'SEO strategist',
    need: ['Start with the numbered list in the navy card: it is sorted by what is most urgent.', 'Clear drafts to review and topics to approve.', 'Check "This week" for anything due or overdue.'],
    why: 'Everything here is ranked so the work that blocks a client comes first.',
    help: ['Click any client to open it at the step that needs you.', 'Drag a card in This week to another day; the client\'s site and Business Profile follow.'],
    good: [['Something needs a fix?', 'Open it. The reason is in plain words, like "Google access needed", with the fix one click away. The campaign keeps running meanwhile.']],
  },
  'home:am': {
    title: 'My Day', sub: 'Account manager',
    need: ['Finish any intakes that haven\'t been handed off.', 'Follow up on access requests that are waiting.', 'Plan renewals for contracts ending soon.'],
    why: 'Strategists can\'t start until the intake is handed off and access is in.',
    help: ['Press C twice during a client call to open this coach on the intake.', 'Renewals: open the client and go to Report and renew.'],
    good: [['A request is waiting more than 14 days?', 'It turns red here and on the client\'s Setup page. Nudge the client or their web person.']],
  },
  'home:digital': {
    title: 'My Day', sub: 'Digital strategist',
    need: ['Check each client\'s report before it goes out.', 'Fix anything flagged "needs fixing" first.'],
    why: 'Reports go out in the partner\'s brand, so mistakes reflect on them.',
    help: ['Open a report, check the numbers make sense against last month, then mark it sent.'],
    good: [['A number looks wrong?', 'Rebuild the report on the client\'s Report and renew tab, or ask the SEO strategist.']],
  },
  'home:admin': {
    title: 'My Day', sub: 'Everything, across the team',
    need: ['Watch the numbered list for anything that needs a fix.', 'Give every new client a strategist.', 'Use the team switcher to see each team\'s view.'],
    why: 'This is the whole platform on one page: if it is not here, it is on track.',
    help: ['To see exactly what one person sees, use View as on Admin.', 'Copy link (top bar) shares this exact view with a teammate.'],
  },
  clients: {
    title: 'Clients', sub: 'Every client in one place',
    need: ['Search by name, website, partner or strategist.', 'Click a client to open it at its next step.'],
    help: ['Use the status chips to find clients that are onboarding, paused or ending soon.', 'Each card shows the next step and who owns it.'],
  },
  calendar: {
    title: 'Calendar', sub: 'Every tactic, by day',
    need: ['Drag a card to another day to reschedule it.', 'Click a card for its details, status and actions.'],
    why: 'Moving a card moves the scheduled post on the client\'s site and Business Profile too.',
    help: ['A chip like "3 GBP posts" groups the same tactic on the same day; click it to see each one.', 'A red dot means overdue; an amber dot means it needs a look.'],
    good: [['Moved something by mistake?', 'Use Undo in the message at the bottom, or the Undo button above the calendar.']],
  },
  'client:1': {
    title: 'Set up', sub: 'Basics, website and connections',
    need: ['Confirm the plan, contract and website.', 'Connect the website and the Google accounts.', 'Fill in business facts and the searches to win.'],
    why: 'The plan is built from these answers. Anything missing makes the content and reports weaker.',
    help: ['The checklist on the left shows what is left; red needs action.', 'Amber fields were read off the website. Check them with the client.'],
    good: [['Client doesn\'t know who manages the site?', 'Use "Copy request for their web person" and send it on; mark it requested so it is tracked.']],
  },
  'client:2': {
    title: 'Plan the work', sub: 'Campaign calendar',
    need: ['Check each month has what the contract promises.', 'Drag tactics between months or days if timing needs to change.'],
    why: 'The meters show short or over months against the contract, so the client gets what they pay for.',
    help: ['Click any card to see its details or copy a link to it.', 'Add a tactic adds an extra on top of the contract; extras are not counted in the meters.'],
  },
  'client:3': {
    title: 'Write content', sub: 'Topics and drafts',
    need: ['Approve the topics for this month.', 'Review each draft and approve or ask for changes.'],
    why: 'Nothing is written until its topic is approved, and nothing is published until its draft is approved.',
    help: ['Approve & write all saves time once the topics look right.', 'Business Profile posts can be dragged to another day on the post grid.'],
  },
  'client:4': {
    title: 'Publish it', sub: 'Hand-off and the live site',
    need: ['Apply fixes and publish approved content.', 'For sites we can\'t reach, use the hand-off cards for their web person.'],
    help: ['The live-site log shows what actually changed on the site and when.'],
    good: [['A publish failed?', 'Check the website connection on Set up, then try again.']],
  },
  'client:5': {
    title: 'Report and renew', sub: 'Monthly report and the contract',
    need: ['Check the report is ready, open it, then mark it sent.', 'Plan the renewal before the contract ends.'],
    why: 'Renewing early keeps the work running without a gap.',
    help: ['Renew adds 3, 6 or 12 months and tells the account manager.', 'Evergreen keeps it running with no end date.'],
  },
  'client:all': {
    title: 'Full overview', sub: 'Every section on one page',
    need: ['Scroll through every section of the client at once.'],
    help: ['Use the step bar to jump back to one step at a time.'],
  },
  groups: {
    title: 'Partner groups', sub: 'White-label partners',
    need: ['Open a partner to see their clients and settings.'],
    help: ['Each partner has an account manager and a social media strategist who get tagged on its work.'],
  },
  group: {
    title: 'A partner\'s page', sub: 'Their clients and routing',
    need: ['Check each client\'s next step.', 'Add a client for this partner with New client.'],
    help: ['Reports for these clients go out in this partner\'s brand.'],
  },
  team: {
    title: 'Team & access', sub: 'People, connections, emails and keys',
    need: ['Add or update people and their roles.', 'Keep the Google and Trello connections healthy.', 'Rotate a key here when a service changes it.'],
    help: ['Key values are never shown. Paste a new one to replace it.', 'API access keys for agents like Dot are on the Keys tab; revoke one any time.'],
  },
  reputation: {
    title: 'Reputation', sub: 'Reviews across every client',
    need: ['Look for low reviews this week and reply quickly.', 'Link a listing for clients showing "not linked".'],
    help: ['The flag counts 1 to 3 star reviews from this week.'],
  },
  admin: {
    title: 'Admin', sub: 'Partners, people and access',
    need: ['Check how the team\'s work is spread.', 'Open partners, Team & access or Reputation from the tiles.'],
    help: ['Use View as to see the platform exactly as one person sees it.'],
  },
};

function coachCtx() {
  if (typeof SF !== 'undefined' && SF.mode === 'new') return 'new-client';
  if (typeof SF !== 'undefined' && SF.mode === 'guide') return 'guide';
  if (document.getElementById('draft-modal')?.classList.contains('open')) return 'draft';
  const v = typeof currentView !== 'undefined' ? currentView : '';
  if (v === 'home') {
    const t = (typeof DASH !== 'undefined' && DASH.team) || 'seo';
    return COACH_PAGES['home:' + t] ? 'home:' + t : 'home:seo';
  }
  if (v === 'package') return 'client:' + (typeof _ptab !== 'undefined' ? _ptab : 1);
  return COACH_PAGES[v] ? v : 'home:seo';
}

function coachPage() {
  const w = SF.coachWin; if (!w || w.closed) { SF.coachWin = null; return; }
  const d = w.document, key = coachCtx(), co = COACH_PAGES[key] || COACH_PAGES['home:seo'];
  const c = typeof activeClient !== 'undefined' && activeClient && (key.startsWith('client:') || key === 'draft' || key === 'guide') ? activeClient : null;
  if (!d.getElementById('cp-c')) {
    SF.coachPageKey = null;
    d.body.innerHTML = `<div class="h" id="cp-h"></div><div class="b"><div class="card note" id="cp-note"></div><div id="cp-c"></div></div>
      <div class="keys" style="bottom:0">Follows you around the console. Share the <b>tab</b> (Meet) or the browser <b>window</b> (Zoom), not your whole screen, and this window stays private. Closed it? Press <kbd>C</kbd> <kbd>C</kbd> anywhere.</div>`;
  }
  const list = (arr, cls, icon, title) => arr && arr.length ? `<div class="card ${cls}"><h2><i class="fa-solid ${icon}"></i> ${title}</h2><ul>${arr.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '';
  d.getElementById('cp-h').innerHTML = `<span class="tag"><i class="fa-solid fa-headset"></i> Coach · only you see this</span>${c ? `<div class="cl">${esc(c.name || c.url || '')}</div>` : ''}
    <div class="sec">${esc(co.sub || '')}</div><h1>${esc(co.title)}</h1>`;
  d.getElementById('cp-c').innerHTML = `
    ${list(co.need, 'need', 'fa-list-check', 'What to do here')}
    ${co.why ? `<div class="card why"><h2><i class="fa-solid fa-lightbulb"></i> Why it matters</h2><p>${esc(co.why)}</p></div>` : ''}
    ${list(co.help, 'help', 'fa-comments', 'Tips')}
    ${co.good && co.good.length ? `<div class="card good"><h2><i class="fa-solid fa-circle-info"></i> If something's off</h2>${co.good.map(x => `<div class="if"><b>${esc(x[0])}</b><span>${esc(x[1])}</span></div>`).join('')}</div>` : ''}`;
  // a note per page, saved per person (same store as the intake notes)
  const nkey = 'page:' + key;
  if (SF.coachPageKey !== nkey) {
    SF.coachPageKey = nkey;
    const v = (SF.notes || {})[nkey] || '';
    const nb = d.getElementById('cp-note');
    nb.className = 'card note' + (v ? ' has' : '');
    nb.innerHTML = `<h2><i class="fa-solid fa-note-sticky"></i> My note for this page</h2>
      <textarea id="cc-nt" rows="${v ? Math.min(6, Math.max(2, v.split('\n').length + 1)) : 2}" placeholder="A reminder for yourself. It shows here every time you open this page.">${esc(v)}</textarea>
      <div class="nst" id="cc-nst"></div>`;
    const ta = d.getElementById('cc-nt');
    ta.addEventListener('input', () => sfSaveNote(nkey, ta.value));
    try { w.scrollTo(0, 0); } catch (_) {}
  }
}

(function () {
  if (typeof sfRenderCoach !== 'function') return;
  const _render = sfRenderCoach;
  // inside the intake: the screen-by-screen call coach; anywhere else: page tips
  window.sfRenderCoach = sfRenderCoach = function () {
    if (typeof SF !== 'undefined' && SF.mode === 'intake') return _render.apply(this, arguments);
    try { coachPage(); } catch (e) { console.warn('coach page', e); }
  };
  const follow = () => { if (SF.coachWin && !SF.coachWin.closed) { clearTimeout(SF.coachFollowT); SF.coachFollowT = setTimeout(() => sfRenderCoach(), 60); } };
  ['navigate', 'openGroup', 'openClient', 'showPTab', 'openDraft', 'closeDraft', 'apTab', 'sfNewClient', 'sfRenderNew', 'sfClose', 'openGuide', 'renderHome'].forEach(name => {
    const f = window[name]; if (typeof f !== 'function') return;
    window[name] = function () {
      const r = f.apply(this, arguments);
      if (r && typeof r.then === 'function') r.then(follow, follow); else follow();
      return r;
    };
  });
  // C twice, anywhere (outside a text box), opens the coach
  let last = 0;
  document.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || String(e.key).toLowerCase() !== 'c') return;
    const t = e.target, typing = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    if (typing) { last = 0; return; }
    if (typeof SF !== 'undefined' && SF.mode === 'intake') return;   // the intake has its own C C
    if (typeof currentView !== 'undefined' && currentView === 'login') return;
    const now = Date.now();
    if (last && now - last < 500) { last = 0; e.preventDefault(); sfOpenCoach(); }
    else last = now;
  });
  // a headset button in the top bar
  const mount = () => {
    if (document.getElementById('top-coach')) return;
    const bell = document.getElementById('top-bell'); if (!bell || !bell.parentNode) return;
    const b = document.createElement('button'); b.id = 'top-coach'; b.className = 'iconbtn'; b.type = 'button';
    b.title = 'Coach: tips for this page (or press C twice)'; b.setAttribute('aria-label', 'Open the coach');
    b.innerHTML = '<i class="fa-solid fa-headset"></i>'; b.onclick = () => sfOpenCoach();
    bell.parentNode.insertBefore(b, bell);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
  setTimeout(mount, 1500);
})();
