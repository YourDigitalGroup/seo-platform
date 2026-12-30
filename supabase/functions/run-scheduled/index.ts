// ============================================================================
//  run-scheduled — the platform's clock.
// ----------------------------------------------------------------------------
//  Invoked by pg_cron (see supabase/migrations/schedules.sql):
//    · daily  → { "mode": "daily-audits" }   audit-only re-run per active
//               client (scores + history + verification; no new fixes/topics/
//               package — that stays the monthly campaign cycle).
//    · { "mode": "full-packages", "client_ids"?: [...] } — a FULL package run
//               (topics for every planned content deliverable + freshly
//               written fixes) for each active client, or the listed ones.
//    · { "mode": "draft-backlog", "limit"?: 4 } — (1.6: spare slots shorten GBP
//      posts over 1,500 characters; 1.7: then restructure UNAPPROVED drafts
//      whose sections don't open with a direct answer) — writes drafts for topics
//               that have none yet (oldest campaign month first), a few per
//               run; pg_cron repeats it until the backlog is empty.
//      1.9: photos only go to drafts that can still use one, and once an hour
//      pieces whose date has passed are looked up on the client's site, for
//      sites that don't report what went live (both in backlog.js).
//    · weekly → { "mode": "weekly-reports" } rebuilds the client progress
//               report for every active client's latest package, so the
//               white-label deliverable is never more than 7 days stale.
//
//  Design notes:
//  - Clients are processed least-recently-audited first and capped per run
//    (default 200, max 500).
//  - Service role only: pg_cron calls it with the service-role key from Vault.
//    The public anon key is also a valid JWT, so without this check anyone
//    could fire mass audits/report rebuilds.
//  - A client audited within the last 20h is skipped (idempotent when cron
//    overlaps or is fired manually). That is what makes the 11:20 catch-up
//    sweep (schedules.sql) safe: it only picks up clients the 11:00 run missed.
//  - The platform rate-limits function-to-function calls per invocation
//    (~30/min: "RateLimitError … Retry after 57175ms"). Throttled dispatches
//    wait out the stated delay and retry instead of silently skipping the
//    client for the day.
//  - Audit jobs whose worker died (CPU/wall-clock limit) are left 'running'
//    forever by the dead worker; each run marks ones older than 30 min as
//    'error' so the console stops showing them in progress.
//  - Target invocations are dispatched and handed to the runtime's background
//    (EdgeRuntime.waitUntil) — each run-audit/generate-report call completes
//    in ITS OWN invocation server-side, so this dispatcher never times out
//    waiting on long audits.
//
//  Deploy: Edge Functions → run-scheduled.  Manual fire:
//    POST /functions/v1/run-scheduled  { "mode": "daily-audits", "limit": 5 }
// ============================================================================
import { createClient } from "npm:@supabase/supabase-js@2";
import { checkLive, pickPhotos } from "./backlog.js";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

const FRESH_HOURS = 20;
const SCHED_VERSION = "1.9.0";   // echoed in every response so a stale deploy is self-evident
const STALE_JOB_MIN = 30;        // a background audit never legitimately runs this long
const MAX_RATE_RETRIES = 4;

// The gateway has already verified the JWT signature (verify_jwt); accept the
// exact service key, or a JWT whose role claim is service_role.
function isServiceRole(req: Request): boolean {
  const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!tok) return false;
  const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (svc && tok === svc) return true;
  try {
    const part = tok.split(".")[1] || "";
    const claims = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=")));
    return claims?.role === "service_role";
  } catch { return false; }
}

// Same rule as the console's content score: each markdown H2/H3 section
// should open with prose (not a list / table / image / quote) of 15+ words,
// a first sentence of at most 45 words, and no throat-clearing lead-in.
const SECTION_TAG = "[section-answers]";
const SECTION_REWRITE = "Restructure this piece so EVERY H2/H3 section opens with 1-2 sentences (25-60 words) that directly answer what its heading asks, " +
  "complete and understandable on their own. Phrase headings the way a customer would ask where natural. Keep all facts, any [CLIENT TO CONFIRM] tokens, " +
  "the FAQ, links, photos and the deliverable header block; change as little else as possible.";
