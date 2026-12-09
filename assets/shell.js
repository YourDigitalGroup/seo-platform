// ════════════════════════════════════════════════════════════
//  APP SHELL (console V5.69.0, redesign stage 7)
//  The redesign's frame for every page:
//    • Left navigation: My Day (with a count of what needs you), Clients,
//      Calendar and, for super admins, Admin. Help and a collapse button at
//      the bottom. On phones it becomes a bottom bar. Packages, Content
//      queue, Technical fixes, Reports and Reputation are gone from the
//      sidebar: they live inside each client now (and Reputation / Partner
//      groups / Team under Admin).
//    • Clients: one searchable list of every client (filters for partner,
//      strategist, plan and status, "Mine" for strategists and AMs), so
//      nobody has to start from a partner group.
//    • Admin: Partner groups, Team & access, Reputation, and the team's
//      workload with View as.
//    • Calmer spacing everywhere: wider margins, more room between sections.
//  The old sidebar items stay in the page (hidden) so nothing that points at
//  them breaks.
// ════════════════════════════════════════════════════════════
const SH = { q: '', partner: '', strat: '', plan: '', status: 'active', mine: null, help: false };
const SH_LOGO = `<svg class="sh-logo-full" viewBox="0 0 528.89 198.75" role="img" aria-label="44i Digital"><g id="logo-g" fill="#2c4863"><path d="m125.44,125.28l-80.56,46.51c-1.79,1.03-1.79,2.69,0,3.72l38.91,22.47c1.78,1.02,4.66,1.02,6.44,0l80.57-46.52c1.78-1.02,3.23-3.52,3.23-5.58v-25.19c0-2.05-1.45-4.54-3.23-5.57l-38.91-22.46c-1.78-1.04-3.23-.21-3.23,1.86v25.17c0,2.05-1.44,4.55-3.22,5.58Z" fill="#4b9bd7" /><path d="m90.23,53.14l80.57,46.52c1.78,1.02,3.23.19,3.23-1.86v-44.93c0-2.06-1.45-4.56-3.23-5.6L90.24.77c-1.78-1.03-4.67-1.03-6.45,0l-21.8,12.58c-1.79,1.03-3.23,3.54-3.23,5.58v44.94c0,2.06,1.44,2.89,3.23,1.86l21.8-12.59c1.78-1.02,4.66-1.02,6.44,0Z" fill="#4b9bd7" /><path d="m45.36,119.7V26.68c0-2.06-1.45-2.89-3.23-1.86L3.22,47.28c-1.78,1.02-3.22,3.52-3.22,5.59v93.02c0,2.05,1.44,4.55,3.22,5.58l21.8,12.59c1.78,1.01,4.66,1.01,6.44,0l38.92-22.47c1.77-1.04,1.77-2.69,0-3.72l-21.81-12.59c-1.78-1.03-3.22-3.53-3.22-5.58Z" fill="#4b9bd7" /><path d="m292.87,139.04v-10.27c0-1.22-.87-1.92-1.91-1.92h-79.19c-2.79,0-5.22-2.43-5.22-5.22v-17.4c0-.87.35-1.74.87-2.61l59.7-73.28c.87-1.04,2.09-1.56,3.31-1.56h23.32c6.26,0,9.22,6.43,5.05,11.48l-48.39,58.31c-1.74,1.91-.7,4.18,2.09,4.18h38.47c1.04,0,1.91-.7,1.91-1.92v-22.97c0-2.78,2.26-5.22,5.22-5.22h19.49c2.96,0,5.22,2.44,5.22,5.22v22.97c0,1.22.87,1.92,1.92,1.92h13.4c2.96,0,5.39,2.43,5.39,5.22v15.66c0,2.79-2.44,5.22-5.39,5.22h-13.4c-1.05,0-1.92.7-1.92,1.92v10.27c0,2.96-2.26,5.22-5.22,5.22h-19.49c-2.96,0-5.22-2.26-5.22-5.22Z" /><path d="m439.07,139.04v-10.27c0-1.22-.87-1.92-1.91-1.92h-79.19c-2.79,0-5.22-2.43-5.22-5.22v-17.4c0-.87.35-1.74.87-2.61l59.7-73.28c.87-1.04,2.09-1.56,3.31-1.56h23.32c6.26,0,9.23,6.43,5.05,11.48l-48.38,58.31c-1.74,1.91-.7,4.18,2.09,4.18h38.47c1.04,0,1.91-.7,1.91-1.92v-22.97c0-2.78,2.26-5.22,5.22-5.22h19.5c2.96,0,5.22,2.44,5.22,5.22v22.97c0,1.22.87,1.92,1.91,1.92h13.4c2.96,0,5.4,2.43,5.4,5.22v15.66c0,2.79-2.44,5.22-5.4,5.22h-13.4c-1.04,0-1.91.7-1.91,1.92v10.27c0,2.96-2.26,5.22-5.22,5.22h-19.5c-2.96,0-5.22-2.26-5.22-5.22Z" /><path d="m498.95,139.04v-71.01c0-2.97,2.26-5.22,5.22-5.22h19.49c2.96,0,5.22,2.26,5.22,5.22v71.01c0,2.96-2.26,5.22-5.22,5.22h-19.49c-2.96,0-5.22-2.26-5.22-5.22Z" /><path d="m498.95,44.28v-12.27c0-2.96,2.26-5.21,5.22-5.21h19.49c2.96,0,5.22,2.26,5.22,5.21v12.27c0,2.96-2.26,5.22-5.22,5.22h-19.49c-2.96,0-5.22-2.26-5.22-5.22Z" /><path d="m295.93,171.93v3.89c0,5.56-2.97,8.41-9.18,8.41h-7.63c-.43,0-.78-.34-.78-.77v-19.21c0-.43.34-.8.78-.8h7.63c6.21,0,9.18,2.98,9.18,8.49Zm-4.05-.09c0-3.2-1.78-4.6-5.13-4.6h-4.06c-.19,0-.34.13-.34.32v12.56c0,.19.15.32.34.32h4.09c3.32,0,5.1-1.4,5.1-4.62v-3.97Z" /><path d="m312.69,183.45v-19.21c0-.43.34-.8.78-.8h2.45c.43,0,.78.37.78.8v19.21c0,.43-.34.77-.78.77h-2.45c-.44,0-.78-.34-.78-.77Z" /><path d="m333.45,175.88v-4c0-5.74,2.91-8.9,8.96-8.9,3.7,0,6.16,1.3,8.01,4.03.25.35.19.78-.15,1.06l-1.7,1.33c-.38.28-.84.21-1.15-.18-1.12-1.72-2.71-2.55-4.97-2.55-2.98,0-4.96,1.42-4.96,4.94v4.44c0,3.47,1.92,4.96,5.46,4.96,1.68,0,3.05-.35,3.91-.77.18-.04.25-.16.25-.35v-3.28c0-.19-.12-.31-.31-.31h-5.33c-.44,0-.78-.35-.78-.77v-1.65c0-.46.34-.81.78-.81h8.71c.44,0,.78.35.78.81v7.82c0,.69-.1,1.09-.62,1.4-1.37.87-4.32,1.64-7.82,1.64-6.18,0-9.07-3.16-9.07-8.84Z" /><path d="m367.78,183.45v-19.21c0-.43.34-.8.78-.8h2.45c.44,0,.77.37.77.8v19.21c0,.43-.34.77-.77.77h-2.45c-.44,0-.78-.34-.78-.77Z" /><path d="m404.05,164.24v2.11c0,.44-.34.78-.78.78h-4.96c-.18,0-.31.12-.31.31v16.01c0,.43-.37.77-.8.77h-2.46c-.44,0-.78-.34-.78-.77v-16.01c0-.19-.12-.31-.3-.31h-5c-.44,0-.78-.34-.78-.78v-2.11c0-.43.34-.8.78-.8h14.61c.43,0,.78.37.78.8Z" /><path d="m416.84,183.11l6.17-19.15c.1-.31.38-.52.72-.52h4.13c.34,0,.62.22.71.52l6.21,19.15c.16.56-.15,1.11-.78,1.11h-2.27c-.56,0-.81-.22-.95-.77l-.98-2.95c-.05-.19-.18-.28-.36-.28h-7.27c-.18,0-.33.12-.37.28l-.97,2.95c-.12.56-.4.77-.87.77h-2.36c-.59,0-.97-.53-.78-1.11Zm11.66-6.24c.23,0,.34-.13.28-.34l-2.79-8.66c-.1-.28-.31-.28-.41,0l-2.76,8.66c-.06.21.07.34.28.34h5.39Z" /><path d="m464.62,181.24v2.21c0,.43-.34.77-.77.77h-12.02c-.43,0-.8-.34-.8-.77v-19.21c0-.43.35-.8.77-.8h2.46c.43,0,.77.37.77.8v15.92c0,.19.15.32.34.32h8.47c.44,0,.77.34.77.77Z" /></g></svg>`;
function shIsAdmin() { return typeof dashIsAdmin === 'function' ? dashIsAdmin() : (me && me.role === 'admin'); }

