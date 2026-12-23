// ════════════════════════════════════════════════════════════
//  CAMPAIGN CALENDAR (console V5.62.0, redesign stage 1)
//  Every deliverable in a client's contract on a calendar you can drag.
//    Months view: one column per contract month, with contract meters
//      ("GBP posts 3 of 3", "1 short"), overdue items and live items locked.
//    Calendar view: a month grid by day, with a "no date yet" tray.
//  Moving a card updates the plan (deliverables.due_at / month_offset), logs
//  it (plan_changes, with Undo), and makes the client's website follow: a
//  piece already scheduled on a connected WordPress site gets its new date
//  through publish-wp (connector 1.19 /reschedule; older connectors are
//  updated by re-sending the client's posts). GBP posts and hand-placed
//  pieces just move their reminder. Used on the client page (tab 2), on the
//  Calendar page across clients, and by My Day's "This week" strip.
// ════════════════════════════════════════════════════════════
const CAL = { view: 'months', month: null, filter: 'all', clientFilter: '', undo: [], items: [], ctx: null, topicStatus: {}, liveTopics: new Set(), busy: false };
const CAL_TYPES = {
  gbp_post: ['GBP post', 'fa-location-dot', '#34A853'], blog: ['Blog', 'fa-file-lines', '#629AD0'], pillar: ['Pillar page', 'fa-landmark', '#2C4863'],
  landing: ['Landing page', 'fa-window-maximize', '#7C5CBF'], service: ['Service page', 'fa-window-maximize', '#7C5CBF'], faq: ['FAQ', 'fa-circle-question', '#629AD0'],
  fix: ['Fix', 'fa-wrench', '#B7791F'], audit: ['Research', 'fa-magnifying-glass-chart', '#51708D'], reporting: ['Report', 'fa-chart-column', '#4E9A46'], content: ['Content', 'fa-pen-nib', '#629AD0'],
};
const CAL_DAY = 864e5;
const calType = d => d.kind && CAL_TYPES[d.kind] ? d.kind : (CAL_TYPES[d.engine] ? d.engine : 'content');
const calTitle = d => String(d.name || CAL_TYPES[calType(d)][0]).replace(/\s+—\s+Month\s+\d+\s*$/i, '').replace(/\s*\(#\d+ of \d+\)/, '').trim();
const calTypeKey = d => calType(d) === 'service' ? 'landing' : calType(d);
const calFmt = ms => new Date(ms).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'America/Chicago' });
const calIsLive = d => d.state === 'delivered' || (d.topic_id && CAL.liveTopics.has(d.topic_id));
const calIsDone = d => calIsLive(d);

// contract month windows from a start date ("YYYY-MM-DD"): month m runs from
// the start day of the month to the day before the same day a month later
function calWindow(startIso, m) {
  const s = new Date((startIso || new Date().toISOString().slice(0, 10)) + 'T00:00:00Z');
  const y = s.getUTCFullYear(), mo = s.getUTCMonth(), d = s.getUTCDate();
  const at = k => { const last = new Date(Date.UTC(y, mo + k + 1, 0)).getUTCDate(); return Date.UTC(y, mo + k, Math.min(d, last), 15, 0, 0); };
  return { start: at(m - 1), end: at(m) - CAL_DAY };
}
// A contract month by its real dates: "December 2026" when the contract
// starts on the 1st, otherwise its range, e.g. "Nov 18 – Dec 17".
function calMonthLabel(startIso, m) {
  if (!startIso) return `Month ${m}`;
  const w = calWindow(startIso, m), s = new Date(w.start), e = new Date(w.end);
  if (s.getUTCDate() === 1) return s.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const f = x => x.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  return `${f(s)} – ${f(e)}`;
}
function calMonthOf(startIso, ms) {
  for (let m = 1; m <= 120; m++) { const w = calWindow(startIso, m); if (ms < w.start && m === 1) return 1; if (ms <= w.end + CAL_DAY - 1) return m; }
  return 120;
}
function calClientInfo(clientId) {
  if (CAL.ctx && CAL.ctx.client && CAL.ctx.client.id === clientId) return CAL.ctx.client;
  const r = (typeof DASH !== 'undefined' && DASH.rows || []).find(x => x.id === clientId);
  const c = typeof activeClient !== 'undefined' && activeClient && activeClient.id === clientId ? activeClient : null;
  if (r && (r.start || !c)) return { id: r.id, name: r.name, start: r.start, end: r.end, evergreen: r.evergreen, wp: r.wp && r.wp_key, platform: null };
  return c ? { id: c.id, name: c.name, url: c.url, start: c.engagement_start_date, end: c.contract_end_date, evergreen: c.contract_is_evergreen, wp: c.wp && c.wp_api_key } : { id: clientId, name: '' };
}