function sectionAnswers(md: string): { total: number; good: number } {
  const lines = String(md || "").split(/\r?\n/);
  const out = { total: 0, good: 0 };
  const LEADIN = /^(when it comes to|let'?s (take a )?look|in this (section|article|post)|now that|as (we|you) (can see|mentioned)|before we|there are (many|several|a few) (things|factors|reasons))/i;
  for (let i = 0; i < lines.length; i++) {
    if (!/^#{2,3}\s+\S/.test(lines[i])) continue;
    let j = i + 1; while (j < lines.length && !lines[j].trim()) j++;
    if (j >= lines.length || /^#{1,6}\s/.test(lines[j])) continue;
    out.total++;
    const block: string[] = []; while (j < lines.length && lines[j].trim() && !/^#{1,6}\s/.test(lines[j])) { block.push(lines[j].trim()); j++; }
    const first = block[0] || "";
    const structural = /^([-*+•]\s|\d+[.)]\s|\||>|!\[)/.test(first);
    const para = block.join(" ").replace(/\*\*|__|\*|_|`/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
    const wc = (para.match(/[A-Za-z0-9’']+/g) || []).length;
    const s1 = para.split(/(?<=[.!?])\s+/)[0] || "";
    const s1w = (s1.match(/[A-Za-z0-9’']+/g) || []).length;
    if (!structural && wc >= 15 && s1w <= 45 && !LEADIN.test(para)) out.good++;
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  if (!isServiceRole(req)) return json({ error: "service role only — fired by pg_cron (seop_invoke_scheduler)" }, 403);
  try {
    const { mode, limit, client_ids } = await req.json().catch(() => ({}));
    if (!["daily-audits", "weekly-reports", "daily-advice-local", "daily-gsc", "full-packages", "draft-backlog"].includes(mode)) {
      return json({ error: "mode must be daily-audits, weekly-reports, daily-advice-local, daily-gsc, full-packages or draft-backlog" }, 400);
    }
    // Default cap covers the WHOLE roster (dispatches are fast 202s — the
    // audits run in their own background invocations), so "daily" really
    // means daily. The old default of 20/run silently turned a 60-client
    // roster into an every-3-days rotation. `limit` still overrides.
    const cap = Math.min(Math.max(1, Number(limit) || 200), 500);
    const base = Deno.env.get("SUPABASE_URL")!;
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supa = createClient(base, key, { auth: { persistSession: false } });

    // Separate Advice Local status-only sweep: never place orders or resync NAP.
    if (mode === "daily-advice-local") {
      const { data: linked, error: listErr } = await supa.from("clients")
        .select("id,url,al_client_id,status").not("al_client_id", "is", null)
        .eq("status", "active").order("name").limit(500);
      if (listErr) return json({ error: "could not list Advice Local clients", detail: listErr.message }, 500);
      const eligible = (linked || []).filter((c:any) => c.al_client_id != null);
      const { data: prev } = await supa.from("advice_local_directory_status")
        .select("client_id,fetched_at").in("client_id", eligible.map((c:any)=>c.id).length ? eligible.map((c:any)=>c.id) : ["00000000-0000-0000-0000-000000000000"])
        .order("fetched_at", {ascending:false}).limit(1000);
      const fresh = new Set<string>();
      for(const row of prev||[]) if(Date.now()-new Date(row.fetched_at).getTime()<20*3600000)fresh.add(row.client_id);
      const targets=eligible.filter((c:any)=>!fresh.has(c.id)).slice(0,Math.min(Math.max(1,Number(limit)||200),500));
      const stats={success:0,failed:0};
      const refresh=async()=>{
        // Keep the Advice Local partner API load gentle and do not mark a
        // client fresh unless the API call actually saved its snapshot.
        for(const c of targets){
          try {
            const res=await fetch(`${base}/functions/v1/advice-local`,{
              method:"POST",
              headers:{"Authorization":`Bearer ${key}`,"Content-Type":"application/json"},
              body:JSON.stringify({action:"status",client_id:c.id}),
            });
            const body=await res.json().catch(()=>({}));
            if(!res.ok||body.ok!==true||body.reporting_saved!==true) {
              stats.failed++;console.error("daily-advice-local",c.id,res.status,JSON.stringify(body).slice(0,350));
            }else stats.success++;
          }catch(e){stats.failed++;console.error("daily-advice-local",c.id,String(e).slice(0,250));}
          await new Promise(r=>setTimeout(r,350));
        }
        console.log("daily-advice-local complete",JSON.stringify({eligible:eligible.length,targets:targets.length,...stats}));
      };
      const runtime=(globalThis as any).EdgeRuntime;
      if(runtime?.waitUntil)runtime.waitUntil(refresh());else await refresh();
      return json({ok:true,mode,version:SCHED_VERSION,dispatched:targets.length,skipped_fresh:eligible.length-targets.length});
    }

    // Daily GSC: only active, connected clients; retry failures next day.
    // Freshness from persisted page pulls avoids duplicate dispatches.
    if (mode === "daily-gsc") {
      const { data: connected, error: listError } = await supa.from("clients")
        .select("id,url,gsc_connected").eq("status","active").eq("gsc_connected",true)
        .not("url","is",null).order("name").limit(500);
      if (listError) return json({error:"could not list GSC clients",detail:listError.message},500);
      const eligible=(connected||[]).filter((c:any)=>String(c.url||"").trim());
      const ids=eligible.map((c:any)=>c.id);
      const fresh=new Set<string>();
      if (ids.length) {
        const since=new Date(Date.now()-20*3600000).toISOString();
        const {data: recent,error:recentError}=await supa.from("gsc_pages_90d")
          .select("client_id,pulled_at").in("client_id",ids).gte("pulled_at",since)
          .order("pulled_at",{ascending:false}).limit(10000);
        if(recentError)return json({error:"could not check GSC freshness",detail:recentError.message},500);
        for(const row of recent||[])fresh.add(row.client_id);
      }
      const targets=eligible.filter((c:any)=>!fresh.has(c.id)).slice(0,cap);
      const stats={success:0,failed:0};
      const sweep=async()=>{
        for(const c of targets) {
          try {
            const r=await fetch(`${base}/functions/v1/pull-gsc`,{
              method:"POST",headers:{Authorization:`Bearer ${key}`,"Content-Type":"application/json"},
              body:JSON.stringify({client_id:c.id})
            });
            const body=await r.json().catch(()=>({}));
            if(!r.ok||body.ok!==true) {
              stats.failed++;
              console.error("daily-gsc failed",c.id,r.status,JSON.stringify(body).slice(0,350));
            } else stats.success++;
          }catch(e){stats.failed++;console.error("daily-gsc error",c.id,String(e).slice(0,250));}
          await new Promise(resolve=>setTimeout(resolve,450));
        }
        console.log("daily-gsc complete",JSON.stringify({eligible:eligible.length,dispatched:targets.length,...stats}));
      };
      const er=(globalThis as any).EdgeRuntime;
      if(er?.waitUntil)er.waitUntil(sweep());else await sweep();
      return json({ok:true,mode,version:SCHED_VERSION,dispatched:targets.length,
        skipped_fresh:eligible.length-targets.length});
    }

    if (mode === "draft-backlog") {
      // Topics with no draft, for active clients, oldest campaign month first.
      // Only topics a person approved (topic_approved_at, console V5.68.0):
      // a new topic waits on Write content until someone approves it.
      const n = Math.min(Math.max(1, Number(limit) || 4), 12);
      const { data: act } = await supa.from("clients").select("id").eq("status", "active").limit(500);
      const ids = (act || []).map((c: any) => c.id);
      const { data: pks } = ids.length ? await supa.from("packages").select("id, client_id").in("client_id", ids) : { data: [] as any[] };
      const pkIds = (pks || []).map((p: any) => p.id);
      const { data: tops } = pkIds.length ? await supa.from("content_topics").select("id, package_id, created_at")
        .in("package_id", pkIds).eq("status", "queued").not("topic_approved_at", "is", null).order("created_at", { ascending: true }).limit(1000) : { data: [] as any[] };
      const tIds = (tops || []).map((t: any) => t.id);
      const have = new Set<string>();
      for (let i = 0; i < tIds.length; i += 200) {
        const { data: dr } = await supa.from("content_drafts").select("topic_id, body").in("topic_id", tIds.slice(i, i + 200));
        (dr || []).forEach((d: any) => { if (String(d.body || "").trim()) have.add(d.topic_id); });
      }
      const monthOf: Record<string, number> = {};
      for (let i = 0; i < tIds.length; i += 200) {
        const { data: dl } = await supa.from("deliverables").select("topic_id, month_offset").in("topic_id", tIds.slice(i, i + 200));
        (dl || []).forEach((d: any) => { monthOf[d.topic_id] = d.month_offset || 99; });
      }
      const todo = (tops || []).filter((t: any) => !have.has(t.id))
        .sort((a: any, b: any) => (monthOf[a.id] ?? 99) - (monthOf[b.id] ?? 99));
      const batch: any[] = todo.slice(0, n);
      // Spare slots: GBP posts over Google's 1,500-character limit get a
      // shortening rewrite (generate-content enforces the cap on output).
      let overLimit = 0;
      if (batch.length < n && pkIds.length) {
        const { data: gt } = await supa.from("content_topics").select("id").in("package_id", pkIds).eq("kind", "gbp_post").limit(3000);
        const gIds = (gt || []).map((t: any) => t.id);
        const long: string[] = [];
        for (let i = 0; i < gIds.length; i += 200) {
          const { data: dr } = await supa.from("content_drafts").select("topic_id, body").in("topic_id", gIds.slice(i, i + 200));
          (dr || []).forEach((d: any) => { if (String(d.body || "").length > 1500) long.push(d.topic_id); });
        }
        overLimit = long.length;
        long.slice(0, n - batch.length).forEach((id) => batch.push({ id, instruction:
          "Shorten this Google Business Profile post to under 1,400 characters including spaces. Keep the main point, the business name, the location and exactly one call to action. Plain text only." }));
      }
      // Spare slots after that: UNAPPROVED long-form drafts whose sections
      // don't open with a direct answer (the content score's "Sections open
      // with a direct answer" check: fewer than 80% of H2/H3 sections pass)
      // get a restructuring rewrite. Approved copy is never touched. Each
      // draft is tried once — the instruction is tagged, and a draft whose
      // last instruction carries the tag is skipped from then on.
      let sectionBacklog = 0;
      if (batch.length < n && pkIds.length) {
        const { data: lt } = await supa.from("content_topics").select("id, created_at").in("package_id", pkIds)
          .in("kind", ["blog", "pillar", "landing", "service"]).eq("status", "drafted").order("created_at", { ascending: true }).limit(3000);
        const lIds = (lt || []).map((t: any) => t.id);
        const weak: string[] = [];
        for (let i = 0; i < lIds.length; i += 150) {
          const { data: dr } = await supa.from("content_drafts").select("topic_id, body, approved, last_instruction, template_url").in("topic_id", lIds.slice(i, i + 150));
          const byT = new Map<string, any>(); (dr || []).forEach((d: any) => byT.set(d.topic_id, d));
          lIds.slice(i, i + 150).forEach((id: string) => {
            const d = byT.get(id);
            // a page built on the client's own page keeps the template's structure
            if (!d || d.approved || d.template_url || !String(d.body || "").trim()) return;
            if (String(d.last_instruction || "").startsWith(SECTION_TAG)) return;
            const sec = sectionAnswers(String(d.body));
            if (sec.total && sec.good < Math.ceil(sec.total * 0.8)) weak.push(id);
          });
        }
        sectionBacklog = weak.length;
        weak.slice(0, n - batch.length).forEach((id) => batch.push({ id, instruction: SECTION_TAG + " " + SECTION_REWRITE }));
      }
      // Photos: drafts that never got one get a Pexels photo through
      // generate-content's image_only mode (pickPhotos says which). 5 a run
      // (each up to 4 searches, most need 1) stays near Pexels' 200 requests
      // an hour alongside new drafts; a rate-limited pick isn't marked tried,
      // so it comes round again.
      let imgBatch: string[] = [], imgBacklog = 0;
      try { const p = await pickPhotos(supa, pkIds, 5); imgBatch = p.ids; imgBacklog = p.backlog; }
      catch (e) { console.error("draft-backlog photos", String(e).slice(0, 200)); }
      // The first run of every hour also looks for pieces that went live.
      const liveCheck = new Date().getUTCMinutes() < 5;
      const res = { ok: 0, failed: 0, photos: 0 };
      const live = liveCheck ? checkLive({ db: supa, fetch, now: () => Date.now() })
        .then((r: any) => console.log(`live check: ${r.checked} looked up, ${r.live} found live, ${r.problems} published but not reachable`))
        .catch((e: any) => console.error("live check", String(e).slice(0, 300))) : Promise.resolve();
      const work = (async () => {
        for (const id of imgBatch) {
          try {
            const r = await fetch(`${base}/functions/v1/generate-content`, { method: "POST",
              headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
              body: JSON.stringify({ topic_id: id, image_only: true }), signal: AbortSignal.timeout(60_000) });
            const txt = await r.text();
            let img: any = null; try { img = JSON.parse(txt).image; } catch { /* not JSON */ }
            if (r.ok && img) res.photos++; else if (r.ok) console.log("draft-backlog photo", id, "no photo this time"); else console.error("draft-backlog photo", id, r.status, txt.slice(0, 200));
          } catch (e) { console.error("draft-backlog photo", id, String(e).slice(0, 200)); }
        }
        for (let i = 0; i < batch.length; i += 2) {
          await Promise.allSettled(batch.slice(i, i + 2).map(async (t: any) => {
            try {
              const r = await fetch(`${base}/functions/v1/generate-content`, { method: "POST",
                headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
                body: JSON.stringify({ topic_id: t.id, ...(t.instruction ? { instruction: t.instruction } : {}) }), signal: AbortSignal.timeout(180_000) });
              if (r.ok) res.ok++; else { res.failed++; console.error("draft-backlog", t.id, r.status, (await r.text()).slice(0, 200)); }
            } catch (e) { res.failed++; console.error("draft-backlog", t.id, String(e).slice(0, 200)); }
          }));
        }
        console.log(`draft-backlog: ${res.ok} drafted, ${res.failed} failed, ${todo.length - batch.length} still waiting, ${res.photos} of ${imgBatch.length} photos added (${imgBacklog} drafts were without one)`);
        await live;
      })();
      const er0 = (globalThis as any).EdgeRuntime;
      if (er0?.waitUntil) er0.waitUntil(work); else await work;
      return json({ ok: true, mode, version: SCHED_VERSION, drafting: batch.length, backlog: todo.length, gbp_over_limit: overLimit, sections_to_restructure: sectionBacklog, photos: imgBatch.length, photo_backlog: imgBacklog, live_check: liveCheck });
    }

    // Reap audit jobs whose worker was killed mid-run (no finally ever ran).
    let reaped = 0;
    try {
      const { data: dead } = await supa.from("audit_jobs")
        .update({ status: "error", error: "worker stopped before finishing (platform time/CPU limit) — reaped by run-scheduled", finished_at: new Date().toISOString() })
        .in("status", ["running", "queued", "pending"])
        .lt("started_at", new Date(Date.now() - STALE_JOB_MIN * 60000).toISOString())
        .select("id");
      reaped = (dead || []).length;
      if (reaped) console.warn(`run-scheduled: reaped ${reaped} stale audit job(s)`);
    } catch (e) { console.error("run-scheduled: stale-job sweep failed", String(e)); }

    const { data: clients } = await supa.from("clients")
      .select("id, url, status").eq("status", "active").not("url", "is", null).limit(500);
    const active = (clients || []).filter((c: any) => String(c.url || "").trim() !== "");
    if (!active.length) return json({ ok: true, mode, version: SCHED_VERSION, dispatched: 0, note: "no active clients" });

    // Order least-recently-audited first; skip anything audited < FRESH_HOURS ago.
    const lastRun: Record<string, string> = {};
    {
      const { data: auds } = await supa.from("audits").select("client_id, run_at")
        .in("client_id", active.map((c: any) => c.id)).order("run_at", { ascending: false }).limit(2000);
      (auds || []).forEach((a: any) => { if (!lastRun[a.client_id]) lastRun[a.client_id] = a.run_at; });
    }
    const now = Date.now();
    let targets = active
      .map((c: any) => ({ ...c, last: lastRun[c.id] ? new Date(lastRun[c.id]).getTime() : 0 }))
      .sort((a: any, b: any) => a.last - b.last);
    if (mode === "daily-audits") {
      targets = targets.filter((c: any) => now - c.last > FRESH_HOURS * 3600 * 1000);
    } else if (mode === "full-packages") {
      const only = Array.isArray(client_ids) ? new Set(client_ids.map(String)) : null;
      if (only) targets = targets.filter((c: any) => only.has(c.id));
    } else {
      // weekly-reports: only clients that have ever been audited (a report needs a package)
      targets = targets.filter((c: any) => c.last > 0);
    }
    targets = targets.slice(0, cap);

    const fn = (mode === "daily-audits" || mode === "full-packages") ? "run-audit" : "generate-report";
    // background:true → run-audit (5.5.0+) answers fast and finishes in its
    // own invocation, so a slow site can't 504 out of the nightly rotation.
    // Older deployed engines ignore the flag and run synchronously as before.
    const bodyFor = (c: any) => mode === "daily-audits"
      ? { client_id: c.id, audit_only: true, background: true }
      : mode === "full-packages" ? { client_id: c.id, background: true }
      : { client_id: c.id };

    // Dispatch with modest concurrency; completion happens in the target
    // functions' own invocations, so we only hand the pipeline to waitUntil.
    // A rate-limited call (thrown RateLimitError or HTTP 429) waits out the
    // platform's "Retry after N ms" and goes again.
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const retryAfterMs = (msg: string) => {
      const m = /retry after\s+(\d+)\s*ms/i.exec(msg);
      return Math.min(Math.max(m ? Number(m[1]) + 1500 : 60000, 2000), 65000);
    };
    const stats = { ok: 0, failed: 0, rate_limited: 0 };
    const send = async (c: any) => {
      for (let attempt = 0; ; attempt++) {
        try {
          const r = await fetch(`${base}/functions/v1/${fn}`, {
            method: "POST",
            headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
            body: JSON.stringify(bodyFor(c)),
          });
          const text = r.ok ? "" : (await r.text()).slice(0, 200);
          if (r.status === 429 && attempt < MAX_RATE_RETRIES) {
            stats.rate_limited++; await sleep(retryAfterMs(text + " " + (r.headers.get("retry-after") ? `retry after ${Number(r.headers.get("retry-after")) * 1000}ms` : ""))); continue;
          }
          if (!r.ok) { stats.failed++; console.error(mode, c.url, r.status, text); } else stats.ok++;
          return;
        } catch (e) {
          const msg = String((e as any)?.message || e);
          if (/rate ?limit/i.test(msg) && attempt < MAX_RATE_RETRIES) { stats.rate_limited++; await sleep(retryAfterMs(msg)); continue; }
          stats.failed++; console.error(mode, c.url, msg.slice(0, 200));
          return;
        }
      }
    };
    const dispatch = (async () => {
      // Full package runs are heavier (AI topic + fix writing): smaller
      // batches, longer gaps.
      const CONC = mode === "full-packages" ? 3 : 5, GAP = mode === "full-packages" ? 10000 : 2000;
      for (let i = 0; i < targets.length; i += CONC) {
        await Promise.allSettled(targets.slice(i, i + CONC).map(send));
        // run-audit answers 202 in ~50ms, so back-to-back batches all land on
        // one worker; a short gap lets the platform spread them out
        if (i + CONC < targets.length) await sleep(GAP);
      }
      console.log(`${mode}: dispatched ${targets.length} client(s) — ok ${stats.ok}, failed ${stats.failed}, rate-limit waits ${stats.rate_limited}`);
    })();
    const er = (globalThis as any).EdgeRuntime;
    if (er?.waitUntil) er.waitUntil(dispatch); else await dispatch;

    return json({ ok: true, mode, version: SCHED_VERSION, dispatched: targets.length, reaped_stale_jobs: reaped,
      clients: targets.map((c: any) => c.url),
      skipped_fresh: mode === "daily-audits" ? active.length - targets.length : undefined });
  } catch (e) {
    console.error("run-scheduled fatal", e);
    return json({ error: "unhandled", detail: String((e as any)?.stack || e).slice(0, 500) }, 500);
  }
});