// ── styles ─────────────────────────────────────────────────────────────────
function shStyles() {
  if (document.getElementById('sh-css')) return;
  const s = document.createElement('style'); s.id = 'sh-css';
  s.textContent = `
  body:not(.sh-off) .sidebar>.sb-label,body:not(.sh-off) .sidebar>.sb-item,body:not(.sh-off) .sidebar>.sb-cta,body:not(.sh-off) .sidebar>.sb-logo{display:none!important}
  body:not(.sh-off) .sidebar{width:248px;background:var(--s-card);border-right:1px solid var(--s-border);padding:22px 14px 16px;transition:width .25s cubic-bezier(.22,1,.36,1);font-family:'Manrope',system-ui,sans-serif}
  .sh-logo{display:flex;align-items:center;padding:0 10px 26px;cursor:pointer} .sh-logo svg{height:34px;width:auto;display:block} .sh-logo #logo-g{fill:var(--s-head)}
  .sh-logo .mark{display:none;width:36px;height:36px} 
  .sh-nav{display:grid;gap:4px}
  .sh-item{display:flex;align-items:center;gap:13px;width:100%;padding:11px 12px;border:0;background:none;border-radius:12px;cursor:pointer;color:var(--s-mut1,#51708d);font:600 15px/1.2 'Manrope',system-ui,sans-serif;text-align:left;transition:background .2s,color .2s;position:relative}
  .sh-item i{width:20px;text-align:center;font-size:16px;color:var(--s-faint)} .sh-item:hover{background:var(--s-sunk);color:var(--s-head)}
  .sh-item.on{background:var(--s-tint-blue);color:var(--s-head)} .sh-item.on i{color:#629AD0}
  .sh-item .bd{margin-left:auto;min-width:22px;height:22px;border-radius:99px;background:#629AD0;color:#fff;font-size:11.5px;font-weight:800;display:inline-flex;align-items:center;justify-content:center;padding:0 7px}
  .sh-div{height:1px;background:var(--s-border);margin:12px 8px}
  .sh-bottom{display:grid;gap:2px;margin-bottom:10px} .sh-bottom .sh-item{font-size:14px;padding:9px 12px}
  body.sh-collapsed:not(.sh-off) .sidebar{width:76px;padding-left:10px;padding-right:10px}
  body.sh-collapsed .sh-item{justify-content:center;padding:12px 0} body.sh-collapsed .sh-item span,body.sh-collapsed .sh-item .bd{display:none}
  body.sh-collapsed .sh-item .bd.dot{display:block;position:absolute;top:8px;right:14px;min-width:8px;width:8px;height:8px;padding:0;font-size:0}
  body.sh-collapsed .sh-logo svg.sh-logo-full{height:24px} body.sh-collapsed .sb-user-meta,body.sh-collapsed .sb-user .hbtn{display:none}
  body.sh-collapsed .sh-logo{padding:0 0 22px;justify-content:center}
  body:not(.sh-off) .sb-user{border-top:1px solid var(--s-border);padding:14px 6px 0}
  /* calmer pages */
  body:not(.sh-off) .topbar{height:68px;padding:0 36px}
  body:not(.sh-off) #home-body,body:not(.sh-off) #cal-all,body:not(.sh-off) .sh-page{max-width:1320px;margin:0 auto;padding:34px 44px 80px}
  body:not(.sh-off) .wrap{max-width:1320px;padding:0 44px}
  body:not(.sh-off) #v-package>.wrap,body:not(.sh-off) #v-package{padding-top:10px}
  .sh-page{font-family:'Manrope',system-ui,sans-serif;color:var(--s-ink)}
  .sh-page a,.dh-top a{color:#629AD0;text-decoration:none;font-weight:600} .sh-page a:hover,.dh-top a:hover{text-decoration:underline}
  .sh-eyebrow{font-size:12px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#629AD0;margin:0 0 10px}
  .sh-h1{font-size:40px;font-weight:500;letter-spacing:-.02em;line-height:1.08;color:var(--s-head);margin:0 0 10px} .sh-h1 b{font-weight:800}
  .sh-hl{background:linear-gradient(transparent 62%,rgba(162,210,156,.75) 62%,rgba(162,210,156,.75) 88%,transparent 88%);padding:0 2px}
  .sh-lead{font-size:17px;color:var(--s-mut);margin:0 0 32px;max-width:720px}
  .sh-filters{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin:0 0 14px}
  .sh-in{border:1px solid var(--s-border);background:var(--s-card);color:var(--s-ink);border-radius:999px;padding:10px 16px;font:inherit;font-size:14px;min-width:0}
  .sh-in.q{flex:1 1 280px} select.sh-in{flex:0 1 210px;cursor:pointer}
  .sh-chips{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 26px}
  .sh-chip{border:0;border-radius:999px;padding:8px 15px;font:inherit;font-size:13.5px;font-weight:700;background:var(--s-card);box-shadow:inset 0 0 0 1.5px var(--s-border);color:var(--s-ink);cursor:pointer}
  .sh-chip.on{background:#2C4863;color:#fff;box-shadow:none} .sh-chip small{opacity:.7;font-weight:600;margin-left:5px}
  .sh-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:20px}
  .sh-card{background:var(--s-card);border:1px solid var(--s-border);border-radius:22px;padding:22px 24px;box-shadow:0 1px 0 rgba(44,72,99,.04),0 10px 30px -18px rgba(44,72,99,.18);cursor:pointer;transition:transform .2s,box-shadow .2s}
  .sh-card:hover{transform:translateY(-2px);box-shadow:0 18px 36px -20px rgba(44,72,99,.35)}
  .sh-card h4{margin:0 0 4px;font-size:17px;font-weight:800;color:var(--s-head)} .sh-card .g{font-size:13px;color:var(--s-mut)}
  .sh-st{display:inline-flex;border-radius:99px;padding:3px 10px;font-size:12px;font-weight:700;background:var(--s-sunk);color:var(--s-mut)} .sh-st.warn{background:var(--s-tint-warn);color:var(--s-warn-text)} .sh-st.bad{background:var(--s-tint-crit);color:#C0392B} .sh-st.blue{background:var(--s-tint-blue);color:var(--s-blue-text)}
  .sh-tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:20px;margin:0 0 44px}
  .sh-tile{display:flex;flex-direction:column;align-items:flex-start;justify-content:flex-start;background:var(--s-card);border:1px solid var(--s-border);border-radius:22px;padding:24px;cursor:pointer;transition:transform .2s,box-shadow .2s;text-align:left;font:inherit;color:inherit}
  .sh-tile:hover{transform:translateY(-2px);box-shadow:0 18px 36px -20px rgba(44,72,99,.35)}
  .sh-tile .ic{width:46px;height:46px;border-radius:14px;background:var(--s-tint-blue);color:#629AD0;display:flex;align-items:center;justify-content:center;font-size:19px;margin-bottom:16px}
  .sh-tile b{display:block;font-size:17px;color:var(--s-head);margin-bottom:4px} .sh-tile span{font-size:14px;color:var(--s-mut)}
  .sh-sec{margin:0 0 44px} .sh-sec h2{font-size:26px;font-weight:500;color:var(--s-head);margin:0 0 6px;letter-spacing:-.01em} .sh-sec h2 b{font-weight:800} .sh-sec>p{color:var(--s-mut);margin:0 0 18px;font-size:14.5px}
  .sh-tbl{width:100%;border-collapse:collapse;background:var(--s-card);border:1px solid var(--s-border);border-radius:22px;overflow:hidden;font-size:14px}
  .sh-tbl th{text-align:left;font-size:11.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--s-mut);padding:16px 20px;border-bottom:1px solid var(--s-border)}
  .sh-tbl td{padding:16px 20px;border-bottom:1px solid var(--s-border)} .sh-tbl tr:last-child td{border-bottom:0} .sh-tbl .num{text-align:right}
  body:not(.sh-off) #v-app a:not([class]){color:#629AD0;text-decoration:none;font-weight:600} body:not(.sh-off) #v-app a:not([class]):hover{text-decoration:underline}
  .sh-btn{border:0;border-radius:999px;padding:8px 15px;font:inherit;font-weight:700;font-size:13px;background:var(--s-card);color:var(--s-ink);box-shadow:inset 0 0 0 1.5px var(--s-border);cursor:pointer;display:inline-flex;gap:7px;align-items:center}
  .sh-btn:hover{box-shadow:inset 0 0 0 1.5px #629AD0} .sh-btn.pri{background:#629AD0;color:#fff;box-shadow:none}
  .sh-empty{padding:40px;text-align:center;color:var(--s-mut);background:var(--s-card);border:1px dashed var(--s-border);border-radius:22px}
  .sh-help{position:fixed;top:0;right:0;bottom:0;width:min(420px,100vw);z-index:85;background:var(--s-card);box-shadow:-20px 0 60px -20px rgba(15,27,40,.4);padding:26px 28px;overflow:auto;font-family:'Manrope',system-ui,sans-serif;animation:topSlide .22s both}
  .sh-help h3{margin:0 0 14px;font-size:20px;color:var(--s-head)} .sh-help ol,.sh-help ul{padding-left:20px;line-height:1.6;font-size:14px;color:var(--s-ink)} .sh-help .howto{background:none;border:0;padding:0}
  /* ── V5.82.0: quiet scrollbars (thin, rounded, themed) ── */
  body:not(.sh-off),body:not(.sh-off) *{scrollbar-width:thin;scrollbar-color:var(--s-faint2) transparent}
  body:not(.sh-off) ::-webkit-scrollbar{width:10px;height:10px;background:transparent}
  body:not(.sh-off) ::-webkit-scrollbar-track{background:transparent}
  body:not(.sh-off) ::-webkit-scrollbar-thumb{background-color:var(--s-faint2);border-radius:999px;border:3px solid transparent;background-clip:padding-box}
  body:not(.sh-off) ::-webkit-scrollbar-thumb:hover{background-color:var(--s-faint)}
  body:not(.sh-off) ::-webkit-scrollbar-corner{background:transparent}
  /* ── V5.82.0: dark mode, one blue family (hue 220) ── */
  body[data-theme=dark]:not(.sh-off){background:radial-gradient(1100px 620px at 18% -12%,rgba(64,103,181,.12),transparent 62%),radial-gradient(900px 560px at 100% -6%,rgba(64,103,181,.08),transparent 60%),var(--s-canvas);background-attachment:fixed}
  body[data-theme=dark]:not(.sh-off) .canvas,body[data-theme=dark]:not(.sh-off) .main{background:transparent}
  body[data-theme=dark]:not(.sh-off) .sidebar{background:var(--sb-bg)}
  body[data-theme=dark]:not(.sh-off) .topbar{backdrop-filter:saturate(1.3) blur(14px);-webkit-backdrop-filter:saturate(1.3) blur(14px)}
  body[data-theme=dark]:not(.sh-off) :is(.sh-card,.sh-tile,.dh-card,.dh-kpi,.md-kpi,.dh-acct,.widget,.sh-tbl,.cal-col,.cal-day,.su2-card,.ct-card,.cs-head){box-shadow:inset 0 1px 0 rgba(160,186,238,.05),0 24px 48px -30px rgba(0,0,0,.9)}
  body[data-theme=dark]:not(.sh-off) .md-hero,body[data-theme=dark]:not(.sh-off) .md-greet{background:radial-gradient(760px 420px at 88% -25%,rgba(94,130,201,.20),transparent 62%),linear-gradient(135deg,#162441 0%,#0F182C 100%);border:1px solid #202B41;box-shadow:inset 0 1px 0 rgba(160,186,238,.08),0 40px 80px -40px rgba(0,0,0,.95)}
  body[data-theme=dark]:not(.sh-off) .md-hero::after{background:radial-gradient(circle,rgba(94,130,201,.18),transparent 70%)}
  body[data-theme=dark]:not(.sh-off) .md-hero .md-today,body[data-theme=dark]:not(.sh-off) .md-hero ol,body[data-theme=dark]:not(.sh-off) .md-hero ul{background:rgba(6,12,24,.35);border-color:#202B41}
  body[data-theme=dark]:not(.sh-off) .dh-kpi.navy{background:linear-gradient(135deg,#162441,#0F182C);border-color:#253A65}
  body[data-theme=dark]:not(.sh-off) :is(.dh-switch button.on,.sh-chip.on,.cal-seg button.on,.ap-tabs button.on,#v-group .ttab.active,#v-rep .rep-f.on){background:linear-gradient(180deg,#253A65,#1C2D4F);color:#fff;box-shadow:inset 0 1px 0 rgba(160,186,238,.14)}
  body[data-theme=dark]:not(.sh-off) :is(.cal-toast,#viewas-bar){background:linear-gradient(135deg,#162441,#0F182C);border:1px solid #253A65}
  body[data-theme=dark]:not(.sh-off) .shl-side{background:radial-gradient(700px 500px at 90% -10%,rgba(94,130,201,.18),transparent 60%),linear-gradient(160deg,#121D33 0%,#0B1221 60%,#060C18 100%)}
  body[data-theme=dark]:not(.sh-off) :is(.sh-btn.pri,.top-new,.dh-btn:not(.ghost),.cal-btn.pri,.lbtn,.sf-btn:not(.ghost):not(.skip),.md-hero .go){background:linear-gradient(180deg,#5E82C9,#4067B5);color:#fff;box-shadow:inset 0 1px 0 rgba(255,255,255,.16),0 8px 20px -10px rgba(64,103,181,.8)}
  body[data-theme=dark]:not(.sh-off) :is(.dh-eyebrow,.sh-eyebrow,.sf-sec,.sf-eyebrow,.cs-eyebrow,.su2-eyebrow){color:#8FA9E0}
  body[data-theme=dark]:not(.sh-off) :is(.md-hero h2 strong,.dh-h1 strong,.sh-hl,.sf-h strong)::after{background:#4067B5}
  body[data-theme=dark]:not(.sh-off){--blue:#5E82C9;--blue-bright:#6E90D2;--blue-deep:#4067B5;--blue-glow:#A0BAEE}
  body[data-theme=dark]:not(.sh-off) :is(.cs-next,#setup-banner .sf-btn,.ct-btn:not(.ghost),.pb-btn:not(.ghost),.rr-btn:not(.ghost),.su2-btn:not(.ghost),#modal .mbtn.primary,.add-btn,.mbtn.primary,.qgen,.run,.f button:not(.g)){background:linear-gradient(180deg,#5E82C9,#4067B5)!important;color:#fff;box-shadow:inset 0 1px 0 rgba(255,255,255,.16),0 8px 20px -10px rgba(64,103,181,.75)}
  body[data-theme=dark]:not(.sh-off) :is(.cs-step.on .n,.cal-col h4 .now,.sh-item .bd,.dm-mode button.on,.ttab.active,.abtn.open){background:#4067B5!important;border-color:#5E82C9!important;color:#fff}
  body[data-theme=dark]:not(.sh-off) :is(#setup-banner .sfb.todo){border-color:#2E4675;background:linear-gradient(180deg,rgba(64,103,181,.14),rgba(64,103,181,.06))}
  body[data-theme=dark]:not(.sh-off) .cal-col.now{border-color:#3A5A99;box-shadow:inset 0 0 0 1px #3A5A99}
  body[data-theme=dark]:not(.sh-off) .cal-pop,body[data-theme=dark]:not(.sh-off) .top-pal,body[data-theme=dark]:not(.sh-off) .top-drawer{box-shadow:inset 0 1px 0 rgba(160,186,238,.06),0 30px 60px -20px rgba(0,0,0,.9)}
  @media (max-width:900px){
    body:not(.sh-off) .sidebar{display:flex!important;position:fixed;top:auto;bottom:0;left:0;right:0;height:64px;width:auto!important;flex-direction:row;padding:0 6px!important;border-right:0;border-top:1px solid var(--s-border);z-index:70}
    body:not(.sh-off) .sidebar>*:not(.sh-nav){display:none!important}
    .sh-nav{display:flex;flex:1;gap:2px} .sh-div{display:none}
    .sh-nav .sh-item{flex:1;flex-direction:column;gap:4px;padding:8px 2px;font-size:11px;justify-content:center} body.sh-collapsed .sh-nav .sh-item span{display:inline} .sh-nav .sh-item .bd{position:absolute;top:4px;right:18%;min-width:18px;height:18px;font-size:10px}
    body:not(.sh-off) .main{padding-bottom:calc(84px + env(safe-area-inset-bottom))}
    body:not(.sh-off) .sidebar{height:calc(64px + env(safe-area-inset-bottom))!important;padding-bottom:env(safe-area-inset-bottom)!important}
    body:not(.sh-off) #v-app{overflow-x:clip}
    .sh-tbl{display:block;overflow-x:auto;-webkit-overflow-scrolling:touch;white-space:nowrap}
    body:not(.sh-off) #home-body,body:not(.sh-off) #cal-all,body:not(.sh-off) .sh-page{padding:22px 16px 40px} body:not(.sh-off) .topbar{padding:0 16px} body:not(.sh-off) .wrap{padding:0 16px}
    .sh-h1{font-size:30px}
  }
  @media (max-width:640px){
    .sh-filters>.sh-in,.sh-filters>select.sh-in{flex:1 1 100%!important;width:100%;min-width:0}
    .sh-filters>select.sh-in{flex:1 1 calc(50% - 6px)!important;width:auto}
  }
  `;
  document.head.appendChild(s);
}