// ── styles ─────────────────────────────────────────────────────────────────
function calStyles() {
  if (document.getElementById('cal-css')) return;
  const s = document.createElement('style'); s.id = 'cal-css';
  s.textContent = `
  .cal{font-family:'Manrope',system-ui,sans-serif;color:var(--s-ink)}
  .cal-bar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:0 0 14px}
  .cal-seg{display:inline-flex;background:var(--s-card);border:1px solid var(--s-border);border-radius:999px;padding:4px}
  .cal-seg button{border:0;background:none;border-radius:999px;padding:6px 13px;font:inherit;font-size:13px;font-weight:700;color:var(--s-mut);cursor:pointer}
  .cal-seg button.on{background:#2C4863;color:#fff}
  .cal-chip{border:1.5px solid var(--s-border);background:var(--s-card);border-radius:999px;padding:5px 11px;font:inherit;font-size:12.5px;font-weight:700;color:var(--s-mut);cursor:pointer;display:inline-flex;gap:6px;align-items:center}
  .cal-chip.on{border-color:#629AD0;color:var(--s-blue-text);background:var(--s-tint-blue)}
  .cal-btn{border:0;border-radius:999px;padding:7px 14px;font:inherit;font-weight:700;font-size:13px;background:var(--s-sunk);color:var(--s-ink);cursor:pointer;display:inline-flex;gap:7px;align-items:center}
  .cal-btn.pri{background:#629AD0;color:#fff} .cal-btn:disabled{opacity:.45;cursor:default}
  .cal-sp{flex:1}
  .cal-sum{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 12px;font-size:12.5px}
  .cal-meter{border-radius:999px;padding:4px 10px;font-weight:700;background:var(--s-tint-green);color:var(--s-green-text);display:inline-flex;gap:6px;align-items:center}
  .cal-meter.short,.cal-meter.over{background:var(--s-tint-warn);color:var(--s-warn-text)}
  .cal-months{display:flex;gap:12px;overflow-x:auto;padding:2px 2px 14px;scroll-snap-type:x proximity;scrollbar-width:none;scroll-behavior:smooth}
  .cal-months::-webkit-scrollbar{display:none}
  .cal-mwrap{position:relative}
  .cal-mwrap .cal-mnav{position:absolute;top:50%;transform:translateY(-50%);z-index:5;width:40px;height:40px;border-radius:999px;border:1px solid var(--s-border);background:var(--s-card);color:var(--s-ink);display:grid;place-items:center;cursor:pointer;box-shadow:0 10px 24px -10px rgba(15,27,40,.45);transition:opacity .2s,transform .2s}
  .cal-mwrap .cal-mnav:hover{border-color:#629AD0;transform:translateY(-50%) scale(1.06)}
  .cal-mwrap .cal-mnav.l{left:-14px} .cal-mwrap .cal-mnav.r{right:-14px}
  .cal-mwrap .cal-mnav[hidden]{display:none}
  .cal-mwrap::after{content:"";position:absolute;top:0;right:0;bottom:14px;width:48px;pointer-events:none;background:linear-gradient(90deg,transparent,var(--s-canvas));opacity:var(--fade,1);transition:opacity .2s}
  .cal-col{flex:0 0 250px;background:var(--s-sunk);border-radius:20px;padding:10px;scroll-snap-align:start;transition:background .2s,box-shadow .2s;min-height:200px}
  .cal-col.now{background:var(--s-tint-blue);box-shadow:inset 0 0 0 2px #629AD0}
  .cal-col.past{opacity:.92}
  .cal-col.over{box-shadow:inset 0 0 0 2px #A2D29C;background:var(--s-tint-green)}
  .cal-col h4{margin:2px 4px 2px;font-size:14px;font-weight:800;color:var(--s-head);display:flex;gap:6px;align-items:center}
  .cal-col h4 .now{font-size:10.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;background:#629AD0;color:#fff;border-radius:999px;padding:2px 7px}
  .cal-col .rng{font-size:11.5px;color:var(--s-mut);margin:0 4px 8px}
  .cal-meters{display:flex;flex-wrap:wrap;gap:4px;margin:0 2px 8px}
  .cal-meters span{font-size:11px;font-weight:700;border-radius:999px;padding:2px 8px;background:var(--s-card);color:var(--s-mut)}
  .cal-meters span.ok{color:var(--s-green-text)} .cal-meters span.short,.cal-meters span.over{background:var(--s-tint-warn);color:var(--s-warn-text)}
  .cal-card{background:var(--s-card);border:1px solid var(--s-border);border-radius:14px;padding:9px 10px;margin:0 0 7px;cursor:grab;display:grid;grid-template-columns:26px 1fr;gap:4px 9px;align-items:start;box-shadow:0 1px 0 rgba(44,72,99,.04),0 4px 12px -6px rgba(44,72,99,.14);transition:transform .15s,box-shadow .15s,opacity .15s;position:relative}
  .cal-card:hover{transform:translateY(-1px);box-shadow:0 10px 22px -10px rgba(44,72,99,.3)}
  .cal-card.dragging{opacity:.4} .cal-card.locked{cursor:default} .cal-card.skipped{opacity:.45;cursor:default}
  .cal-card .ti{width:26px;height:26px;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:12px;color:#fff;grid-row:span 2}
  .cal-card b{font-size:12.5px;font-weight:700;line-height:1.3;color:var(--s-head);display:block}
  .cal-card .mt{font-size:11.5px;color:var(--s-mut);display:flex;gap:6px;align-items:center;flex-wrap:wrap}
  .cal-dot{width:7px;height:7px;border-radius:50%;display:inline-block;background:#9CA8B4}
  .cal-dot.writing{background:#E89923} .cal-dot.review{background:#629AD0} .cal-dot.approved{background:#2C4863} .cal-dot.live{background:#4E9A46} .cal-dot.att{background:#C0392B}
  .cal-card .ov{color:#C0392B;font-weight:800}
  .cal-card .acts{position:absolute;right:6px;bottom:6px;display:flex;gap:4px;opacity:0;transition:opacity .15s;pointer-events:none}
  .cal-card:hover .acts,.cal-card:focus-within .acts{opacity:1;pointer-events:auto}
  .cal-tray .cal-card .acts,.cal-week .cal-card .acts{display:none}
  .cal-card .acts button{border:0;background:var(--s-card);box-shadow:0 0 0 1px var(--s-border),0 4px 10px -4px rgba(44,72,99,.3);color:var(--s-ink);border-radius:999px;padding:3px 9px;font:inherit;font-size:11px;font-weight:700;cursor:pointer}
  .cal-card .acts button.red{background:var(--s-tint-crit);color:#C0392B}
  .cal-card .sync{grid-column:2;font-size:11px;margin-top:2px} .cal-card .sync.failed,.cal-card .sync.pending{color:var(--s-warn-text)} .cal-card .sync.ok{color:var(--s-green-text)}
  .cal-card .cl{font-size:10.5px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:var(--s-mut)}
  .cal-empty{font-size:12px;color:var(--s-mut);text-align:center;padding:14px 6px;border:1.5px dashed var(--s-border);border-radius:14px}
  .cal-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px}
  .cal-dow{font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--s-mut);padding:0 6px}
  .cal-day{background:var(--s-card);border:1px solid var(--s-border);border-radius:14px;min-height:112px;padding:6px;transition:background .15s,box-shadow .15s}
  .cal-day.other{opacity:.45} .cal-day.today{box-shadow:inset 0 0 0 2px #629AD0}
  .cal-day.over{background:var(--s-tint-green);box-shadow:inset 0 0 0 2px #A2D29C}
  .cal-day .dn{font-size:12px;font-weight:800;color:var(--s-mut);margin:0 2px 4px;display:flex;justify-content:space-between;align-items:center;gap:4px}
  .cal-dadd{margin-left:auto;width:22px;height:22px;border-radius:50%;border:1px solid var(--s-border);background:var(--s-card);color:var(--s-mut);font-size:10px;cursor:pointer;opacity:0;transition:opacity .15s}
  .cal-day:hover .cal-dadd,.cal-dadd:focus{opacity:1} .cal-dadd:hover{color:var(--s-blue-text);border-color:var(--s-blue-text)}
  @media (hover:none){.cal-dadd{opacity:.8}}
  .cal-day.today .dn{color:#629AD0}
  .cal-day .cal-card{grid-template-columns:18px 1fr;padding:5px 7px;border-radius:10px;margin:0 0 4px;gap:2px 6px}
  .cal-day .cal-card .ti{width:18px;height:18px;border-radius:6px;font-size:9px;grid-row:span 1}
  .cal-day .cal-card b{font-size:11.5px;grid-column:2} .cal-day .cal-card .mt{display:none} .cal-day .cal-card .acts{display:none}
  .cal-more{display:block;width:100%;border:0;background:none;color:var(--s-blue-text);font:inherit;font-weight:700;font-size:12px;padding:4px 0;cursor:pointer;text-align:left}
  .cal-tray{margin:14px 0 0;background:var(--s-sunk);border-radius:18px;padding:10px 12px}
  .cal-tray h5{margin:0 0 8px;font-size:12px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--s-mut)}
  .cal-tray .row{display:flex;gap:8px;flex-wrap:wrap} .cal-tray .cal-card{flex:0 0 230px;margin:0}
  .cal-week{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:8px}
  .cal-week .cal-day{min-height:120px}
  .cal-toast{position:fixed;left:18px;bottom:18px;z-index:950;max-width:520px;background:#2C4863;color:#fff;border-radius:16px;padding:12px 14px;font:600 13.5px 'Manrope',system-ui,sans-serif;display:flex;gap:12px;align-items:flex-start;box-shadow:0 18px 40px -14px rgba(0,0,0,.45);animation:calIn .3s cubic-bezier(.2,.7,.2,1)}
  .cal-toast i{color:#A2D29C;margin-top:2px} .cal-toast.warn i{color:#F4C26B}
  .cal-toast button{border:0;border-radius:999px;background:#A2D29C;color:#1B3145;font:inherit;font-weight:800;padding:5px 12px;cursor:pointer;white-space:nowrap}
  .cal-toast small{display:block;font-weight:500;color:#C3D4E5;margin-top:2px}
  .cal-pop{position:fixed;z-index:960;background:var(--s-card);border:1px solid var(--s-border);border-radius:16px;padding:12px;box-shadow:0 20px 40px -14px rgba(15,27,40,.4);font:13px 'Manrope',system-ui,sans-serif;color:var(--s-ink)}
  .cal-pop input,.cal-pop select{font:inherit;padding:8px 10px;border:1px solid var(--s-border);border-radius:10px;background:var(--s-card);color:var(--s-ink)} [data-theme=dark] .cal-pop input,[data-theme=dark] .cal-pop select{color-scheme:dark}
  .cal-dlg-ov{position:fixed;inset:0;background:rgba(15,27,40,.45);z-index:970;display:flex;align-items:center;justify-content:center;padding:20px}
  .cal-dlg{background:var(--s-card);color:var(--s-ink);border-radius:22px;max-width:440px;padding:20px 22px;font:14px/1.5 'Manrope',system-ui,sans-serif;box-shadow:0 30px 60px -20px rgba(0,0,0,.5)}
  .cal-dlg h4{margin:0 0 6px;font-size:17px;color:var(--s-head)} .cal-dlg .b{display:flex;gap:8px;justify-content:flex-end;margin-top:16px}
  @keyframes calIn{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}
  @media (prefers-reduced-motion:reduce){.cal *,.cal-toast{animation:none!important;transition:none!important}}
  .cal-day .dn .wd{display:none;font-style:normal}
  @media (max-width:760px){.cal-week{grid-template-columns:1fr}}
  /* V5.80.0: compact cards (tactic + number), group chips, details popover */
  .cal-card.cc{display:flex;align-items:center;gap:7px;padding:5px 8px 5px 5px;border-radius:11px;margin:0 0 5px;cursor:pointer;min-height:30px;box-sizing:border-box;grid-template-columns:none;position:relative}
  .cal-card.cc[data-pd]{cursor:grab}
  .cal-card.cc .ti{width:22px;height:22px;border-radius:7px;font-size:10.5px;grid-row:auto;flex:none;position:relative}
  .cal-card.cc.grp{box-shadow:3px 3px 0 -1px var(--s-card),3px 3px 0 0 var(--s-border);margin-right:3px}
  .cal-card.cc.grp:hover{box-shadow:3px 3px 0 -1px var(--s-card),3px 3px 0 0 #629AD0,0 10px 22px -10px rgba(44,72,99,.3)}
  .cal-card.cc .lb{flex:1;min-width:0;display:flex;flex-wrap:wrap;align-items:baseline;column-gap:4px;line-height:1.25}
  .cal-card.cc .lb b{display:inline;font-size:12.5px;font-weight:700;color:var(--s-head);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
  .cal-card.cc .lb .n{font-size:12px;font-weight:800;color:var(--s-mut);white-space:nowrap}
  .cal-card.cc .lb .cl{flex-basis:100%;font-size:10.5px;font-weight:700;letter-spacing:.02em;text-transform:none;color:var(--s-mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .cal-card.cc .cal-x{flex:none}
  .cal-card.cc .cf{flex:none;width:8px;height:8px;border-radius:999px;background:var(--s-mut)} .cal-card.cc .cf.bad{background:#E5484D} .cal-card.cc .cf.warn{background:#E0A33B}
  .cal-card.cc .cf.ok{width:16px;height:16px;background:var(--s-tint-green);color:var(--s-green-text);display:grid;place-items:center;font-size:9px}
  .cal-card.cc:focus-visible{outline:2px solid #629AD0;outline-offset:1px}
  .cal-day .cal-card.cc{padding:4px 6px 4px 4px;margin:0 0 4px} .cal-day .cal-card.cc .ti{width:19px;height:19px;font-size:9.5px} .cal-day .cal-card.cc .lb b{font-size:11.5px} .cal-day .cal-card.cc .lb .n{font-size:11px}
  .cal-tray .cal-card.cc,.cal-shelf .row .cal-card.cc{flex:0 0 auto;margin:0}
  .cal-detail{padding:14px 14px 12px;width:340px;box-sizing:border-box}
  .cal-detail .cd-h{display:flex;gap:10px;align-items:flex-start;margin:0 0 10px}
  .cal-detail .cd-h .ti{width:32px;height:32px;border-radius:10px;display:grid;place-items:center;color:#fff;font-size:14px;flex:none}
  .cal-detail .cd-k{font-size:15px;font-weight:800;color:var(--s-head);line-height:1.3}
  .cal-detail .cd-t{font-size:13px;color:var(--s-ink);margin-top:2px;line-height:1.4}
  .cal-detail .cd-c{font-size:12px;color:var(--s-mut);margin-top:2px;font-weight:600}
  .cal-detail .cd-x{margin-left:auto;border:0;background:var(--s-sunk);color:var(--s-ink);width:28px;height:28px;border-radius:999px;cursor:pointer;flex:none}
  .cal-detail .cd-row{display:flex;gap:10px;align-items:center;padding:7px 2px;border-top:1px solid var(--s-border);font-size:13px;color:var(--s-ink)} .cal-detail .cd-row>i{width:16px;text-align:center;color:var(--s-mut)}
  .cal-detail .cd-row .ov,.cal-detail .cd-item .ov{color:var(--dh-bad,#C0392B)}
  .cal-detail .cd-acts{display:flex;gap:6px;flex-wrap:wrap;padding-top:10px;border-top:1px solid var(--s-border);margin-top:2px}
  .cal-detail .cd-note{font-size:12.5px;color:var(--s-mut);padding-top:8px;border-top:1px solid var(--s-border)}
  .cal-detail .cd-list{display:flex;flex-direction:column;gap:4px;max-height:320px;overflow:auto}
  .cal-detail .cd-item{display:flex;gap:10px;align-items:center;width:100%;text-align:left;border:1px solid var(--s-border);background:var(--s-card);border-radius:12px;padding:8px 10px;font:inherit;color:var(--s-ink);cursor:pointer}
  .cal-detail .cd-item:hover{border-color:#629AD0;background:var(--s-sunk)}
  .cal-detail .cd-item .lb{flex:1;min-width:0;display:flex;flex-direction:column} .cal-detail .cd-item .lb b{font-size:13px} .cal-detail .cd-item .lb .cl{font-size:11.5px;color:var(--s-mut)}
  .cal-detail .cd-item .st{font-size:11.5px;color:var(--s-mut);display:flex;gap:5px;align-items:center;white-space:nowrap} .cal-detail .cd-item>i{color:var(--s-mut);font-size:11px}
  /* phones: the month reads as a list of the days that have something on them */
  @media (max-width:760px){
    .cal-grid{grid-template-columns:1fr;gap:10px}
    .cal-grid .cal-dow{display:none}
    .cal-grid .cal-day{min-height:0;padding:12px 12px 8px}
    .cal-grid .cal-day.other,.cal-grid .cal-day:not(.today):not(:has(.cal-card)){display:none}
    .cal-grid .cal-day .dn{font-size:13px;margin:0 2px 8px}
    .cal-grid .cal-day .dn .wd{display:inline}
    .cal-grid .cal-day .cal-card{padding:8px 10px;grid-template-columns:22px 1fr} .cal-grid .cal-day .cal-card .ti{width:22px;height:22px;font-size:11px}
  }
  `;
  document.head.appendChild(s);
}

// ── data ───────────────────────────────────────────────────────────────────
const CAL_COLS = 'id,client_id,name,kind,engine,state,due_at,month_offset,topic_id,cadence,cadence_type,delivered_at,site_sync,seq,cycle_month,extra,gbp_scheduled_at';
// The API returns at most 1000 rows per request, whatever .limit() asks for,
// so page through anything that can span many clients.
async function calPaged(mk) {
  const out = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await mk().range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}
async function calLoad(clientIds, range) {
  const items = await calPaged(() => {
    let q = sb.from('deliverables').select(CAL_COLS).in('client_id', clientIds);
    if (range) q = q.gte('due_at', new Date(range[0]).toISOString()).lt('due_at', new Date(range[1]).toISOString());
    return q.order('month_offset').order('seq').order('id');
  });
  CAL.seqRows = null; CAL.seqNo = null;
  if (range) {
    try { CAL.seqRows = await calPaged(() => sb.from('deliverables').select('id,client_id,name,kind,engine,month_offset,seq,due_at,state').in('client_id', clientIds).order('id')); } catch (_) { CAL.seqRows = null; }
  }
  const topics = [...new Set(items.map(d => d.topic_id).filter(Boolean))];
  CAL.topicStatus = {}; CAL.liveTopics = new Set();
  if (topics.length) {
    for (let i = 0; i < topics.length; i += 300) {
      const part = topics.slice(i, i + 300);
      const [ts, lv] = await Promise.all([
        sb.from('content_topics').select('id,status,title').in('id', part),
        sb.from('wp_publish_events').select('topic_id').in('topic_id', part),
      ]);
      (ts.data || []).forEach(t => { CAL.topicStatus[t.id] = t; });
      (lv.data || []).forEach(e => { if (e.topic_id) CAL.liveTopics.add(e.topic_id); });
    }
  }
  return items;
}
function calStatus(d) {
  if (d.state === 'skipped') return ['', 'Before us'];
  if (d.state === 'tray') return ['', 'Not scheduled'];
  if (calIsLive(d)) return ['live', 'Live'];
  if (d.site_sync && d.site_sync.state === 'failed') return ['att', 'Needs attention'];
  const t = d.topic_id && CAL.topicStatus[d.topic_id];
  if (t && t.status === 'approved') return ['approved', d.due_at ? 'Approved, scheduled' : 'Approved'];
  if (t && t.status === 'drafted') return ['review', 'Needs review'];
  if (d.state === 'generating') return ['writing', 'Writing'];
  if (d.state === 'ready') return ['review', 'Ready'];
  return ['', 'Planned'];
}
const calOverdue = d => !calIsDone(d) && d.state !== 'skipped' && d.state !== 'tray' && d.due_at && Date.parse(d.due_at) < Date.now() - CAL_DAY / 2;

// ── cards ──────────────────────────────────────────────────────────────────
// V5.80.0: a card says only what the tactic is and its number in the
// campaign ("GBP post #4"); a click opens the details and actions. Tactics
// of the same type on the same day share one chip ("3 GBP posts").
const CAL_SEQ_KINDS = ['gbp_post', 'blog', 'pillar', 'landing', 'service', 'faq', 'content'];
function calBaseLabel(d) {
  const k = calType(d);
  if (CAL_SEQ_KINDS.includes(k)) return CAL_TYPES[k === 'service' ? 'landing' : k][0];
  return calTitle(d).replace(/\s*\(#\d+ of \d+\)/, '').trim() || CAL_TYPES[k][0];
}
// number in the whole campaign: per client and tactic, in contract order
// (month, then the plan's own order); CAL.seqRows covers the whole campaign
// even when only one month of items is loaded
function calSeqIndex() {
  const byId = new Map();
  (CAL.seqRows || []).forEach(r => byId.set(r.id, r));
  (CAL.items || []).forEach(r => byId.set(r.id, r));
  const groups = {};
  byId.forEach(r => { const k = r.client_id + '|' + calBaseLabel(r); (groups[k] = groups[k] || []).push(r); });
  const no = {}, total = {};
  Object.entries(groups).forEach(([k, list]) => {
    list.sort((x, y) => ((x.month_offset || 1) - (y.month_offset || 1)) || ((x.seq || 0) - (y.seq || 0)) || ((Date.parse(x.due_at || 0) || 0) - (Date.parse(y.due_at || 0) || 0)) || String(x.id).localeCompare(String(y.id)));
    list.forEach((r, i) => { no[r.id] = i + 1; });
    total[k] = list.length;
  });
  CAL.seqNo = no; CAL.seqTotal = total; CAL.seqStamp = (CAL.items || []).map(r => r.id + (r.month_offset || '')).join();
}
function calSeq(d) {
  const stamp = (CAL.items || []).map(r => r.id + (r.month_offset || '')).join();
  if (!CAL.seqNo || CAL.seqStamp !== stamp) calSeqIndex();
  return { n: CAL.seqNo[d.id] || null, of: CAL.seqTotal[d.client_id + '|' + calBaseLabel(d)] || null };
}
// a small dot only when something needs a look; the rest is in the details
function calFlag(d) {
  if (d.state === 'skipped') return '';
  if (calIsLive(d)) return '<span class="cf ok" title="Live"><i class="fa-solid fa-check"></i></span>';
  if (calOverdue(d)) return '<span class="cf bad" title="Overdue"></span>';
  if (d.site_sync && d.site_sync.state === 'failed') return '<span class="cf warn" title="Needs attention"></span>';
  const st = calStatus(d);
  if (st[0] === 'review') return '<span class="cf warn" title="' + esc(st[1]) + '"></span>';
  return '';
}
function calCard(d, opts) {
  opts = opts || {};
  const t = CAL_TYPES[calType(d)], live = calIsLive(d), skipped = d.state === 'skipped', q = calSeq(d);
  return `<div class="cal-card cc${live ? ' locked' : ''}${skipped ? ' skipped' : ''}" ${skipped || live ? '' : `data-pd="${esc(d.id)}"`} data-id="${esc(d.id)}" onclick="calOpen('${esc(d.id)}',this)" onkeydown="if(event.key==='Enter')calOpen('${esc(d.id)}',this)" tabindex="0" title="${esc(calTitle(d))}">
    <span class="ti" style="background:${t[2]}"><i class="fa-solid ${t[1]}"></i></span><span class="lb"><b>${esc(calBaseLabel(d))}</b>${q.n ? ` <span class="n">#${q.n}</span>` : ''}${opts.client ? `<span class="cl">${esc(opts.client)}</span>` : ''}</span>${d.extra ? '<span class="cal-x" title="Added on top of the contract">Extra</span>' : ''}${calFlag(d)}</div>`;
}
// cards for one cell: same tactic on the same day becomes one chip
function calChips(list, opts) {
  opts = opts || {};
  const dayKey = d => d.due_at ? new Date(d.due_at).toLocaleDateString('en-CA', { timeZone: 'America/Chicago' }) : '';
  const out = [], seen = {};
  list.forEach(d => {
    const k = dayKey(d); if (!k || d.state === 'skipped') { out.push({ one: d }); return; }
    const g = k + '|' + calBaseLabel(d);
    if (seen[g]) seen[g].items.push(d); else { seen[g] = { items: [d] }; out.push(seen[g]); }
  });
  CAL.groups = CAL.groups || {};
  return out.map(x => {
    if (x.one) return calCard(x.one, { client: opts.client ? opts.client(x.one.client_id) : '' });
    if (x.items.length === 1) return calCard(x.items[0], { client: opts.client ? opts.client(x.items[0].client_id) : '' });
    const d0 = x.items[0], t = CAL_TYPES[calType(d0)], label = calBaseLabel(d0);
    const gid = 'g' + (++CAL.gseq || (CAL.gseq = 1)); CAL.groups[gid] = x.items.map(d => d.id);
    const clients = new Set(x.items.map(d => d.client_id));
    const nums = clients.size === 1 ? x.items.map(d => calSeq(d).n).filter(Boolean).sort((a, b) => a - b) : [];
    const run = nums.length === x.items.length && nums[nums.length - 1] - nums[0] === nums.length - 1;
    const numTxt = !nums.length ? '' : run ? `#${nums[0]} to ${nums[nums.length - 1]}` : nums.length <= 3 ? nums.map(n => '#' + n).join(', ') : '';
    const flags = x.items.some(calOverdue) ? '<span class="cf bad" title="Something here is overdue"></span>' : x.items.every(calIsLive) ? '<span class="cf ok" title="All live"><i class="fa-solid fa-check"></i></span>' : '';
    return `<div class="cal-card cc grp" onclick="calOpenGroup('${gid}',this)" onkeydown="if(event.key==='Enter')calOpenGroup('${gid}',this)" tabindex="0" title="${x.items.length} ${esc(calKindLabel(calTypeKey(d0), 2))} this day">
      <span class="ti" style="background:${t[2]}"><i class="fa-solid ${t[1]}"></i></span><span class="lb"><b>${x.items.length} ${esc(CAL_SEQ_KINDS.includes(calType(d0)) ? calKindLabel(calTypeKey(d0), 2) : label)}</b>${numTxt ? ` <span class="n">${numTxt}</span>` : ''}${opts.client && clients.size > 1 ? `<span class="cl">${clients.size} clients</span>` : opts.client ? `<span class="cl">${esc(opts.client(d0.client_id))}</span>` : ''}</span>${flags}</div>`;
  });
}
function calPlace(p, el, w) {
  document.body.appendChild(p);
  const r = el.getBoundingClientRect(), pw = Math.min(w, window.innerWidth - 20);
  p.style.width = pw + 'px';
  p.style.left = Math.max(10, Math.min(window.innerWidth - pw - 10, r.left)) + 'px';
  const h = p.offsetHeight, below = r.bottom + 6;
  p.style.top = (below + h > window.innerHeight - 10 ? Math.max(10, r.top - h - 6) : below) + 'px';
  const esc_ = e => { if (e.key === 'Escape') { p.remove(); document.removeEventListener('keydown', esc_); } };
  document.addEventListener('keydown', esc_);
  calPopAway(p);
}
function calOpen(id, el) {
  if (CAL.dragId && CAL.dragAt && Date.now() - CAL.dragAt < 300) return;
  const d = calFind(id); if (!d) return;
  calShelfStyles();
  document.querySelectorAll('.cal-pop').forEach(x => x.remove());
  const t = CAL_TYPES[calType(d)], st = calStatus(d), q = calSeq(d), live = calIsLive(d), skipped = d.state === 'skipped';
  const ci = calClientInfo(d.client_id), multi = !(CAL.ctx && CAL.ctx.kind === 'client');
  const topic = d.topic_id && CAL.topicStatus[d.topic_id] && CAL.topicStatus[d.topic_id].title;
  const title = topic || calTitle(d);
  const nowM = ci.start ? calMonthOf(ci.start, Date.now()) : null;
  const row = (icon, txt) => `<div class="cd-row"><i class="fa-solid ${icon}"></i><span>${txt}</span></div>`;
  const p = document.createElement('div'); p.className = 'cal-pop cal-detail';
  p.innerHTML = `<div class="cd-h"><span class="ti" style="background:${t[2]}"><i class="fa-solid ${t[1]}"></i></span><div style="min-width:0">
      <div class="cd-k">${esc(calBaseLabel(d))}${q.n ? ` #${q.n}${q.of ? ` of ${q.of}` : ''}` : ''}${d.extra ? ' <span class="cal-x">Extra</span>' : ''}</div>
      ${title && title !== calBaseLabel(d) ? `<div class="cd-t">${esc(title)}</div>` : ''}
      ${multi && ci.name ? `<div class="cd-c">${esc(ci.name)}</div>` : ''}</div>
      <button class="cd-x" aria-label="Close" onclick="this.closest('.cal-pop').remove()"><i class="fa-solid fa-xmark"></i></button></div>
    ${row('fa-circle-half-stroke', `<span class="cal-dot ${st[0]}"></span> ${esc(st[1])}${live ? ' <i class="fa-solid fa-lock" title="Already live"></i>' : ''}`)}
    ${row('fa-regular fa-calendar', d.due_at ? esc(calFmt(Date.parse(d.due_at))) + (calOverdue(d) ? ' · <b class="ov">Overdue</b>' : '') : 'No date yet')}
    ${row('fa-layer-group', `Month ${d.month_offset || 1} of the contract${nowM && (d.month_offset || 1) === nowM ? ' (this month)' : ''}`)}
    ${d.site_sync && d.site_sync.msg ? row(d.site_sync.state === 'failed' ? 'fa-triangle-exclamation' : 'fa-globe', esc(d.site_sync.msg) + (d.site_sync.state === 'failed' ? ` <button class="cal-btn" style="padding:2px 9px;font-size:11px" onclick="this.closest('.cal-pop').remove();calRetrySync('${esc(d.id)}')">Try again</button>` : '')) : ''}
    ${skipped ? '<div class="cd-note">Before we started. Not counted.</div>' : `<div class="cd-acts">
      ${live ? '' : `<button class="cal-btn pri" data-a="move"><i class="fa-regular fa-calendar"></i> Move to a date</button>`}
      ${!live && calOverdue(d) && nowM && (d.month_offset || 1) < nowM ? `<button class="cal-btn" data-a="now">Move to this month</button>` : ''}
      ${multi ? `<button class="cal-btn" data-a="open">Open client</button>` : (live ? '' : `<button class="cal-btn" data-a="more" aria-label="More actions"><i class="fa-solid fa-ellipsis"></i> More</button>`)}
      ${typeof linkCopy === 'function' ? `<button class="cal-btn" data-a="link" title="Copy a link to this item"><i class="fa-solid fa-link"></i> Copy link</button>` : ''}</div>`}`;
  calPlace(p, el, 340);
  p.querySelectorAll('.cd-acts button').forEach(b => b.onclick = () => { const a = b.dataset.a; p.remove();
    if (a === 'move') calMoveTo(id, el); else if (a === 'now') calMoveThisMonth(id); else if (a === 'more') calMenu(id, el);
    else if (a === 'open' && typeof dashGo === 'function') dashGo(d.client_id, d.engine === 'content' ? 'content' : 'plan');
    else if (a === 'link') linkCopy(linkTo({ client: d.client_id, go: 'calendar', item: d.id }), 'Link to this item'); });
  if (!multi && typeof linkSetItem === 'function') linkSetItem(id);
}
function calOpenGroup(gid, el) {
  const ids = (CAL.groups || {})[gid] || []; const list = ids.map(calFind).filter(Boolean); if (!list.length) return;
  calShelfStyles();
  document.querySelectorAll('.cal-pop').forEach(x => x.remove());
  const d0 = list[0], t = CAL_TYPES[calType(d0)], multi = !(CAL.ctx && CAL.ctx.kind === 'client');
  const p = document.createElement('div'); p.className = 'cal-pop cal-detail';
  p.innerHTML = `<div class="cd-h"><span class="ti" style="background:${t[2]}"><i class="fa-solid ${t[1]}"></i></span><div style="min-width:0">
      <div class="cd-k">${list.length} ${esc(CAL_SEQ_KINDS.includes(calType(d0)) ? calKindLabel(calTypeKey(d0), 2) : calBaseLabel(d0))}</div>
      <div class="cd-c">${d0.due_at ? esc(calFmt(Date.parse(d0.due_at))) : ''}</div></div>
      <button class="cd-x" aria-label="Close" onclick="this.closest('.cal-pop').remove()"><i class="fa-solid fa-xmark"></i></button></div>
    <div class="cd-list">${list.map(d => { const q = calSeq(d), st = calStatus(d);
      return `<button class="cd-item" data-id="${esc(d.id)}"><span class="lb"><b>${esc(calBaseLabel(d))}${q.n ? ` #${q.n}` : ''}</b>${multi ? `<span class="cl">${esc(calClientInfo(d.client_id).name || '')}</span>` : ''}</span><span class="st"><span class="cal-dot ${st[0]}"></span>${esc(st[1])}${calOverdue(d) ? ' · <b class="ov">Overdue</b>' : ''}</span><i class="fa-solid fa-chevron-right"></i></button>`; }).join('')}</div>`;
  calPlace(p, el, 360);
  p.querySelectorAll('.cd-item').forEach(b => b.onclick = () => { p.remove(); calOpen(b.dataset.id, el); });
}

// ── V5.80.0: pointer drag, ported from Lead Intelligence ───────────────────
// The card lifts into a floating copy that trails the pointer on a damped
// spring (it sags with speed and tilts toward where it's going). The day or
// month under the pointer glows, a dashed slot opens where the card will
// land, and on release the copy flies into the slot and the moved card
// settles in with a soft ring. Mouse and pen only: on touch, tap a card and
// use "Move to a date". Cards: [data-pd="<deliverable id>"].
// Targets: [data-pd-drop="day:<ms>" | "month:<m>" | "ct:<ms>"].
const PD = { s: null };
const pdRM = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
function pdStyles() {
  if (document.getElementById('pd-css')) return;
  const st = document.createElement('style'); st.id = 'pd-css';
  st.textContent = `
  @keyframes pd-slot{0%{height:0;opacity:0;transform:scaleY(.92)}55%{opacity:1}100%{height:var(--h,34px);opacity:1;transform:scaleY(1)}}
  @keyframes pd-settle{0%{transform:translateY(-5px) scale(.985);box-shadow:0 18px 36px rgba(11,15,20,.14),0 0 0 0 rgba(98,154,208,.42)}45%{transform:translateY(1px) scale(1.006);box-shadow:0 5px 12px rgba(11,15,20,.08),0 0 0 7px rgba(98,154,208,.14)}100%{transform:none;box-shadow:0 1px 2px rgba(11,15,20,.05),0 0 0 15px rgba(98,154,208,0)}}
  @keyframes pd-ready{0%{box-shadow:inset 0 0 0 0 rgba(98,154,208,.04)}100%{box-shadow:inset 0 0 0 3px rgba(98,154,208,.16)}}
  [data-pd]{touch-action:auto} body.pd-on,body.pd-on *{cursor:grabbing!important;user-select:none!important}
  [data-pd].pd-src{opacity:.28;filter:grayscale(.3)}
  [data-pd-drop].pd-over{background:var(--s-tint-blue,#E8F1FA)!important;outline:1.5px solid #629AD0;outline-offset:-1.5px;animation:pd-ready 520ms cubic-bezier(.16,1,.3,1) infinite alternate}
  body.pd-on [data-pd-drop]:not(.pd-over){outline:1.5px dashed var(--s-border);outline-offset:-1.5px}
  .pd-slot{flex:none;border-radius:10px;border:1.5px dashed #629AD0;background:rgba(98,154,208,.08);margin:0 0 5px;animation:pd-slot 200ms cubic-bezier(.22,1,.36,1) both}
  .pd-settle{animation:pd-settle 520ms cubic-bezier(.16,1,.3,1)}
  @media (prefers-reduced-motion: reduce){[data-pd-drop].pd-over{animation:none}.pd-slot,.pd-settle{animation:none}}`;
  document.head.appendChild(st);
}
document.addEventListener('pointerdown', e => {
  if (e.button !== 0 || e.pointerType === 'touch' || PD.s) return;
  const el = e.target.closest && e.target.closest('[data-pd]');
  if (!el || e.target.closest('button,a,input,select,textarea,[data-nodrag]')) return;
  pdStyles();
  PD.s = { id: el.getAttribute('data-pd'), el, r: el.getBoundingClientRect(), sx: e.clientX, sy: e.clientY, started: false, lx: e.clientX, ly: e.clientY, lt: performance.now(), vx: 0, vy: 0, home: el.closest('[data-pd-drop]') };
  window.addEventListener('pointermove', pdMove); window.addEventListener('pointerup', pdUp); window.addEventListener('pointercancel', pdCancel);
}, true);
function pdUnbind() { window.removeEventListener('pointermove', pdMove); window.removeEventListener('pointerup', pdUp); window.removeEventListener('pointercancel', pdCancel); }
function pdStart() {
  const d = PD.s; d.started = true; d.dx = 0; d.dy = 0; d.px = 0; d.py = 0; d.pvx = 0; d.pvy = 0; d.rot = 0; d.rvel = 0; d.lastPaint = performance.now();
  document.querySelectorAll('.cal-pop').forEach(x => x.remove());
  const g = d.el.cloneNode(true); g.removeAttribute('data-pd'); g.removeAttribute('onclick'); g.classList.remove('pd-src');
  Object.assign(g.style, { position: 'fixed', left: d.r.left + 'px', top: d.r.top + 'px', width: d.r.width + 'px', height: d.r.height + 'px', margin: '0', zIndex: '3000', pointerEvents: 'none', boxShadow: '0 30px 68px rgba(11,15,20,.24), 0 10px 24px rgba(11,15,20,.10)', borderColor: '#A9CFEC', transformOrigin: '50% 26%', animation: 'none', willChange: 'transform,box-shadow', boxSizing: 'border-box' });
  document.body.appendChild(g); d.ghost = g; d.el.classList.add('pd-src'); document.body.classList.add('pd-on');
  const rm = pdRM();
  d.paint = t => {
    if (PD.s !== d || !d.ghost || !d.ghost.isConnected) return;
    if (rm) d.ghost.style.transform = `translate3d(${d.dx}px,${d.dy}px,0)`;
    else {
      // a damped spring: the card trails the pointer, sags with speed and
      // tilts toward its direction of travel
      const dt = Math.min(2, Math.max(0.55, (t - d.lastPaint) / 16.667)); d.lastPaint = t;
      const speed = Math.min(1.6, Math.hypot(d.vx, d.vy) * 3.6);
      const sag = 5 + speed * 4.5, tx = d.dx, ty = d.dy + sag, k = 0.19, damping = 0.73;
      d.pvx = (d.pvx + (tx - d.px) * k * dt) * Math.pow(damping, dt);
      d.pvy = (d.pvy + (ty - d.py) * k * dt + 0.10 * dt) * Math.pow(damping, dt);
      d.px += d.pvx * dt; d.py += d.pvy * dt;
      const lagX = tx - d.px, rotTarget = Math.max(-8.5, Math.min(8.5, lagX * 0.085 + d.vx * 4.4));
      d.rvel = (d.rvel + (rotTarget - d.rot) * 0.16 * dt) * Math.pow(0.76, dt);
      d.rot += d.rvel * dt;
      const impact = Math.min(0.018, Math.abs(d.pvy) * 0.0018 + Math.abs(d.pvx) * 0.0007);
      d.ghost.style.transform = `translate3d(${d.px}px,${d.py}px,0) rotate(${d.rot}deg) scaleX(${1.026 + impact * 0.45}) scaleY(${1.026 - impact})`;
    }
    d.raf = requestAnimationFrame(d.paint);
  };
  d.raf = requestAnimationFrame(d.paint);
}
function pdTargetAt(x, y) {
  const els = document.elementsFromPoint ? document.elementsFromPoint(x, y) : [];
  for (const el of els) { const t = el.closest && el.closest('[data-pd-drop]'); if (t) return t; }
  return null;
}
function pdMove(ev) {
  const d = PD.s; if (!d) return;
  const dx = ev.clientX - d.sx, dy = ev.clientY - d.sy;
  if (!d.started) { if (Math.hypot(dx, dy) < 6) return; pdStart(); }
  const now = performance.now(), dt = Math.max(8, now - d.lt);
  d.vx = d.vx * 0.72 + ((ev.clientX - d.lx) / dt) * 0.28; d.vy = d.vy * 0.72 + ((ev.clientY - d.ly) / dt) * 0.28;
  d.lx = ev.clientX; d.ly = ev.clientY; d.lt = now; d.dx = dx; d.dy = dy;
  const t = pdTargetAt(ev.clientX, ev.clientY), tgt = t && t !== d.home ? t : null;
  if (tgt !== d.over) {
    if (d.over) d.over.classList.remove('pd-over');
    if (d.slot) d.slot.remove(); d.slot = null;
    d.over = tgt;
    if (tgt) {
      tgt.classList.add('pd-over');
      const sl = document.createElement('div'); sl.className = 'pd-slot'; sl.setAttribute('aria-hidden', 'true');
      const h = Math.round(Math.min(d.r.height, 64)); sl.style.height = h + 'px'; sl.style.setProperty('--h', h + 'px');
      const empty = tgt.querySelector(':scope > .cal-empty'); if (empty) tgt.insertBefore(sl, empty); else tgt.appendChild(sl);
      d.slot = sl;
    }
  }
  // scroll the month columns sideways near their edges
  const wrap = document.getElementById('cal-months');
  if (wrap) { const br = wrap.getBoundingClientRect(); if (ev.clientY > br.top && ev.clientY < br.bottom) { if (ev.clientX > br.right - 70) wrap.scrollLeft += 14; else if (ev.clientX < br.left + 70) wrap.scrollLeft -= 14; } }
}
function pdCancel() { pdEnd(true); }
function pdUp() { pdEnd(false); }
function pdEnd(cancel) {
  const d = PD.s; pdUnbind(); if (!d) return;
  if (!d.started) { PD.s = null; return; }      // a plain click: the card's own onclick opens it
  CAL.dragAt = Date.now();
  // swallow the click that follows a drag
  const swallow = e => { e.stopPropagation(); e.preventDefault(); };
  window.addEventListener('click', swallow, true); setTimeout(() => window.removeEventListener('click', swallow, true), 60);
  if (d.raf) cancelAnimationFrame(d.raf); d.paint = null;
  const target = !cancel && d.over ? d.over.getAttribute('data-pd-drop') : null;
  const tr = target && d.slot ? d.slot.getBoundingClientRect() : d.r;
  const dur = pdRM() ? 0 : target ? 215 : 175;
  const tx = tr.left - d.r.left, ty = tr.top - d.r.top;
  if (dur) {
    d.ghost.animate([
      { transform: d.ghost.style.transform, boxShadow: d.ghost.style.boxShadow },
      { offset: 0.62, transform: `translate3d(${tx}px,${ty + 1}px,0) rotate(0deg) scale(1.004)`, boxShadow: '0 7px 16px rgba(11,15,20,.09)' },
      { offset: 0.82, transform: `translate3d(${tx}px,${ty - 1}px,0) rotate(0deg) scale(1.001)`, boxShadow: '0 3px 8px rgba(11,15,20,.07)' },
      { transform: `translate3d(${tx}px,${ty}px,0) rotate(0deg) scale(1)`, boxShadow: '0 1px 2px rgba(11,15,20,.06)' },
    ], { duration: dur, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'forwards' });
  }
  setTimeout(async () => {
    if (d.ghost) d.ghost.remove();
    document.body.classList.remove('pd-on');
    if (d.over) d.over.classList.remove('pd-over');
    PD.s = null;
    if (!target) { if (d.slot) d.slot.remove(); d.el.classList.remove('pd-src'); return; }
    const [kind, v] = target.split(':'), n = Number(v);
    try {
      if (kind === 'month') await calMoveToMonth(d.id, n);
      else if (kind === 'day') await calMoveToDay(d.id, n);
      else if (kind === 'ct') { await calMoveToDay(d.id, n); if (typeof ctPaint === 'function') ctPaint(); }
    } finally {
      if (d.slot && d.slot.isConnected) d.slot.remove();
      if (d.el.isConnected) d.el.classList.remove('pd-src');
      requestAnimationFrame(() => { const c = document.querySelector(`[data-pd="${CSS.escape(d.id)}"]`); if (c && !pdRM()) { c.classList.remove('pd-settle'); void c.offsetWidth; c.classList.add('pd-settle'); setTimeout(() => c.classList.remove('pd-settle'), 600); } });
    }
  }, dur + 16);
}

// ── drag and drop ──────────────────────────────────────────────────────────
function calDragStart(e, id) { CAL.dragId = id; CAL.dragAt = Date.now(); try { e.dataTransfer.setData('text/plain', id); e.dataTransfer.effectAllowed = 'move'; } catch (_) {} const el = e.target.closest('.cal-card'); if (el) el.classList.add('dragging'); }
function calDragEnd(e) { const el = e.target.closest('.cal-card'); if (el) el.classList.remove('dragging'); document.querySelectorAll('.cal-col.over,.cal-day.over').forEach(x => x.classList.remove('over')); }
function calDragOver(e) { e.preventDefault(); try { e.dataTransfer.dropEffect = 'move'; } catch (_) {} const z = e.currentTarget; if (!z.classList.contains('over')) { document.querySelectorAll('.cal-col.over,.cal-day.over').forEach(x => x.classList.remove('over')); z.classList.add('over'); } }
function calDragLeave(e) { if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.classList.remove('over'); }
function calDropMonth(e, m) { e.preventDefault(); e.currentTarget.classList.remove('over'); const id = CAL.dragId || (e.dataTransfer && e.dataTransfer.getData('text/plain')); CAL.dragId = null; if (id) calMoveToMonth(id, m); }
function calDropDay(e, dayMs) { e.preventDefault(); e.currentTarget.classList.remove('over'); const id = CAL.dragId || (e.dataTransfer && e.dataTransfer.getData('text/plain')); CAL.dragId = null; if (id) calMoveToDay(id, dayMs); }

// ── moves ──────────────────────────────────────────────────────────────────
const calFind = id => CAL.items.find(x => x.id === id) || ((typeof PK !== 'undefined' && PK.campaign) || []).find(x => x.id === id);
function calKeepTime(oldIso, dayMs) {
  const t = oldIso ? new Date(oldIso) : null;
  const day = new Date(dayMs);
  return Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), t ? t.getUTCHours() : 15, t ? t.getUTCMinutes() : 0);
}
async function calMoveToMonth(id, m) {
  const d = calFind(id); if (!d) return;
  if ((d.month_offset || 1) === m && d.state !== 'tray') return;
  const ci = calClientInfo(d.client_id);
  let due = null;
  if (d.due_at && ci.start) {
    // same position inside the new month (clamped), never in the past
    const ow = calWindow(ci.start, d.month_offset || 1), nw = calWindow(ci.start, m);
    const off = Math.max(0, Date.parse(d.due_at) - ow.start);
    due = Math.min(nw.start + off, nw.end);
    if (due < Date.now()) due = Math.min(Math.max(Date.now() + CAL_DAY, nw.start), nw.end);
    due = calKeepTime(d.due_at, due);
  }
  await calApplyMove(d, { month_offset: m, due_at: due != null ? new Date(due).toISOString() : d.due_at });
}
// A new date never moves the piece to another month: it keeps counting in
// the month it was planned for (drag it onto a month to change that). Only a
// piece in the tray (no month yet) takes the month its new date falls in.
async function calMoveToDay(id, dayMs) {
  const d = calFind(id); if (!d) return;
  const due = calKeepTime(d.due_at, dayMs);
  const ci = calClientInfo(d.client_id);
  const m = d.state === 'tray' && ci.start ? calMonthOf(ci.start, due) : (d.month_offset || 1);
  if (d.due_at && Math.abs(Date.parse(d.due_at) - due) < 60000) return;
  await calApplyMove(d, { due_at: new Date(due).toISOString(), month_offset: m });
}
// A popover closes on a click outside it or when it leaves the page.
function calPopAway(p) {
  const away = e => { if (!document.body.contains(p)) { document.removeEventListener('mousedown', away); return; } if (!p.contains(e.target)) { p.remove(); document.removeEventListener('mousedown', away); } };
  setTimeout(() => document.addEventListener('mousedown', away), 0);
}
function calMoveTo(id, btn) {
  const d = calFind(id); if (!d) return;
  document.querySelectorAll('.cal-pop').forEach(x => x.remove());
  const p = document.createElement('div'); p.className = 'cal-pop';
  const cur = d.due_at ? new Date(d.due_at).toISOString().slice(0, 10) : new Date(Date.now() + CAL_DAY).toISOString().slice(0, 10);
  p.innerHTML = `<div style="font-weight:800;margin-bottom:8px">Move "${esc(calTitle(d))}"</div><input type="date" value="${cur}"> <button class="cal-btn pri" style="margin-left:6px">Move</button> <button class="cal-btn">Cancel</button>`;
  document.body.appendChild(p);
  const r = btn.getBoundingClientRect(); p.style.left = Math.max(10, Math.min(window.innerWidth - 340, r.left)) + 'px'; p.style.top = Math.min(window.innerHeight - 120, r.bottom + 6) + 'px';
  const [inp, ok, no] = [p.querySelector('input'), p.querySelectorAll('button')[0], p.querySelectorAll('button')[1]];
  inp.focus();
  calPopAway(p);
  const go = () => { const v = inp.value; p.remove(); if (v) calMoveToDay(id, Date.parse(v + 'T12:00:00Z')); };
  ok.onclick = go; no.onclick = () => p.remove();
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') go(); if (e.key === 'Escape') p.remove(); });
}
function calMoveThisMonth(id) {
  const d = calFind(id); if (!d) return;
  const ci = calClientInfo(d.client_id);
  const m = ci.start ? calMonthOf(ci.start, Date.now()) : (d.month_offset || 1);
  const w = ci.start ? calWindow(ci.start, m) : null;
  const day = Math.max(Date.now() + CAL_DAY, w ? w.start : 0);
  calApplyMove(d, { month_offset: m, due_at: new Date(calKeepTime(d.due_at, Math.min(day, w ? w.end : day))).toISOString() });
}
function calConfirm(title, text, yes) {
  return new Promise(res => {
    const ov = document.createElement('div'); ov.className = 'cal-dlg-ov';
    ov.innerHTML = `<div class="cal-dlg" role="dialog" aria-modal="true"><h4>${esc(title)}</h4><div>${esc(text)}</div><div class="b"><button class="cal-btn">Cancel</button><button class="cal-btn pri">${esc(yes || 'Continue')}</button></div></div>`;
    document.body.appendChild(ov);
    const done = v => { ov.remove(); res(v); };
    ov.querySelectorAll('button')[0].onclick = () => done(false);
    ov.querySelectorAll('button')[1].onclick = () => done(true);
    ov.onclick = e => { if (e.target === ov) done(false); };
    ov.querySelectorAll('button')[1].focus();
  });
}
// the one place a move happens: plan, log, site, undo, redraw
async function calApplyMove(d, to, opts) {
  opts = opts || {};
  if (CAL.busy) return; CAL.busy = true;
  try {
    if (calIsLive(d) && !opts.undo) {
      const okLive = await calConfirm('This is already live', 'Moving it only changes the plan, not the live page. Continue?', 'Move it in the plan');
      if (!okLive) return;
    }
    const from = { due_at: d.due_at || null, month_offset: d.month_offset || 1, state: d.state };
    const patch = { due_at: to.due_at != null ? to.due_at : null, month_offset: to.month_offset != null ? to.month_offset : from.month_offset };
    if (to.state) patch.state = to.state; else if (d.state === 'tray') patch.state = 'planned';   // dropped back from the tray
    const { error } = await sb.from('deliverables').update(patch).eq('id', d.id);
    if (error) { showToast('Could not move it: ' + error.message, true); return; }
    Object.assign(d, patch);
    calSyncPK(d);
    let logId = null;
    try {
      const { data: lg } = await sb.from('plan_changes').insert({ client_id: d.client_id, deliverable_id: d.id, title: calTitle(d), from_due: from.due_at, to_due: patch.due_at, from_month: from.month_offset, to_month: patch.month_offset }).select('id').single();
      logId = lg && lg.id;
    } catch (_) {}
    if (!opts.undo) { CAL.undo.push({ id: d.id, from, logId }); if (CAL.undo.length > 10) CAL.undo.shift(); }
    calRerender();
    const site = await calSyncSite(d, from);
    if (logId) sb.from('plan_changes').update({ site_result: site.msg }).eq('id', logId).then(() => {});
    const when = patch.due_at ? calFmt(Date.parse(patch.due_at)) : `Month ${patch.month_offset}`;
    const ci2 = calClientInfo(d.client_id), w2 = ci2 && ci2.start && patch.due_at ? calWindow(ci2.start, patch.month_offset) : null;
    const outside = w2 && (Date.parse(patch.due_at) < w2.start || Date.parse(patch.due_at) > w2.end + CAL_DAY - 1);
    const keep = outside && !opts.undo ? `Still counts in Month ${patch.month_offset} (${calMonthLabel(ci2.start, patch.month_offset)}). ` : '';
    calToast(`${opts.undo ? 'Undone. Back to' : 'Moved to'} ${when}.`, keep + (site.msg || ''), site.state === 'failed' || site.state === 'pending' ? 'warn' : '', opts.undo ? null : () => calUndo());
    calRerender();
    if (typeof renderQueue === 'function' && typeof activeClient !== 'undefined' && activeClient && activeClient.id === d.client_id) try { renderQueue(); } catch (_) {}
  } finally { CAL.busy = false; }
}
// keep the open client's working copy in step (schedules read PK.campaign)
function calSyncPK(d) {
  if (typeof PK === 'undefined' || !PK.campaign || !activeClient || activeClient.id !== d.client_id) return;
  const x = PK.campaign.find(y => y.id === d.id); if (x && x !== d) Object.assign(x, { due_at: d.due_at, month_offset: d.month_offset, site_sync: d.site_sync, state: d.state, kind: d.kind, name: d.name, extra: d.extra });
}
// make the client's website (or reminder) follow the new date
async function calSyncSite(d, from) {
  const ci = calClientInfo(d.client_id);
  const kind = d.kind || '';
  let res = { state: 'na', msg: '' };
  if (kind === 'gbp_post') res = { state: 'na', msg: 'The Business Profile reminder follows the new date.' };
  else if (!d.due_at) res = { state: 'na', msg: '' };
  else if (!d.topic_id) res = { state: 'na', msg: d.engine === 'content' ? 'Not written yet. It\'ll be scheduled on the new date.' : '' };
  else {
    let r = null;
    try { const out = await sb.functions.invoke('publish-wp', { body: { client_id: d.client_id, reschedule: { topic_id: d.topic_id, at: d.due_at } } }); r = out.data || null; if (out.error) r = { result: 'failed', detail: out.error.message }; }
    catch (e) { r = { result: 'failed', detail: String(e.message || e) }; }
    const host = String((ci.url || (activeClient && activeClient.id === d.client_id && activeClient.url) || 'the site')).replace(/^https?:\/\//, '');
    const was = from.due_at ? calFmt(Date.parse(from.due_at)) : '';
    switch (r && r.result) {
      case 'moved': res = { state: 'ok', msg: `Updated the scheduled post on ${host}${was ? ` (was ${was})` : ''}.`, on: r.platform === 'fourge' ? 'scheduled' : undefined }; break;
      case 'live': res = { state: 'ok', msg: 'Already live on the site, so only the plan changed.' }; break;
      case 'not_on_site': case 'not_scheduled': res = { state: 'na', msg: 'Not on the site yet. It goes out on the new date.' }; break;
      case 'not_connected': res = { state: 'na', msg: 'This site is updated by hand, so the reminder follows the new date.' }; break;
      case 'old_connector':
        if (typeof sfPushQuiet === 'function' && activeClient && activeClient.id === d.client_id && PK && PK.audit) {
          const q = await sfPushQuiet();
          res = q.ok ? { state: 'ok', msg: `Re-sent this client's posts to ${host} with the new date.` } : { state: 'failed', msg: `Couldn't update the site: ${q.error}` };
        } else res = { state: 'pending', msg: 'This site has an older connector. Open the client and press Schedule posts to update the site.' };
        break;
      default: res = { state: 'failed', msg: `Couldn't reach the site to change the date${r && r.detail ? ` (${r.detail})` : ''}. Try again in a minute.` };
    }
  }
  const sync = res.msg ? { state: res.state, at: new Date().toISOString(), msg: res.msg, ...(res.on ? { on: res.on } : {}) } : null;
  d.site_sync = sync; calSyncPK(d);
  await sb.from('deliverables').update({ site_sync: sync }).eq('id', d.id);
  return res;
}
async function calRetrySync(id) {
  const d = calFind(id); if (!d) return;
  const res = await calSyncSite(d, { due_at: null });
  calToast(res.state === 'failed' ? 'Still couldn\'t reach the site.' : 'Site updated.', res.msg, res.state === 'failed' ? 'warn' : '');
  calRerender();
}
async function calUndo() {
  const u = CAL.undo.pop(); if (!u) return;
  const d = calFind(u.id); if (!d) return;
  if (u.logId) sb.from('plan_changes').update({ undone_at: new Date().toISOString() }).eq('id', u.logId).then(() => {});
  await calApplyMove(d, { due_at: u.from.due_at, month_offset: u.from.month_offset, state: u.from.state === 'tray' ? 'tray' : undefined }, { undo: true });
}
function calToast(text, sub, cls, onUndo) {
  document.querySelectorAll('.cal-toast').forEach(x => x.remove());
  const t = document.createElement('div'); t.className = 'cal-toast ' + (cls || ''); t.setAttribute('role', 'status');
  t.innerHTML = `<i class="fa-solid ${cls === 'warn' ? 'fa-triangle-exclamation' : 'fa-circle-check'}"></i><div style="flex:1">${esc(text)}${sub ? `<small>${esc(sub)}</small>` : ''}</div>${onUndo ? '<button>Undo</button>' : ''}`;
  document.body.appendChild(t);
  if (onUndo) t.querySelector('button').onclick = () => { t.remove(); onUndo(); };
  setTimeout(() => t.remove(), cls === 'warn' ? 10000 : 6500);
}
function calRerender() { if (CAL.ctx && CAL.ctx.rerender) CAL.ctx.rerender(); }

// ── contract meters ────────────────────────────────────────────────────────
// For each type that recurs monthly, the expected count per month is the
// most common count across the contract; a month above or below is flagged.
function calMeters(items) {
  const counted = items.filter(d => d.state !== 'skipped' && d.state !== 'tray' && !d.extra);
  const byKind = {};
  counted.forEach(d => { const k = calTypeKey(d); (byKind[k] = byKind[k] || []).push(d); });
  const expect = {};
  Object.entries(byKind).forEach(([k, list]) => {
    if (!list.some(d => d.cadence_type === 'recurring')) return;
    const per = {}; list.forEach(d => { const m = d.month_offset || 1; per[m] = (per[m] || 0) + 1; });
    const counts = Object.values(per); const freq = {}; counts.forEach(c => freq[c] = (freq[c] || 0) + 1);
    expect[k] = Number(Object.entries(freq).sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0]);
  });
  return { byKind, expect };
}
const calKindLabel = (k, n) => { const l = (CAL_TYPES[k] || ['Item'])[0]; return n === 1 ? l : (l.endsWith('s') ? l : /x$/.test(l) ? l + 'es' : l + 's').replace(/ys$/, 'ies'); };

// ── client calendar (tab 2 of a client) ────────────────────────────────────
async function calRenderClient(force) {
  calStyles();
  const el = document.getElementById('cal-client'); if (!el) return;
  const c = activeClient; if (!c || OFFLINE) { el.innerHTML = ''; return; }
  CAL.ctx = { kind: 'client', client: { id: c.id, name: c.name, url: c.url, start: c.engagement_start_date, end: c.contract_end_date, evergreen: c.contract_is_evergreen, wp: c.wp && c.wp_api_key }, rerender: () => calPaintClient() };
  if (force || CAL.loadedFor !== c.id) {
    el.innerHTML = '<div class="cal-empty"><i class="fa-solid fa-circle-notch fa-spin"></i> Loading the plan…</div>';
    try { CAL.items = await calLoad([c.id]); CAL.loadedFor = c.id; }
    catch (e) { el.innerHTML = `<div class="cal-empty">Couldn't load the plan: ${esc(e.message)}</div>`; return; }
    if (activeClient !== c) return;
  }
  calPaintClient();
}
function calPaintClient() {
  const el = document.getElementById('cal-client'); if (!el || !CAL.ctx || CAL.ctx.kind !== 'client') return;
  const ci = CAL.ctx.client, items = CAL.items.filter(d => d.client_id === ci.id);
  if (!items.length) { el.innerHTML = '<div class="cal-empty">No plan yet. Add the plan and contract on Setup first, then it appears here.</div>'; return; }
  const types = [...new Set(items.map(calTypeKey))];
  const shown = items.filter(d => CAL.filter === 'all' || calTypeKey(d) === CAL.filter);
  const nowM = ci.start ? calMonthOf(ci.start, Date.now()) : null;
  const len = typeof contractLengthOf === 'function' ? contractLengthOf(activeClient) : null;
  const span = Math.max(len || 0, ...items.map(d => d.month_offset || 1));
  const { byKind, expect } = calMeters(items);
  // whole-contract summary
  const sum = Object.entries(byKind).map(([k, list]) => {
    const done = list.filter(calIsDone).length;
    return `<span class="cal-meter"><i class="fa-solid ${(CAL_TYPES[k] || CAL_TYPES.content)[1]}"></i> ${calKindLabel(k, 2)} ${done} of ${list.length} done</span>`;
  }).join('');
  const bar = `<div class="cal-bar"><div class="cal-seg"><button class="${CAL.view === 'months' ? 'on' : ''}" onclick="CAL.view='months';calPaintClient()">Months</button><button class="${CAL.view === 'grid' ? 'on' : ''}" onclick="CAL.view='grid';calPaintClient()">Calendar</button></div>
      <button class="cal-chip ${CAL.filter === 'all' ? 'on' : ''}" onclick="CAL.filter='all';calPaintClient()">All</button>
      ${types.map(k => `<button class="cal-chip ${CAL.filter === k ? 'on' : ''}" onclick="CAL.filter='${k}';calPaintClient()"><i class="fa-solid ${(CAL_TYPES[k] || CAL_TYPES.content)[1]}" style="color:${(CAL_TYPES[k] || CAL_TYPES.content)[2]}"></i> ${esc(calKindLabel(k, 2))}</button>`).join('')}
      <span class="cal-sp"></span><button class="cal-btn" onclick="CAL.adding=!CAL.adding;CAL.view='months';calPaintClient()"><i class="fa-solid fa-plus"></i> Add a tactic</button><button class="cal-btn" ${CAL.undo.length ? '' : 'disabled'} onclick="calUndo()"><i class="fa-solid fa-rotate-left"></i> Undo</button>
      <button class="cal-btn" onclick="calRenderClient(true)" title="Reload"><i class="fa-solid fa-rotate"></i></button></div>
    <div class="cal-sum">${sum}</div>`;
  if (CAL.view === 'grid') { el.innerHTML = `<div class="cal">${bar}${calGridHtml(shown, false, nowM)}</div>`; return; }
  const cols = [];
  for (let m = 1; m <= span; m++) {
    const list = shown.filter(d => (d.month_offset || 1) === m && d.state !== 'tray').sort((a, b) => (Date.parse(a.due_at || 0) || 9e15) - (Date.parse(b.due_at || 0) || 9e15));
    const w = ci.start ? calWindow(ci.start, m) : null;
    const allM = items.filter(d => (d.month_offset || 1) === m && d.state !== 'skipped' && d.state !== 'tray' && !d.extra);
    const meters = Object.keys(expect).map(k => { const n = allM.filter(d => calTypeKey(d) === k).length, e = expect[k];
      return `<span class="${n === e ? 'ok' : n < e ? 'short' : 'over'}">${esc(calKindLabel(k, e))} ${n} of ${e}${n < e ? ` · ${e - n} short` : n > e ? ` · ${n - e} over` : ''}</span>`; }).join('');
    const before = allM.length === 0 && items.some(d => (d.month_offset || 1) === m && d.state === 'skipped');
    cols.push(`<div class="cal-col${nowM === m ? ' now' : nowM && m < nowM ? ' past' : ''}" data-pd-drop="month:${m}" ondragover="calDragOver(event)" ondragleave="calDragLeave(event)" ondrop="calDropMonth(event,${m})">
      <h4>${esc(w ? calMonthLabel(ci.start, m) : `Month ${m}`)}${nowM === m ? '<span class="now">Now</span>' : ''}</h4><div class="rng">${w ? `Month ${m} of the contract` : ''}${before ? ' · before us, not counted' : ''}</div>
      ${meters ? `<div class="cal-meters">${meters}</div>` : ''}
      ${calChips(list).join('') || '<div class="cal-empty">Drop a tactic here</div>'}</div>`);
  }
  el.innerHTML = `<div class="cal">${bar}${calShelfHtml(items, expect, nowM, span)}<div class="cal-mwrap" id="cal-mwrap"><button class="cal-mnav l" type="button" aria-label="Earlier months" onclick="calMonthsBy(-1)" hidden><i class="fa-solid fa-chevron-left"></i></button><div class="cal-months" id="cal-months" onscroll="calMonthsNav()">${cols.join('')}</div><button class="cal-mnav r" type="button" aria-label="Later months" onclick="calMonthsBy(1)"><i class="fa-solid fa-chevron-right"></i></button></div>
    <div class="cal-hint" style="font-size:12.5px;color:var(--s-mut)"><i class="fa-regular fa-hand"></i> Drag a card to another month, or use Move to… on the card. Pieces already scheduled on a connected site move there too. Live items are locked.</div></div>`;
  // bring "now" into view
  const nowCol = el.querySelector('.cal-col.now'); const wrap = el.querySelector('#cal-months');
  if (nowCol && wrap && !CAL.scrolled) { wrap.style.scrollBehavior = 'auto'; wrap.scrollLeft = Math.max(0, nowCol.offsetLeft - 20); wrap.style.scrollBehavior = ''; CAL.scrolled = true; }
  calMonthsNav();
}
// month strip arrows (the scroll bar itself is hidden)
function calMonthsBy(dir) {
  const w = document.getElementById('cal-months'); if (!w) return;
  const col = w.querySelector('.cal-col'); const step = col ? col.getBoundingClientRect().width + 12 : 300;
  w.scrollBy({ left: dir * Math.max(step, Math.floor(w.clientWidth / step) * step - step), behavior: 'smooth' });
}
function calMonthsNav() {
  const w = document.getElementById('cal-months'), box = document.getElementById('cal-mwrap'); if (!w || !box) return;
  const max = w.scrollWidth - w.clientWidth - 2;
  const l = box.querySelector('.cal-mnav.l'), r = box.querySelector('.cal-mnav.r');
  if (l) l.hidden = w.scrollLeft <= 2; if (r) r.hidden = w.scrollLeft >= max;
  box.style.setProperty('--fade', w.scrollLeft >= max ? '0' : '1');
}
// month grid by day; multi = items from several clients (client name on chips)
function calGridHtml(items, multi, nowM) {
  const base = CAL.month || new Date(); const y = base.getFullYear(), mo = base.getMonth();
  const first = new Date(Date.UTC(y, mo, 1)), startDow = first.getUTCDay();
  const gridStart = Date.UTC(y, mo, 1 - startDow, 12), days = [];
  for (let i = 0; i < 42; i++) days.push(gridStart + i * CAL_DAY);
  const todayKey = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
  const keyOf = ms => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
  const byDay = {}; items.filter(d => d.due_at).forEach(d => { const k = keyOf(Date.parse(d.due_at)); (byDay[k] = byDay[k] || []).push(d); });
  const name = id => multi ? (calClientInfo(id).name || '') : '';
  const undated = items.filter(d => !d.due_at && d.state !== 'skipped' && d.state !== 'tray' && !calIsDone(d) && (!nowM || (d.month_offset || 1) === nowM));
  const title = new Date(Date.UTC(y, mo, 1)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return `<div class="cal-bar" style="margin-top:-4px"><button class="cal-btn" onclick="calShiftMonth(-1)" aria-label="Previous month"><i class="fa-solid fa-chevron-left"></i></button>
      <b style="font-size:16px;min-width:150px;text-align:center">${esc(title)}</b><button class="cal-btn" onclick="calShiftMonth(1)" aria-label="Next month"><i class="fa-solid fa-chevron-right"></i></button>
      <button class="cal-btn" onclick="CAL.month=null;calRerender()">Today</button></div>
    <div class="cal-grid">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(x => `<div class="cal-dow">${x}</div>`).join('')}
    ${days.map(ms => { const k = keyOf(ms), dd = new Date(ms); const list = (byDay[k] || []);
      return `<div class="cal-day${dd.getUTCMonth() !== mo ? ' other' : ''}${k === todayKey ? ' today' : ''}" data-pd-drop="day:${ms}" ondragover="calDragOver(event)" ondragleave="calDragLeave(event)" ondrop="calDropDay(event,${ms})">
        <div class="dn"><span><i class="wd">${dd.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })}, ${dd.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })} </i>${dd.getUTCDate()}</span>${list.length > 3 ? `<span>${list.length}</span>` : ''}${CAL.ctx && CAL.ctx.kind === 'client' && ms >= Date.now() - CAL_DAY ? `<button class="cal-dadd" onclick="calQuickAdd(this,${ms})" title="Add a tactic on this day" aria-label="Add a tactic on this day"><i class="fa-solid fa-plus"></i></button>` : ''}</div>${(ch => (ch.length > 3 && !(CAL.dayOpen || {})[k] ? ch.slice(0, 3) : ch).join('') + (ch.length > 3 ? `<button class="cal-more" onclick="CAL.dayOpen=CAL.dayOpen||{};CAL.dayOpen['${k}']=!CAL.dayOpen['${k}'];calRerender()">${(CAL.dayOpen || {})[k] ? 'Show fewer' : `+${ch.length - 3} more`}</button>` : ''))(calChips(list, { client: multi ? name : null }))}</div>`; }).join('')}</div>
    ${undated.length ? `<div class="cal-tray"><h5>No date yet${nowM ? ' this month' : ''} · drag onto a day</h5><div class="row">${undated.slice(0, 30).map(d => calCard(d, { client: name(d.client_id) })).join('')}</div></div>` : ''}`;
}
function calShiftMonth(n) { const b = CAL.month || new Date(); CAL.month = new Date(b.getFullYear(), b.getMonth() + n, 1); if (CAL.ctx && CAL.ctx.kind === 'all') calRenderAll(); else calRerender(); }