// ── sidebar ────────────────────────────────────────────────────────────────
function shMount() {
  const side = document.querySelector('.sidebar'); if (!side || document.getElementById('sh-nav')) return;
  shStyles();
  try { if (localStorage.getItem('seop_nav_collapsed') === '1') document.body.classList.add('sh-collapsed'); } catch (_) {}
  const logo = document.createElement('div'); logo.className = 'sh-logo'; logo.innerHTML = SH_LOGO; logo.onclick = () => navigate('home');
  const nav = document.createElement('nav'); nav.id = 'sh-nav'; nav.className = 'sh-nav'; nav.setAttribute('aria-label', 'Main');
  nav.innerHTML = `<button class="sh-item" data-v="home" onclick="navigate('home')" title="My Day"><i class="fa-regular fa-sun"></i><span>My Day</span><b class="bd" id="sh-badge" style="display:none"></b></button>
    <button class="sh-item" data-v="clients" onclick="navigate('clients')" title="Clients"><i class="fa-regular fa-address-book"></i><span>Clients</span></button>
    <button class="sh-item" data-v="calendar" onclick="navigate('calendar')" title="Calendar"><i class="fa-regular fa-calendar"></i><span>Calendar</span></button>
    <div class="sh-div" id="sh-admin-div"></div>
    <button class="sh-item" data-v="admin" id="sh-admin" onclick="navigate('admin')" title="Admin"><i class="fa-solid fa-screwdriver-wrench"></i><span>Admin</span></button>`;
  const bottom = document.createElement('div'); bottom.className = 'sh-bottom';
  bottom.innerHTML = `<button class="sh-item" onclick="shHelp()" title="Help"><i class="fa-regular fa-circle-question"></i><span>Help</span></button>
    <button class="sh-item" onclick="shCollapse()" title="Collapse menu" id="sh-col"><i class="fa-solid fa-angles-left"></i><span>Collapse menu</span></button>`;
  side.insertBefore(logo, side.firstChild); logo.after(nav);
  const user = side.querySelector('.sb-user'); side.insertBefore(bottom, user || null);
  shPaintCollapse();
  // pages
  const canvas = document.getElementById('canvas');
  if (canvas && !document.getElementById('v-clients')) {
    const v1 = document.createElement('div'); v1.id = 'v-clients'; v1.style.display = 'none'; v1.innerHTML = '<div class="sh-page" id="sh-clients"></div>';
    const v2 = document.createElement('div'); v2.id = 'v-admin'; v2.style.display = 'none'; v2.innerHTML = '<div class="sh-page" id="sh-admin-body"></div>';
    canvas.appendChild(v1); canvas.appendChild(v2);
  }
}
function shPaintCollapse() { const b = document.getElementById('sh-col'); if (!b) return; const c = document.body.classList.contains('sh-collapsed'); b.innerHTML = `<i class="fa-solid ${c ? 'fa-angles-right' : 'fa-angles-left'}"></i><span>${c ? 'Expand menu' : 'Collapse menu'}</span>`; b.title = c ? 'Expand menu' : 'Collapse menu'; }
function shCollapse() { document.body.classList.toggle('sh-collapsed'); try { localStorage.setItem('seop_nav_collapsed', document.body.classList.contains('sh-collapsed') ? '1' : '0'); } catch (_) {} shPaintCollapse(); }
function shActive(view) {
  const map = { home: 'home', clients: 'clients', group: 'clients', package: 'clients', calendar: 'calendar', admin: 'admin', groups: 'admin', team: 'admin', reputation: 'admin' };
  const k = map[view] || '';
  document.querySelectorAll('.sh-item[data-v]').forEach(b => b.classList.toggle('on', b.dataset.v === k));
  const ad = shIsAdmin();
  ['sh-admin', 'sh-admin-div'].forEach(id => { const e = document.getElementById(id); if (e) e.style.display = ad ? '' : 'none'; });
}
function shBadge(n) { const b = document.getElementById('sh-badge'); if (!b) return; b.textContent = n > 99 ? '99+' : String(n); b.style.display = n ? '' : 'none'; b.classList.toggle('dot', !!n); }
function shCountNeeds(rows) {
  try {
    const person = dashPerson(), team = dashTeamOf(person);
    const mine = shIsAdmin() && !me.viewing ? rows : dashMine(rows, team, person);
    return mine.filter(r => { const n = dashNext(r); return n.lane === 'blocked' || n.lane === 'ending' || r.dl.overdue || r.dl.today || r.topics_waiting; }).length;
  } catch (_) { return 0; }
}