// ── Calendar page: every tactic for my clients ─────────────────────────────
async function calRenderAll() {
  calStyles();
  const el = document.getElementById('cal-all'); if (!el) return;
  el.innerHTML = '<div class="cal-empty"><i class="fa-solid fa-circle-notch fa-spin"></i> Loading the calendar…</div>';
  let rows;
  try { rows = await dashLoad(); } catch (e) { el.innerHTML = `<div class="cal-empty">${esc(e.message)}</div>`; return; }
  const person = dashPerson(), team = dashTeamOf(person);
  const everyone = dashIsAdmin() && !me.viewing;
  let mine = everyone ? rows : team === 'seo' ? dashMine(rows, 'seo', person) : team === 'am' ? dashMine(rows, 'am', person) : rows;
  if (CAL.clientFilter) mine = mine.filter(r => r.id === CAL.clientFilter);
  const base = CAL.month || new Date();
  const range = [Date.UTC(base.getFullYear(), base.getMonth(), 1) - 7 * CAL_DAY, Date.UTC(base.getFullYear(), base.getMonth() + 1, 1) + 7 * CAL_DAY];
  CAL.ctx = { kind: 'all', rerender: () => calPaintAll(mine, rows) };
  try { CAL.items = mine.length ? await calLoad(mine.map(r => r.id), range) : []; }
  catch (e) { el.innerHTML = `<div class="cal-empty">${esc(e.message)}</div>`; return; }
  calPaintAll(mine, rows);
}
function calPaintAll(mine, rows) {
  const el = document.getElementById('cal-all'); if (!el) return;
  const person = dashPerson(), everyone = dashIsAdmin() && !me.viewing;
  const opts = (everyone ? rows : mine.length || !CAL.clientFilter ? rows.filter(r => mine.some(m => m.id === r.id) || CAL.clientFilter === r.id) : rows);
  const shown = CAL.items.filter(d => CAL.filter === 'all' || calTypeKey(d) === CAL.filter);
  const types = [...new Set(CAL.items.map(calTypeKey))];
  el.innerHTML = `<div class="cal"><div class="dh-hero" style="margin-bottom:14px"><div class="t"><div class="dh-eyebrow">${everyone ? 'Every client' : esc(person.name || '') + '\'s clients'}</div><h1 class="dh-h1"><strong>Plan</strong> the month</h1>
      <p class="dh-sub">Drag a card to another day. Scheduled posts on connected sites move with it; you'll see what changed.</p></div></div>
    <div class="cal-bar"><select class="dh-search" style="flex:0 1 280px" onchange="CAL.clientFilter=this.value;calRenderAll()"><option value="">All ${everyone ? '' : 'my '}clients (${(everyone ? rows : mine).length})</option>${(everyone ? rows : rows.filter(r => mine.some(m => m.id === r.id) || r.id === CAL.clientFilter)).map(r => `<option value="${esc(r.id)}"${CAL.clientFilter === r.id ? ' selected' : ''}>${esc(r.name)}</option>`).join('')}</select>
      <button class="cal-chip ${CAL.filter === 'all' ? 'on' : ''}" onclick="CAL.filter='all';calRerender()">All</button>
      ${types.map(k => `<button class="cal-chip ${CAL.filter === k ? 'on' : ''}" onclick="CAL.filter='${k}';calRerender()"><i class="fa-solid ${(CAL_TYPES[k] || CAL_TYPES.content)[1]}" style="color:${(CAL_TYPES[k] || CAL_TYPES.content)[2]}"></i> ${esc(calKindLabel(k, 2))}</button>`).join('')}
      <span class="cal-sp"></span><button class="cal-btn" ${CAL.undo.length ? '' : 'disabled'} onclick="calUndo()"><i class="fa-solid fa-rotate-left"></i> Undo</button></div>
    ${calGridHtml(shown, true, null)}</div>`;
}

// ── My Day's "This week" strip ─────────────────────────────────────────────
function calWeekHtml(items, nameOf) {
  const keyOf = ms => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
  const today = new Date(new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' }) + 'T12:00:00Z').getTime();
  const days = Array.from({ length: 7 }, (_, i) => today + i * CAL_DAY);
  return `<div class="cal"><div class="cal-week">${days.map((ms, i) => { const k = keyOf(ms); const list = items.filter(d => d.due_at && keyOf(Date.parse(d.due_at)) === k);
    return `<div class="cal-day${i === 0 ? ' today' : ''}" data-pd-drop="day:${ms}" ondragover="calDragOver(event)" ondragleave="calDragLeave(event)" ondrop="calDropDay(event,${ms})"><div class="dn"><span>${esc(new Date(ms).toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', timeZone: 'UTC' }))}</span>${list.length ? `<span>${list.length}</span>` : ''}</div>
      ${(ch => (ch.length > 4 && !(CAL.dayOpen || {})['w' + k] ? ch.slice(0, 4) : ch).join('') + (ch.length > 4 ? `<button class="cal-more" onclick="CAL.dayOpen=CAL.dayOpen||{};CAL.dayOpen['w${k}']=!CAL.dayOpen['w${k}'];(CAL.ctx&&CAL.ctx.kind==='week'&&typeof renderHome==='function')?renderHome():calRerender()">${(CAL.dayOpen || {})['w' + k] ? 'Show fewer' : `+${ch.length - 4} more`}</button>` : ''))(calChips(list, { client: nameOf }))}</div>`; }).join('')}</div></div>`;
}

// ── V5.68.0: the "not yet scheduled" tray, Add a tactic, change type ───────
// A removed tactic goes to the tray (state 'tray', no date) instead of being
// deleted; drag it onto a month to put it back. "Add a tactic" adds a new
// one to a month: either a contract gap ("Month 5: 1 blog short") or an
// Extra on top of the contract (badge, not counted in the meters, never
// removed by the re-planner).
const CAL_ADDABLE = ['blog', 'gbp_post', 'landing', 'pillar'];
function calShelfStyles() {
  if (document.getElementById('cal-shelf-css')) return;
  const s = document.createElement('style'); s.id = 'cal-shelf-css';
  s.textContent = `
  .cal-x{display:inline-block;font-size:10px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;background:#F4C26B;color:#5A3E08;border-radius:99px;padding:1px 7px;margin-left:4px;vertical-align:1px}
  .cal-shelf{background:var(--s-sunk);border-radius:18px;padding:12px 14px;margin:0 0 14px}
  .cal-shelf .hd{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:8px} .cal-shelf .hd b{font-size:13px;color:var(--s-head)} .cal-shelf .hd small{color:var(--s-mut);font-size:12px}
  .cal-shelf .row{display:flex;gap:8px;flex-wrap:wrap} .cal-shelf .row .cal-card{flex:0 0 230px;margin:0}
  .cal-short{display:inline-flex;gap:6px;align-items:center;border:1.5px dashed var(--s-border);border-radius:99px;padding:4px 6px 4px 12px;font-size:12px;color:var(--s-ink);background:var(--s-card)}
  .cal-short button{border:0;border-radius:99px;background:var(--s-tint-blue);color:var(--s-blue-text);font:inherit;font-weight:700;font-size:11.5px;padding:2px 9px;cursor:pointer}
  .cal-add{display:flex;gap:8px;align-items:center;flex-wrap:wrap;background:var(--s-card);border:1.5px solid #629AD0;border-radius:16px;padding:10px 12px;margin-top:8px;font-size:13px}
  [data-theme=dark] .cal-add select{color-scheme:dark}
  .cal-add select{border:1px solid var(--s-border);border-radius:10px;padding:8px 10px;font:inherit;font-size:13px;background:var(--s-card);color:var(--s-ink)}
  .cal-pop .mi{display:flex;gap:8px;align-items:center;width:100%;border:0;background:none;text-align:left;font:inherit;font-size:13px;padding:7px 8px;border-radius:9px;cursor:pointer;color:var(--s-ink)} .cal-pop .mi:hover{background:var(--s-sunk)} .cal-pop .mi i{width:16px;color:var(--s-mut)}
  `;
  document.head.appendChild(s);
}
function calShelfHtml(items, expect, nowM, span) {
  calShelfStyles();
  const tray = items.filter(d => d.state === 'tray');
  // contract gaps from this month on: expected per month vs what's there
  const shorts = [];
  for (let m = Math.max(1, nowM || 1); m <= span && shorts.length < 6; m++) {
    const inM = items.filter(d => (d.month_offset || 1) === m && d.state !== 'skipped' && d.state !== 'tray' && !d.extra);
    Object.keys(expect).forEach(k => { if (!CAL_ADDABLE.includes(k)) return; const n = inM.filter(d => calTypeKey(d) === k).length, e = expect[k];
      if (n < e && shorts.length < 6) shorts.push({ m, k, n: e - n }); });
  }
  const opts = CAL_ADDABLE.map(k => `<option value="${k}">${esc(CAL_TYPES[k][0])}</option>`).join('');
  const months = []; for (let m = Math.max(1, nowM || 1); m <= span; m++) months.push(`<option value="${m}">Month ${m}${m === nowM ? ' (now)' : ''}</option>`);
  if (!tray.length && !shorts.length && !CAL.adding) return '';
  return `<div class="cal-shelf"><div class="hd"><b><i class="fa-solid fa-inbox"></i> Not yet scheduled${tray.length ? ` (${tray.length})` : ''}</b><small>${tray.length ? 'Drag onto a month to put it back.' : 'Nothing waiting.'}</small>
      ${shorts.map(x => `<span class="cal-short">Month ${x.m}: ${x.n} ${esc(calKindLabel(x.k, x.n).toLowerCase())} short<button onclick="calAddTactic('${x.k}',${x.m},false)">+ Add</button></span>`).join('')}</div>
    ${tray.length ? `<div class="row">${tray.map(d => calCard(d, {})).join('')}</div>` : ''}
    ${CAL.adding ? `<div class="cal-add"><b>Add one:</b><select id="cal-add-k">${opts}</select> in <select id="cal-add-m" onchange="document.getElementById('cal-add-d').value=''">${months.join('')}</select>
      <span>on</span><input type="date" id="cal-add-d" title="Optional: pick the day. Leave empty and we pick a quiet weekday in that month." style="padding:6px 10px;border:1px solid var(--s-border);border-radius:999px;background:var(--s-card);color:var(--s-ink);font:inherit;font-size:13px">
      <label style="display:inline-flex;gap:6px;align-items:center"><input type="checkbox" id="cal-add-x"> Extra (not in the contract)</label>
      <button class="cal-btn pri" onclick="calAddTactic(document.getElementById('cal-add-k').value,+document.getElementById('cal-add-m').value,document.getElementById('cal-add-x').checked,document.getElementById('cal-add-d').value?Date.parse(document.getElementById('cal-add-d').value+'T15:00:00Z'):0)">Add</button><button class="cal-btn" onclick="CAL.adding=false;calPaintClient()">Cancel</button></div>` : ''}</div>`;
}
function calCycleOf(start, m) {
  const s = new Date((start || new Date().toISOString().slice(0, 10)) + 'T00:00:00Z');
  return new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + (m - 1), 1)).toISOString().slice(0, 10);
}
function calUniqueName(clientId, cycle, base) {
  const taken = new Set(CAL.items.filter(d => d.client_id === clientId && (!d.cycle_month || d.cycle_month === cycle)).map(d => d.name));
  if (!taken.has(base)) return base;
  for (let k = 2; k < 99; k++) { const n = base.replace(/ — Month/, ` #${k} — Month`); if (!taken.has(n)) return n; }
  return base + ' ' + Date.now();
}
// a day for a new tactic in month m: the least busy weekday of that month
// (not in the past), nearest the middle
function calPickDay(ci, m) {
  const w = calWindow(ci.start, m), today = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate(), 15);
  const from = Math.max(w.start, today + CAL_DAY), to = Math.max(w.end, from), mid = (from + to) / 2;
  const busy = {}; CAL.items.filter(d => d.client_id === ci.id && d.due_at).forEach(d => { const k = new Date(d.due_at).toISOString().slice(0, 10); busy[k] = (busy[k] || 0) + 1; });
  let best = from, score = 1e18;
  for (let t = from; t <= to; t += CAL_DAY) {
    const wd = new Date(t).getUTCDay(); if (wd === 0 || wd === 6) continue;
    const sc = (busy[new Date(t).toISOString().slice(0, 10)] || 0) * 1e12 + Math.abs(t - mid);
    if (sc < score) { score = sc; best = t; }
  }
  return best;
}
// "+" on a calendar day: pick a type, it's added on that day
function calQuickAdd(btn, ms) {
  calShelfStyles(); document.querySelectorAll('.cal-pop').forEach(x => x.remove());
  const p = document.createElement('div'); p.className = 'cal-pop';
  p.innerHTML = `<div style="font-weight:800;margin:0 0 6px 6px">Add on ${esc(calFmt(ms))}</div>${CAL_ADDABLE.map(k => `<button class="mi" data-k="${k}"><i class="fa-solid fa-plus"></i> ${esc(CAL_TYPES[k][0])}</button>`).join('')}
    <label style="display:flex;gap:6px;align-items:center;margin:6px 6px 2px;font-size:12.5px;color:var(--s-mut)"><input type="checkbox" class="x"> Extra (not in the contract)</label>`;
  document.body.appendChild(p);
  const r = btn.getBoundingClientRect(); p.style.left = Math.max(10, Math.min(window.innerWidth - 260, r.left - 120)) + 'px'; p.style.top = Math.min(window.innerHeight - 320, r.bottom + 6) + 'px';
  const away = e => { if (!p.contains(e.target)) { p.remove(); document.removeEventListener('mousedown', away); } };
  setTimeout(() => document.addEventListener('mousedown', away), 0);
  p.querySelectorAll('.mi').forEach(b => b.onclick = () => { const x = p.querySelector('.x').checked; p.remove(); document.removeEventListener('mousedown', away); calAddTactic(b.dataset.k, 0, x, ms); });
}
async function calAddTactic(kind, m, extra, atMs) {
  const ci = (CAL.ctx && CAL.ctx.client) || (typeof activeClient !== 'undefined' && activeClient && calClientInfo(activeClient.id)); if (!ci || !ci.id || !kind) return null;
  if (!CAL.items.some(d => d.client_id === ci.id) && typeof PK !== 'undefined' && PK.campaign && activeClient && activeClient.id === ci.id) CAL.items = CAL.items.concat(PK.campaign.map(x => Object.assign({}, x)));
  if (atMs) m = calMonthOf(ci.start, atMs);
  if (!m) return null;
  const when = atMs ? Date.UTC(new Date(atMs).getUTCFullYear(), new Date(atMs).getUTCMonth(), new Date(atMs).getUTCDate(), 15) : calPickDay(ci, m);
  const cycle = calCycleOf(ci.start, m);
  const label = CAL_TYPES[kind] ? CAL_TYPES[kind][0] : 'Content';
  const seq = Math.max(0, ...CAL.items.filter(d => d.client_id === ci.id && (d.month_offset || 1) === m).map(d => d.seq || 1)) + 1;
  const row = { client_id: ci.id, cycle_month: cycle, month_offset: m, seq, engine: 'content', kind, name: calUniqueName(ci.id, cycle, `${label}${extra ? ' (extra)' : ''} — Month ${m}`),
    cadence: extra ? 'Extra' : 'Added by hand', cadence_type: 'one_time', auto: false, state: 'planned', extra: !!extra, due_at: new Date(when).toISOString() };
  const { data, error } = await sb.from('deliverables').insert(row).select(CAL_COLS).single();
  if (error) { showToast('Could not add it: ' + error.message, true); return null; }
  CAL.items.push(data); if (typeof PK !== 'undefined' && PK.campaign && activeClient && activeClient.id === ci.id) PK.campaign.push(Object.assign({}, data));
  try { await sb.from('plan_changes').insert({ client_id: ci.id, deliverable_id: data.id, title: `Added: ${calTitle(data)}${extra ? ' (extra)' : ''}`, to_month: m, site_result: 'Added to the plan' }); } catch (_) {}
  CAL.adding = false; if (CAL.ctx && CAL.ctx.kind === 'client') calPaintClient();
  if (typeof renderQueue === 'function' && activeClient && activeClient.id === ci.id) try { renderQueue(); } catch (_) {}
  calToast(`Added a ${label.toLowerCase()} on ${calFmt(when)} (Month ${m})${extra ? ' as an Extra' : ''}.`, 'Its topic shows up on Write content to approve. Drag it to move the day.', '', async () => {
    const { error: dErr } = await sb.from('deliverables').delete().eq('id', data.id);
    if (dErr) { showToast('Could not undo: ' + dErr.message, true); return; }
    CAL.items = CAL.items.filter(d => d.id !== data.id); if (typeof PK !== 'undefined' && PK.campaign) PK.campaign = PK.campaign.filter(d => d.id !== data.id);
    if (CAL.ctx && CAL.ctx.kind === 'client') calPaintClient(); if (typeof renderQueue === 'function') try { renderQueue(); } catch (_) {}
  });
  return data;
}
function calMenu(id, btn) {
  const d = calFind(id); if (!d) return;
  calShelfStyles();
  document.querySelectorAll('.cal-pop').forEach(x => x.remove());
  const p = document.createElement('div'); p.className = 'cal-pop';
  const content = d.engine === 'content' || CAL_ADDABLE.includes(d.kind);
  p.innerHTML = `<div style="font-weight:800;margin:0 0 6px 6px">${esc(calTitle(d))}</div>
    <button class="mi" data-a="move"><i class="fa-regular fa-calendar"></i> Move to a date…</button>
    ${content ? '<button class="mi" data-a="type"><i class="fa-solid fa-shuffle"></i> Change type…</button>' : ''}
    ${d.state === 'tray' ? `<button class="mi" data-a="back"><i class="fa-solid fa-arrow-turn-up"></i> Put back in Month ${d.month_offset || 1}</button>${d.extra && !d.topic_id ? '<button class="mi" data-a="del"><i class="fa-regular fa-trash-can"></i> Delete this extra</button>' : ''}`
      : '<button class="mi" data-a="tray"><i class="fa-solid fa-inbox"></i> Remove from the plan (to the tray)</button>'}`;
  document.body.appendChild(p);
  const r = btn.getBoundingClientRect(); p.style.left = Math.max(10, Math.min(window.innerWidth - 300, r.left - 200)) + 'px'; p.style.top = Math.min(window.innerHeight - 200, r.bottom + 6) + 'px';
  const away = e => { if (!p.contains(e.target)) { p.remove(); document.removeEventListener('mousedown', away); } };
  setTimeout(() => document.addEventListener('mousedown', away), 0);
  p.querySelectorAll('.mi').forEach(b => b.onclick = () => { const a = b.dataset.a; p.remove(); document.removeEventListener('mousedown', away);
    if (a === 'move') calMoveTo(id, btn); else if (a === 'type') calChangeType(id, btn); else if (a === 'tray') calToTray(id);
    else if (a === 'back') calMoveToMonth(id, d.month_offset || 1); else if (a === 'del') calDeleteExtra(id); });
}
async function calToTray(id) {
  const d = calFind(id); if (!d) return;
  if (calIsLive(d)) { showToast('This is already live, so it stays in the plan.', true); return; }
  const t = d.topic_id && CAL.topicStatus[d.topic_id];
  if (t && t.status === 'approved') { showToast('This piece is written and approved. Retire it on Write content first if it shouldn\'t go out.', true); return; }
  const from = { state: d.state, due_at: d.due_at || null };
  const { error } = await sb.from('deliverables').update({ state: 'tray', due_at: null }).eq('id', d.id);
  if (error) { showToast('Could not remove it: ' + error.message, true); return; }
  Object.assign(d, { state: 'tray', due_at: null }); calSyncPK(d);
  try { await sb.from('plan_changes').insert({ client_id: d.client_id, deliverable_id: d.id, title: `Removed to the tray: ${calTitle(d)}`, from_due: from.due_at, from_month: d.month_offset || 1, site_result: 'Not scheduled; the month shows it as short' }); } catch (_) {}
  calRerender(); if (typeof ctPaint === 'function') try { ctPaint(); } catch (_) {}
  calToast('Moved to "Not yet scheduled".', `Month ${d.month_offset || 1} now shows it as short. Drag it onto a month to put it back.`, '', async () => {
    const { error: e2 } = await sb.from('deliverables').update({ state: from.state, due_at: from.due_at }).eq('id', d.id);
    if (e2) { showToast('Could not undo: ' + e2.message, true); return; }
    Object.assign(d, { state: from.state, due_at: from.due_at }); calSyncPK(d); calRerender(); if (typeof ctPaint === 'function') try { ctPaint(); } catch (_) {}
  });
}
async function calDeleteExtra(id) {
  const d = calFind(id); if (!d || !d.extra || d.topic_id) return;
  if (!(await calConfirm('Delete this extra?', `"${calTitle(d)}" was added on top of the contract and nothing has been written for it.`, 'Delete it'))) return;
  const { error } = await sb.from('deliverables').delete().eq('id', d.id);
  if (error) { showToast('Could not delete it: ' + error.message, true); return; }
  CAL.items = CAL.items.filter(x => x.id !== d.id); if (typeof PK !== 'undefined' && PK.campaign) PK.campaign = PK.campaign.filter(x => x.id !== d.id);
  calRerender(); showToast('Deleted');
}
function calChangeType(id, btn) {
  const d = calFind(id); if (!d) return;
  calShelfStyles();
  const t = d.topic_id && CAL.topicStatus[d.topic_id];
  if (t && (t.status === 'drafted' || t.status === 'approved')) { showToast(`This is already written as a ${(CAL_TYPES[calTypeKey(d)] || ['piece'])[0].toLowerCase()}. Reject it on Write content first, then change the type.`, true); return; }
  document.querySelectorAll('.cal-pop').forEach(x => x.remove());
  const p = document.createElement('div'); p.className = 'cal-pop';
  p.innerHTML = `<div style="font-weight:800;margin-bottom:8px">Change "${esc(calTitle(d))}" to</div><select>${CAL_ADDABLE.filter(k => k !== calTypeKey(d)).map(k => `<option value="${k}">${esc(CAL_TYPES[k][0])}</option>`).join('')}</select> <button class="cal-btn pri" style="margin-left:6px">Change</button> <button class="cal-btn">Cancel</button>`;
  document.body.appendChild(p);
  const r = btn.getBoundingClientRect(); p.style.left = Math.max(10, Math.min(window.innerWidth - 340, r.left - 200)) + 'px'; p.style.top = Math.min(window.innerHeight - 120, r.bottom + 6) + 'px';
  const [ok, no] = p.querySelectorAll('button');
  calPopAway(p);
  no.onclick = () => p.remove();
  ok.onclick = async () => { const k = p.querySelector('select').value; p.remove(); await calApplyType(d, k); };
}
async function calApplyType(d, k) {
  const ci = calClientInfo(d.client_id), m = d.month_offset || 1;
  const items = CAL.items.filter(x => x.client_id === d.client_id);
  const { expect } = calMeters(items);
  const inM = items.filter(x => (x.month_offset || 1) === m && x.state !== 'skipped' && x.state !== 'tray' && !x.extra && x.id !== d.id && calTypeKey(x) === k).length;
  let extra = !!d.extra;
  const plan = (typeof planLabel === 'function' && activeClient && activeClient.id === d.client_id && planLabel(activeClient.tier)) || 'This plan';
  if (!extra && (expect[k] == null || inM >= expect[k])) {
    const msg = expect[k] == null ? `${plan} doesn't include ${calKindLabel(k, 2).toLowerCase()} each month.` : `${plan} includes ${expect[k]} ${calKindLabel(k, expect[k]).toLowerCase()} a month and Month ${m} already has ${inM}.`;
    if (!(await calConfirm('No room in the contract', msg + ' Change it anyway as an Extra?', 'Change it as an Extra'))) return;
    extra = true;
  }
  const from = { kind: d.kind, name: d.name, extra: !!d.extra, engine: d.engine };
  const label = CAL_TYPES[k][0];
  const patch = { kind: k, engine: 'content', extra, name: calUniqueName(d.client_id, d.cycle_month || calCycleOf(ci.start, m), `${label}${extra ? ' (extra)' : ''} — Month ${m}`) };
  const { error } = await sb.from('deliverables').update(patch).eq('id', d.id);
  if (error) { showToast('Could not change it: ' + error.message, true); return; }
  Object.assign(d, patch); calSyncPK(d);
  if (d.topic_id) { try { await sb.from('content_topics').update({ kind: k }).eq('id', d.topic_id); const pt = typeof PK !== 'undefined' && (PK.topics || []).find(x => x._id === d.topic_id); if (pt) pt.kind = k; } catch (_) {} }
  try { await sb.from('plan_changes').insert({ client_id: d.client_id, deliverable_id: d.id, title: `Changed to ${label}: ${calTitle(d)}`, from_month: m, to_month: m, site_result: `Was ${(CAL_TYPES[from.kind] || ['another type'])[0]}${extra && !from.extra ? '; now an Extra' : ''}` }); } catch (_) {}
  calRerender(); if (typeof ctPaint === 'function') try { ctPaint(); } catch (_) {}
  calToast(`Changed to ${label.toLowerCase()}${extra && !from.extra ? ' as an Extra' : ''}.`, '', '', async () => {
    const { error: e2 } = await sb.from('deliverables').update(from).eq('id', d.id);
    if (e2) { showToast('Could not undo: ' + e2.message, true); return; }
    Object.assign(d, from); calSyncPK(d);
    if (d.topic_id && from.kind) { try { await sb.from('content_topics').update({ kind: from.kind }).eq('id', d.topic_id); const pt = (PK.topics || []).find(x => x._id === d.topic_id); if (pt) pt.kind = from.kind; } catch (_) {} }
    calRerender();
  });
}