// ── help panel ─────────────────────────────────────────────────────────────
function shHelp() {
  const old = document.getElementById('sh-help'); if (old) { old.remove(); return; }
  const p = document.createElement('div'); p.id = 'sh-help'; p.className = 'sh-help'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'Help');
  let body = '';
  if (currentView === 'package') {
    const n = typeof _ptab !== 'undefined' && _ptab !== 'all' ? _ptab : 1;
    const h = document.querySelector(`#ptab-${n} .howto`);
    body = h ? h.innerHTML : '';
  }
  const GEN = {
    home: '<p><b>My Day</b> lists your clients by what needs doing first. The navy card says where to start. Each client card has one "Next" button that does the most important thing.</p><ul><li>Drag items in <b>This week</b> to another day. Scheduled posts on connected sites move too.</li><li>Clients that are on track are folded into one line at the bottom.</li><li>Press <b>/</b> to search for any client, partner or piece of content.</li></ul>',
    clients: '<p><b>Clients</b> is every client in one list. Filter by partner, strategist, plan or status, or search by name or website. Click a card to open the client at its next step.</p>',
    calendar: '<p><b>Calendar</b> shows every tactic by day. Drag a card to another day; the client\'s website follows. Click a client name to filter to just that client.</p>',
    admin: '<p><b>Admin</b> holds the setup only super admins need: partner groups, who can sign in, reputation across clients, and each person\'s workload (with View as).</p>',
  };
  p.innerHTML = `<div style="display:flex;align-items:center;gap:10px;margin-bottom:6px"><h3 style="flex:1;margin:0">Help</h3><button class="sh-btn" onclick="document.getElementById('sh-help').remove()" aria-label="Close"><i class="fa-solid fa-xmark"></i></button></div>
    <div style="font-size:14.5px;line-height:1.6">${body || GEN[currentView] || GEN.home}</div>
    <p style="font-size:13px;color:var(--s-mut);margin-top:20px">Shortcuts: <b>/</b> or <b>Ctrl+K</b> search · <b>c c</b> call coach (in the intake).</p>`;
  document.body.appendChild(p);
}

// ── Clients page ───────────────────────────────────────────────────────────
async function shRenderClients() {
  const el = document.getElementById('sh-clients'); if (!el) return;
  if (!el.innerHTML) el.innerHTML = '<div class="sh-empty"><i class="fa-solid fa-circle-notch fa-spin"></i> Loading clients…</div>';
  let rows = [], all = [];
  try { [rows, all] = await Promise.all([dashLoad(), topLoadClients()]); }
  catch (e) { el.innerHTML = `<div class="sh-empty">Couldn't load clients: ${esc(e.message)}</div>`; return; }
  const person = dashPerson(), team = dashTeamOf(person);
  if (SH.mine === null) SH.mine = !shIsAdmin() && (team === 'seo' || team === 'am');
  const byId = {}; rows.forEach(r => { byId[r.id] = r; });
  const endDays = r => r && r.end && !r.evergreen ? Math.round((Date.parse(r.end) - Date.now()) / 864e5) : null;
  const statusOf = (c, r) => { const s = c.status || 'active'; if (s === 'active') { const d = endDays(r); return d != null && d <= 45 ? 'ending' : 'active'; } if (s === 'suspended') return 'paused'; if (s === 'churned') return 'ended'; return s; };
  let list = all.map(c => ({ c, r: byId[c.id], st: statusOf(c, byId[c.id]) }));
  if (SH.mine) list = list.filter(x => team === 'am' ? (x.r && x.r.am_email && x.r.am_email === String(person.email || '').toLowerCase()) : x.c.strategist_id === person.id);
  const q = SH.q.toLowerCase().trim();
  const base = list.filter(x => (!q || [x.c.name, x.c.url, topGroupName(x.c.partner_group_id), topStratName(x.c.strategist_id)].join(' ').toLowerCase().includes(q))
    && (!SH.partner || x.c.partner_group_id === SH.partner) && (!SH.strat || (SH.strat === '__none' ? !x.c.strategist_id : x.c.strategist_id === SH.strat)) && (!SH.plan || x.c.tier === SH.plan));
  const STAT = [['all', 'All'], ['active', 'Active'], ['ending', 'Ending soon'], ['onboarding', 'Onboarding'], ['paused', 'Paused'], ['ended', 'Ended']];
  const count = k => k === 'all' ? base.length : k === 'active' ? base.filter(x => x.st === 'active' || x.st === 'ending').length : base.filter(x => x.st === k).length;
  const shown = base.filter(x => SH.status === 'all' || (SH.status === 'active' ? (x.st === 'active' || x.st === 'ending') : x.st === SH.status)).sort((a, b) => String(a.c.name || a.c.url).localeCompare(String(b.c.name || b.c.url)));
  const groups = (typeof GROUPS !== 'undefined' && GROUPS || []).slice().sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const strats = (typeof STRATEGISTS !== 'undefined' && STRATEGISTS || []);
  const plans = [...new Set(all.map(c => c.tier).filter(Boolean))];
  const card = (x, i) => {
    if (x.r && typeof dashClientCard === 'function') return dashClientCard(x.r, dashNext(x.r), i);
    const lab = { onboarding: ['blue', 'Onboarding'], paused: ['warn', 'Paused'], ended: ['', 'Ended'], suspended: ['warn', 'Paused'] }[x.st] || ['', x.st];
    return `<div class="dh-acct md-card" onclick="topOpenClient('${esc(x.c.id)}')"><div style="display:flex;gap:8px;justify-content:space-between;align-items:flex-start"><div style="min-width:0"><h4>${esc(x.c.name || x.c.url)}</h4><div class="g">${esc(topGroupName(x.c.partner_group_id))} · ${esc(typeof planLabel === 'function' ? planLabel(x.c.tier) : x.c.tier || '')}</div></div><span class="sh-st ${lab[0]}">${esc(lab[1])}</span></div>
      <div class="row2">${esc(topHost(x.c.url))} · ${esc(topStratName(x.c.strategist_id) || 'No strategist')}</div>
      <div class="md-next"><span class="lbl">Next</span><span class="tx">${x.st === 'paused' ? 'Paused. Resume it from Report and renew.' : x.st === 'ended' ? 'Contract ended.' : 'Finish setting it up.'}</span><button class="dh-btn" onclick="event.stopPropagation();topOpenClient('${esc(x.c.id)}')">Open <i class="fa-solid fa-arrow-right"></i></button></div></div>`;
  };
  el.innerHTML = `<div class="sh-eyebrow">${SH.mine ? 'Your clients' : 'Every client'}</div><h1 class="sh-h1"><b class="sh-hl">${shown.length}</b> client${shown.length === 1 ? '' : 's'}</h1>
    <p class="sh-lead">Search or filter, then click a client to open it at its next step.${shIsAdmin() || team === 'digital' ? ` <a href="#" onclick="event.preventDefault();navigate('reputation')">Reviews across every client</a>` : ''}</p>
    <div class="sh-filters"><input class="sh-in q" id="sh-q" placeholder="Search by name, website, partner or strategist" value="${esc(SH.q)}" oninput="SH.q=this.value;clearTimeout(SH.qt);SH.qt=setTimeout(shRenderClients,200)">
      <select class="sh-in" onchange="SH.partner=this.value;shRenderClients()"><option value="">Every partner</option>${groups.map(g => `<option value="${esc(g.id)}"${SH.partner === g.id ? ' selected' : ''}>${esc(g.name)}</option>`).join('')}</select>
      <select class="sh-in" onchange="SH.strat=this.value;shRenderClients()"><option value="">Every strategist</option><option value="__none"${SH.strat === '__none' ? ' selected' : ''}>No strategist yet</option>${strats.map(s => `<option value="${esc(s.id)}"${SH.strat === s.id ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
      <select class="sh-in" style="flex-basis:150px" onchange="SH.plan=this.value;shRenderClients()"><option value="">Every plan</option>${plans.map(p => `<option value="${esc(p)}"${SH.plan === p ? ' selected' : ''}>${esc(typeof planLabel === 'function' ? planLabel(p) : p)}</option>`).join('')}</select>
      ${team === 'seo' || team === 'am' || me.viewing ? `<button class="sh-chip ${SH.mine ? 'on' : ''}" onclick="SH.mine=!SH.mine;shRenderClients()">${SH.mine ? '<i class="fa-solid fa-check"></i> ' : ''}Mine only</button>` : ''}</div>
    <div class="sh-chips">${STAT.map(([k, l]) => `<button class="sh-chip ${SH.status === k ? 'on' : ''}" onclick="SH.status='${k}';shRenderClients()">${l}<small>${count(k)}</small></button>`).join('')}</div>
    ${shown.length ? `<div class="dh-accts sh-cards">${shown.map(card).join('')}</div>` : `<div class="sh-empty">No clients match. <a href="#" onclick="event.preventDefault();Object.assign(SH,{q:'',partner:'',strat:'',plan:'',status:'all'});shRenderClients()">Clear the filters</a></div>`}`;
  const qi = document.getElementById('sh-q'); if (qi && document.activeElement !== qi && SH.focusQ) { qi.focus(); qi.setSelectionRange(qi.value.length, qi.value.length); }
}

// ── Admin page ─────────────────────────────────────────────────────────────
async function shRenderAdmin() {
  const el = document.getElementById('sh-admin-body'); if (!el) return;
  if (!shIsAdmin()) { el.innerHTML = '<div class="sh-empty">Admin is for super admins.</div>'; return; }
  let rows = [];
  try { rows = await dashLoad(); } catch (e) { rows = []; }
  const people = (USERS || []).slice().sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const sum = (m, f) => m.reduce((s, r) => s + (f(r) || 0), 0);
  const seo = people.filter(u => dashTeamOf(u) === 'seo').map(u => { const m = dashMine(rows, 'seo', u); return { u, n: m.length, overdue: sum(m, r => r.dl.overdue), week: sum(m, r => r.dl.week), approve: sum(m, r => r.to_approve), topics: sum(m, r => r.topics_waiting), done: sum(m, r => r.live_month + r.dl.delivered_month) }; });
  const ams = people.filter(u => dashTeamOf(u) === 'am').map(u => { const m = dashMine(rows, 'am', u); return { u, n: m.length, setup: m.filter(r => !['Set up', 'Live'].includes(dashSetupStage(r)[1])).length, overdue: sum(m, r => r.dl.overdue) }; });
  const unassigned = rows.filter(r => !r.strategist_id);
  const view = u => `<button class="sh-btn" onclick="dashViewAs('${esc(u.id)}')"><i class="fa-regular fa-eye"></i> View as</button>`;
  const tile = (icon, title, text, js) => `<button class="sh-tile" onclick="${js}"><div class="ic"><i class="${icon}"></i></div><b>${title}</b><span>${text}</span></button>`;
  el.innerHTML = `<div class="sh-eyebrow">Admin</div><h1 class="sh-h1">Run the <b class="sh-hl">platform</b></h1><p class="sh-lead">Partners, people and access, and how the team's work is spread.</p>
    <div class="sh-tiles">${tile('fa-solid fa-handshake', 'Partner groups', `${(typeof GROUPS !== 'undefined' && GROUPS || []).length} white-label partners, their brands and account managers`, "navigate('groups')")}
      ${tile('fa-solid fa-user-shield', 'Team &amp; access', 'Who can sign in, roles, dashboards, the classic design switch and platform keys', "navigate('team')")}
      ${tile('fa-solid fa-star', 'Reputation', 'Ratings and reviews across every client, checked daily', "navigate('reputation')")}
      ${tile('fa-solid fa-chart-column', 'Report check', 'Every client\'s report for the month and anything that looks off', "DASH.team='digital';navigate('home')")}</div>
    <section class="sh-sec"><h2>SEO <b>strategists</b></h2><p>Each person's clients and where their week stands.${unassigned.length ? ` <span class="sh-st bad">${unassigned.length} client${unassigned.length > 1 ? 's have' : ' has'} no strategist</span>` : ''}</p>
      <table class="sh-tbl"><thead><tr><th>Person</th><th class="num">Clients</th><th class="num">Overdue</th><th class="num">Due this week</th><th class="num">Topics to approve</th><th class="num">Drafts to review</th><th class="num">Done this month</th><th></th></tr></thead><tbody>
      ${seo.map(x => `<tr><td><b>${esc(x.u.name)}</b></td><td class="num">${x.n}</td><td class="num" style="${x.overdue ? 'color:#C0392B;font-weight:800' : ''}">${x.overdue}</td><td class="num">${x.week}</td><td class="num">${x.topics}</td><td class="num">${x.approve}</td><td class="num">${x.done}</td><td style="text-align:right">${view(x.u)}</td></tr>`).join('') || '<tr><td colspan="8">No SEO strategists yet.</td></tr>'}</tbody></table></section>
    <section class="sh-sec"><h2>Account <b>managers</b></h2><p>Accounts per person, how many are still being set up, and anything overdue.</p>
      <table class="sh-tbl"><thead><tr><th>Person</th><th class="num">Accounts</th><th class="num">In setup</th><th class="num">Overdue</th><th></th></tr></thead><tbody>
      ${ams.map(x => `<tr><td><b>${esc(x.u.name)}</b></td><td class="num">${x.n}</td><td class="num">${x.setup}</td><td class="num" style="${x.overdue ? 'color:#C0392B;font-weight:800' : ''}">${x.overdue}</td><td style="text-align:right">${view(x.u)}</td></tr>`).join('') || '<tr><td colspan="5">No account managers yet.</td></tr>'}</tbody></table></section>
    <section class="sh-sec"><h2>See it as <b>someone else</b></h2><p>Every screen exactly as that person sees it. A banner at the top takes you back.</p>
      <select class="sh-in" style="min-width:320px" onchange="if(this.value)dashViewAs(this.value)"><option value="">Pick a person…</option>${people.filter(u => u.id !== ((typeof REAL_ME !== 'undefined' && REAL_ME) || me).id).map(u => `<option value="${esc(u.id)}">${esc(u.name)} · ${esc(DASH_TEAMS[dashTeamOf(u)] || '')}</option>`).join('')}</select></section>`;
}

// ── sign in (V5.75.0) ──────────────────────────────────────────────────────
// The sign-in screen in the new design. The email, password, error and
// button elements are moved, not recreated, so doLogin and its Enter key
// keep working exactly as before.
function shLogin() {
  const v = document.getElementById('v-login'); if (!v || v.dataset.sh) return;
  const em = document.getElementById('l-email'), pw = document.getElementById('l-pass'), er = document.getElementById('l-err'), bt = document.getElementById('l-btn');
  if (!em || !pw || !er || !bt) return;
  const foot = (v.querySelector('.login-foot') || {}).textContent || '';
  const ver = (foot.match(/V\d+\.\d+\.\d+/) || [''])[0];
  v.dataset.sh = '1';
  const st = document.createElement('style'); st.id = 'shl-css';
  st.textContent = `
  body:not(.sh-off) #v-login{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);min-height:100vh;background:var(--s-canvas);font-family:'Manrope',system-ui,sans-serif}
  .shl-side{position:relative;overflow:hidden;background:#2C4863;color:#fff;padding:48px 56px;display:flex;flex-direction:column;justify-content:space-between;gap:40px}
  .shl-side::after{content:"";position:absolute;right:-160px;top:-160px;width:480px;height:480px;border-radius:50%;background:radial-gradient(circle,rgba(98,154,208,.38),transparent 70%);pointer-events:none}
  .shl-side::before{content:"";position:absolute;left:-120px;bottom:-140px;width:380px;height:380px;border-radius:50%;background:radial-gradient(circle,rgba(162,210,156,.16),transparent 70%);pointer-events:none}
  .shl-side>*{position:relative;z-index:1}
  .shl-logo svg{height:44px;width:auto;display:block} .shl-logo svg g{fill:#fff}
  .shl-eyebrow{font-size:12px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#B1CCE7;margin:0 0 14px}
  .shl-side h1{margin:0 0 18px;font-size:52px;line-height:1.04;font-weight:500;letter-spacing:-.025em;color:#fff;max-width:520px}
  .shl-side h1 strong{font-weight:800;position:relative;z-index:0;white-space:nowrap} .shl-side h1 strong::after{content:"";position:absolute;left:-3px;right:-5px;bottom:.06em;height:.26em;background:#629AD0;z-index:-1;transform:skewX(-12deg)}
  .shl-side p{margin:0;color:#C3D4E5;font-size:17px;line-height:1.55;max-width:460px}
  .shl-pts{list-style:none;margin:34px 0 0;padding:0;display:flex;flex-direction:column;gap:14px}
  .shl-pts li{display:flex;gap:14px;align-items:center;font-size:15px;color:#E4EDF6;font-weight:600}
  .shl-pts li i{width:36px;height:36px;border-radius:12px;background:rgba(255,255,255,.1);display:flex;align-items:center;justify-content:center;color:#A2D29C;font-size:15px;flex:none}
  .shl-small{font-size:12.5px;color:#8FA9C2}
  .shl-main{display:flex;align-items:center;justify-content:center;padding:48px 32px}
  .shl-card{width:100%;max-width:420px}
  .shl-card .shl-mlogo{display:none}
  .shl-card h2{margin:0 0 8px;font-size:40px;line-height:1.08;font-weight:500;letter-spacing:-.02em;color:var(--s-head)}
  .shl-card h2 strong{font-weight:800;position:relative;z-index:0} .shl-card h2 strong::after{content:"";position:absolute;left:-3px;right:-5px;bottom:.06em;height:.26em;background:#A2D29C;z-index:-1;transform:skewX(-12deg)}
  .shl-card .lead{margin:0 0 30px;color:var(--s-mut);font-size:15.5px;line-height:1.5}
  .shl-f{display:flex;flex-direction:column;gap:7px;margin:0 0 18px}
  .shl-f label{font-size:14px;font-weight:700;color:var(--s-ink)}
  .shl-f .in{position:relative}
  body:not(.sh-off) .shl-f input{width:100%;box-sizing:border-box;font:inherit;font-size:16px;padding:14px 16px;border:1.5px solid var(--s-border);border-radius:14px;background:var(--s-card);color:var(--s-ink);transition:border-color .15s,box-shadow .15s}
  body:not(.sh-off) .shl-f input::placeholder{color:var(--s-mut);opacity:.7}
  body:not(.sh-off) .shl-f input:focus{outline:none;border-color:#629AD0;box-shadow:0 0 0 4px rgba(98,154,208,.18)}
  body:not(.sh-off) .shl-f #l-pass{padding-right:52px}
  .shl-eye{position:absolute;right:8px;top:50%;transform:translateY(-50%);width:38px;height:38px;border:0;border-radius:10px;background:transparent;color:var(--s-mut);cursor:pointer;font-size:15px}
  .shl-eye:hover{background:var(--s-sunk);color:var(--s-ink)}
  .shl-caps{display:none;font-size:12.5px;color:#B7791F;font-weight:600;gap:6px;align-items:center} .shl-caps.on{display:flex}
  body:not(.sh-off) #v-login .lerr{font-size:14px;color:#B42318;background:#FDECEA;border-radius:12px;padding:11px 14px;margin:0 0 16px}
  body:not(.sh-off) #v-login .lbtn{width:100%;border:0;border-radius:999px;padding:15px 22px;margin:6px 0 0;font:inherit;font-weight:700;font-size:16px;background:#629AD0;color:#fff;cursor:pointer;display:flex;gap:10px;align-items:center;justify-content:center;box-shadow:0 2px 0 rgba(44,72,99,.25)!important;transition:background .15s,transform .15s}
  body:not(.sh-off) #v-login .lbtn:hover:not(:disabled){background:#4E88C2;transform:translateY(-1px)}
  body:not(.sh-off) #v-login .lbtn:not(:disabled)::after{content:"\\f061";font-family:"Font Awesome 6 Free";font-weight:900;font-size:14px}
  body:not(.sh-off) #v-login .lbtn:disabled{opacity:.7;cursor:progress}
  .shl-lab{display:flex;justify-content:space-between;align-items:baseline;gap:12px}
  .shl-link{font-size:13.5px;font-weight:700;color:#629AD0;text-decoration:none;cursor:pointer;background:none;border:0;padding:0;font-family:inherit} .shl-link:hover{text-decoration:underline}
  .shl-back{display:inline-flex;gap:8px;align-items:center;margin:20px 0 0}
  .shl-msg{font-size:14px;border-radius:12px;padding:11px 14px;margin:0 0 16px;line-height:1.5} .shl-msg.err{color:#B42318;background:#FDECEA} .shl-msg:empty{display:none}
  .shl-done{display:flex;gap:14px;align-items:flex-start;background:var(--s-card);border:1px solid var(--s-border);border-radius:18px;padding:18px 20px;margin:0 0 8px;font-size:15px;line-height:1.55;color:var(--s-ink)}
  .shl-done i{color:#5BA35A;font-size:20px;margin-top:2px}
  .shl-help{margin:22px 0 0;font-size:13.5px;color:var(--s-mut);line-height:1.5;display:flex;gap:8px;align-items:flex-start} .shl-help i{color:#629AD0;margin-top:3px}
  .shl-foot{margin:36px 0 0;padding-top:18px;border-top:1px solid var(--s-border);font-size:12.5px;color:var(--s-mut);display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}
  @media (max-width:960px){
    body:not(.sh-off) #v-login{grid-template-columns:1fr}
    .shl-side{display:none}
    .shl-main{align-items:flex-start;padding:40px 20px}
    .shl-card .shl-mlogo{display:block;margin:0 0 36px} .shl-card .shl-mlogo svg{height:36px;width:auto;display:block} .shl-card .shl-mlogo svg g{fill:var(--s-head)}
    .shl-card h2{font-size:34px}
  }`;
  document.head.appendChild(st);
  const side = document.createElement('section'); side.className = 'shl-side';
  side.innerHTML = `<div class="shl-logo">${SH_LOGO}</div>
    <div><div class="shl-eyebrow">SEO and AEO delivery</div>
      <h1>Your <strong>invisible</strong> digital department.</h1>
      <p>One console for every partner: audits, content, site fixes and white-labeled reports, from setup to renewal.</p>
      <ul class="shl-pts">
        <li><i class="fa-solid fa-handshake"></i> Every partner and client in one place</li>
        <li><i class="fa-solid fa-calendar-check"></i> Content planned, approved and published on schedule</li>
        <li><i class="fa-solid fa-chart-line"></i> Reports that go out in the partner's brand</li>
      </ul></div>
    <div class="shl-small"><i class="fa-solid fa-lock"></i> 44i Digital staff only</div>`;
  const main = document.createElement('section'); main.className = 'shl-main';
  main.innerHTML = `<div class="shl-card">
      <div class="shl-mlogo">${SH_LOGO}</div>
      <div id="shl-signin">
      <h2>Welcome <strong>back</strong></h2>
      <p class="lead">Sign in with your 44i Digital staff account.</p>
      <div class="shl-f"><label for="l-email">Email</label><div class="in" id="shl-em"></div></div>
      <div class="shl-f"><div class="shl-lab"><label for="l-pass">Password</label><a href="#" class="shl-link" onclick="shForgot();return false">Forgot password?</a></div><div class="in" id="shl-pw"></div>
        <div class="shl-caps" id="shl-caps"><i class="fa-solid fa-triangle-exclamation"></i> Caps Lock is on</div></div>
      <div id="shl-er"></div><div id="shl-bt"></div>
      <p class="shl-help"><i class="fa-solid fa-circle-info"></i> Need an account? Ask an admin on the team.</p>
      </div>
      <div id="shl-forgot" hidden></div>
      <div id="shl-reset" hidden></div>
      <div class="shl-foot"><span>44i Digital, Inc.</span><span>Internal tool${ver ? ' · ' + ver : ''}</span></div>
    </div>`;
  main.querySelector('#shl-em').appendChild(em);
  const pwBox = main.querySelector('#shl-pw'); pwBox.appendChild(pw);
  const eye = document.createElement('button'); eye.type = 'button'; eye.className = 'shl-eye'; eye.setAttribute('aria-label', 'Show password'); eye.innerHTML = '<i class="fa-regular fa-eye"></i>';
  eye.onclick = () => { const show = pw.type === 'password'; pw.type = show ? 'text' : 'password'; eye.innerHTML = `<i class="fa-regular ${show ? 'fa-eye-slash' : 'fa-eye'}"></i>`; eye.setAttribute('aria-label', show ? 'Hide password' : 'Show password'); pw.focus(); };
  pwBox.appendChild(eye);
  main.querySelector('#shl-er').replaceWith(er);
  main.querySelector('#shl-bt').replaceWith(bt);
  em.placeholder = 'you@44idigital.com'; pw.placeholder = 'Your password'; bt.removeAttribute('style');
  if (/→/.test(bt.textContent)) bt.textContent = 'Sign in';
  em.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); if (em.value.trim() && !pw.value) pw.focus(); else doLogin(); } });
  const caps = e => { const c = document.getElementById('shl-caps'); if (c && e.getModifierState) c.classList.toggle('on', e.getModifierState('CapsLock')); };
  pw.addEventListener('keyup', caps); pw.addEventListener('keydown', caps);
  v.innerHTML = ''; v.appendChild(side); v.appendChild(main);
  if (new URLSearchParams(location.search).get('reset')) shResetMode();
  // focus the email box when the screen shows
  new MutationObserver(() => { if (v.style.display !== 'none' && document.activeElement !== pw && !em.value) setTimeout(() => em.focus({ preventScroll: true }), 50); }).observe(v, { attributes: true, attributeFilter: ['style'] });
}

// ── forgot password (V5.76.0) ──────────────────────────────────────────────
// "Forgot password?" sends a one-hour link (password-reset edge function).
// The link opens the console at ?reset=<token>: shResetMode asks for the new
// password, then verifies the token, saves the password and signs in.
function shLoginMode(mode) {
  ['signin', 'forgot', 'reset'].forEach(m => { const e = document.getElementById('shl-' + m); if (e) e.hidden = m !== mode; });
}
function shEye(id) {
  const i = document.getElementById(id); if (!i) return;
  const b = i.parentNode.querySelector('.shl-eye'), show = i.type === 'password';
  i.type = show ? 'text' : 'password';
  if (b) { b.innerHTML = `<i class="fa-regular ${show ? 'fa-eye-slash' : 'fa-eye'}"></i>`; b.setAttribute('aria-label', show ? 'Hide password' : 'Show password'); }
  i.focus();
}
function shForgot(sentTo) {
  const box = document.getElementById('shl-forgot'); if (!box) return;
  const em = (document.getElementById('l-email') || {}).value || '';
  if (sentTo) {
    box.innerHTML = `<h2>Check your <strong>email</strong></h2>
      <p class="lead">If ${esc(sentTo)} has a console account, a link to set a new password is on its way.</p>
      <div class="shl-done"><i class="fa-solid fa-envelope-circle-check"></i><div>The link works once, for the next hour. Nothing there after a few minutes? Check spam, or send it again.</div></div>
      <div style="display:flex;gap:18px;flex-wrap:wrap"><button type="button" class="shl-link shl-back" onclick="shBackToSignIn()"><i class="fa-solid fa-arrow-left"></i> Back to sign in</button>
      <button type="button" class="shl-link shl-back" onclick="shForgot()"><i class="fa-solid fa-rotate-right"></i> Send it again</button></div>`;
  } else {
    box.innerHTML = `<h2>Reset your <strong>password</strong></h2>
      <p class="lead">Enter your staff email and we'll send you a link to choose a new one.</p>
      <div class="shl-f"><label for="shl-femail">Email</label><div class="in"><input id="shl-femail" type="email" autocomplete="email" placeholder="you@44idigital.com" value="${esc(em)}"></div></div>
      <div class="shl-msg err" id="shl-ferr"></div>
      <button class="lbtn" id="shl-fbtn" onclick="shSendReset()">Send the link</button>
      <button type="button" class="shl-link shl-back" onclick="shBackToSignIn()"><i class="fa-solid fa-arrow-left"></i> Back to sign in</button>`;
    const i = document.getElementById('shl-femail');
    i.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); shSendReset(); } });
    setTimeout(() => i.focus({ preventScroll: true }), 30);
  }
  shLoginMode('forgot');
}
function shBackToSignIn() {
  shLoginMode('signin');
  const pw = document.getElementById('l-pass'), em = document.getElementById('l-email');
  setTimeout(() => (em && em.value ? pw : em).focus({ preventScroll: true }), 30);
}
async function shSendReset() {
  const i = document.getElementById('shl-femail'), b = document.getElementById('shl-fbtn'), er = document.getElementById('shl-ferr');
  const email = String(i && i.value || '').trim();
  er.textContent = '';
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { er.textContent = 'Enter your email address.'; i.focus(); return; }
  b.disabled = true; b.textContent = 'Sending…';
  try {
    const { data, error } = await sb.functions.invoke('password-reset', { body: { action: 'request', email } });
    if (error || (data && data.error)) throw new Error((data && data.error) || 'network');
    const le = document.getElementById('l-email'); if (le && !le.value) le.value = email;
    shForgot(email);
  } catch (e) {
    er.textContent = e.message === 'network' ? 'Couldn\'t send the link just now. Try again in a minute.' : String(e.message || e);
    b.disabled = false; b.textContent = 'Send the link';
  }
}
const SHL = { verified: false };
function shResetMode() {
  const box = document.getElementById('shl-reset'); if (!box) return;
  const field = (id, label, ac) => `<div class="shl-f"><label for="${id}">${label}</label><div class="in"><input id="${id}" type="password" autocomplete="${ac}" placeholder="At least 8 characters" style="padding-right:52px"><button type="button" class="shl-eye" aria-label="Show password" onclick="shEye('${id}')"><i class="fa-regular fa-eye"></i></button></div></div>`;
  box.innerHTML = `<h2>New <strong>password</strong></h2>
    <p class="lead">At least 8 characters. You'll be signed in right after.</p>
    ${field('shl-np1', 'New password', 'new-password')}${field('shl-np2', 'Type it again', 'new-password')}
    <div class="shl-msg err" id="shl-rerr"></div>
    <button class="lbtn" id="shl-rbtn" onclick="shSaveReset()">Save and sign in</button>
    <button type="button" class="shl-link shl-back" onclick="shDropReset()"><i class="fa-solid fa-arrow-left"></i> Back to sign in</button>`;
  ['shl-np1', 'shl-np2'].forEach((id, n) => document.getElementById(id).addEventListener('keydown', e => {
    if (e.key !== 'Enter') return; e.preventDefault();
    if (n === 0) document.getElementById('shl-np2').focus(); else shSaveReset();
  }));
  shLoginMode('reset');
  setTimeout(() => { const f = document.getElementById('shl-np1'); if (f) f.focus({ preventScroll: true }); }, 60);
}
function shDropReset() {
  try { const u = new URL(location.href); u.searchParams.delete('reset'); history.replaceState(null, '', u.pathname + u.search + u.hash); } catch (_) {}
  shBackToSignIn();
}
async function shSaveReset() {
  const p1 = document.getElementById('shl-np1').value, p2 = document.getElementById('shl-np2').value;
  const er = document.getElementById('shl-rerr'), b = document.getElementById('shl-rbtn');
  er.innerHTML = '';
  if (p1.length < 8) { er.textContent = 'Use at least 8 characters.'; document.getElementById('shl-np1').focus(); return; }
  if (p1 !== p2) { er.textContent = 'The two passwords don\'t match.'; document.getElementById('shl-np2').focus(); return; }
  const token = new URLSearchParams(location.search).get('reset') || '';
  b.disabled = true; b.textContent = 'Saving…';
  const fail = html => { er.innerHTML = html; b.disabled = false; b.textContent = 'Save and sign in'; };
  try {
    if (!SHL.verified) {
      const { error } = await sb.auth.verifyOtp({ token_hash: token, type: 'recovery' });
      if (error) return fail('This link has expired or was already used. <a href="#" class="shl-link" onclick="shDropReset();shForgot();return false">Send a new one</a>.');
      SHL.verified = true;
    }
    const { data, error } = await sb.auth.updateUser({ password: p1 });
    if (error) return fail(esc(/different from the old/i.test(error.message) ? 'Pick a password you haven\'t used here before.' : error.message));
    try { const u = new URL(location.href); u.searchParams.delete('reset'); history.replaceState(null, '', u.pathname + u.search + u.hash); } catch (_) {}
    const user = data && data.user;
    const ok = user && await loadMe(user.id);
    if (!ok) { await sb.auth.signOut(); SHL.verified = false; return fail('Password saved, but there\'s no staff profile for this account. Ask an admin.'); }
    session = { email: user.email };
    await Promise.all([loadGroups(), loadStaff()]);
    onAuth();
    showToast('Password updated. You\'re signed in.');
  } catch (e) { fail(esc(String(e.message || e))); }
}

// ── routing ────────────────────────────────────────────────────────────────
(function shInit() {
  if (window.SEOP_CLASSIC) { document.body.classList.add('sh-off'); return; }
  try { shLogin(); } catch (e) { console.warn('sign in screen', e); }
  shMount();
  if (typeof navigate === 'function') {
    const _shNav = navigate;
    navigate = function (view) {
      ['v-clients', 'v-admin'].forEach(id => { const e = document.getElementById(id); if (e) e.style.display = 'none'; });
      document.querySelectorAll('#sh-help').forEach(x => x.remove());
      if (view === 'clients' || view === 'admin') {
        if (view === 'admin' && !shIsAdmin()) view = 'clients';
        ['v-login', 'v-home', 'v-calendar', 'v-groups', 'v-group', 'v-package', 'v-team', 'v-rep'].forEach(id => { const e = document.getElementById(id); if (e) e.style.display = 'none'; });
        document.getElementById('v-app').style.display = '';
        currentView = view;
        document.getElementById('v-' + view).style.display = '';
        document.getElementById('tb-title').textContent = view === 'clients' ? 'Clients' : 'Admin';
        document.getElementById('tb-sub').textContent = view === 'clients' ? 'every client in one place' : 'partners, people and access';
        const sw = document.getElementById('tb-search-wrap'); if (sw) sw.style.display = 'none';
        const cr = document.getElementById('crumb'); if (cr) cr.style.display = 'none';
        window.scrollTo({ top: 0 });
        shActive(view);
        if (view === 'clients') shRenderClients(); else shRenderAdmin();
        return;
      }
      const out = _shNav.apply(this, arguments);
      if (view === 'home') { const t = document.getElementById('tb-title'); if (t) t.textContent = 'My Day'; }
      shActive(view);
      return out;
    };
  }
  if (typeof dashLoad === 'function') {
    const _shLoad = dashLoad;
    dashLoad = async function () { const rows = await _shLoad.apply(this, arguments); try { shBadge(shCountNeeds(rows)); } catch (_) {} return rows; };
  }
  // the old Clients entry point (partner group required) now opens the list
  if (typeof sideGo === 'function') { const _shSide = sideGo; sideGo = function (d) { if (d === 'clients') return navigate('clients'); return _shSide.apply(this, arguments); }; }
})();
