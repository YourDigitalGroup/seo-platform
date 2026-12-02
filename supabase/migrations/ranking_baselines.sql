-- Ranking baselines: a dated snapshot of every active client's search and AI
-- visibility, so a Google core update (or any big change) can be measured
-- before vs after. seop_capture_baseline(label) copies, per active client:
--   · the latest audit: score, grades, DR, keywords, top-3 keywords, traffic,
--     referring domains, AI Overview keywords seen / captured, AEO score
--   · the latest verified Search Console pull: 90-day property clicks and
--     impressions (property-wide totals, not the top-query sample)
--   · the latest AI-citation snapshot (Brand Radar): mentions / citations
-- One row per (label, client); re-running a label refreshes it.
-- The console shows "since <label>" deltas on the client's opportunity panel.
-- Idempotent; safe to re-run.
create table if not exists public.ranking_baselines (
  id                   uuid primary key default gen_random_uuid(),
  label                text not null,
  captured_at          timestamptz not null default now(),
  client_id            uuid not null references public.clients(id) on delete cascade,
  audit_id             uuid,
  audit_run_at         timestamptz,
  score                integer,
  grades               jsonb,
  domain_rating        numeric,
  org_keywords         integer,
  org_keywords_top3    integer,
  org_traffic          integer,
  referring_domains    integer,
  aeo_score            integer,
  ai_overview_kws      integer,
  ai_overview_captured integer,
  gsc_period_start     date,
  gsc_period_end       date,
  gsc_clicks_90d       bigint,
  gsc_impressions_90d  bigint,
  ai_responses_checked integer,
  ai_mentions          integer,
  ai_citations         integer,
  unique (label, client_id)
);
alter table public.ranking_baselines enable row level security;
revoke all on public.ranking_baselines from anon;
drop policy if exists ranking_baselines_staff_read on public.ranking_baselines;
create policy ranking_baselines_staff_read on public.ranking_baselines
  for select to authenticated using (public.is_staff());

create or replace function public.seop_capture_baseline(p_label text)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if coalesce(trim(p_label), '') = '' then raise exception 'label required'; end if;
  -- callable by the service role / SQL editor, or a super admin from the console
  if auth.uid() is not null and not exists (select 1 from profiles where id = auth.uid() and role = 'super_admin') then
    raise exception 'super admin only';
  end if;
  insert into ranking_baselines (label, client_id, audit_id, audit_run_at, score, grades, domain_rating, org_keywords,
    org_keywords_top3, org_traffic, referring_domains, aeo_score, ai_overview_kws, ai_overview_captured,
    gsc_period_start, gsc_period_end, gsc_clicks_90d, gsc_impressions_90d, ai_responses_checked, ai_mentions, ai_citations)
  select trim(p_label), c.id, a.id, a.run_at, a.score,
    jsonb_build_object('technical', a.grade_technical, 'onpage', a.grade_onpage, 'schema', a.grade_schema, 'aeo', a.grade_aeo,
                       'eeat', a.grade_eeat, 'local', a.grade_local, 'performance', a.grade_performance),
    nullif(a.domain_rating::text, '')::numeric, a.org_keywords, a.org_keywords_top3, a.org_traffic, a.referring_domains,
    (a.raw->'scores'->>'aeoScore')::int, (a.raw->'aeo'->>'aiOverviewKws')::int, (a.raw->'aeo'->>'aiCaptured')::int,
    case when g.last_status = 'success' then g.period_start end, case when g.last_status = 'success' then g.period_end end,
    case when g.last_status = 'success' then g.property_clicks end, case when g.last_status = 'success' then g.property_impressions end,
    v.responses_checked, v.responses_mentioning, v.responses_citing
  from clients c
  left join lateral (select * from audits where client_id = c.id order by run_at desc limit 1) a on true
  left join gsc_pull_health g on g.client_id = c.id
  left join lateral (select * from ai_visibility where client_id = c.id and error is null order by captured_at desc limit 1) v on true
  where c.status = 'active'
  on conflict (label, client_id) do update set captured_at = now(), audit_id = excluded.audit_id, audit_run_at = excluded.audit_run_at,
    score = excluded.score, grades = excluded.grades, domain_rating = excluded.domain_rating, org_keywords = excluded.org_keywords,
    org_keywords_top3 = excluded.org_keywords_top3, org_traffic = excluded.org_traffic, referring_domains = excluded.referring_domains,
    aeo_score = excluded.aeo_score, ai_overview_kws = excluded.ai_overview_kws, ai_overview_captured = excluded.ai_overview_captured,
    gsc_period_start = excluded.gsc_period_start, gsc_period_end = excluded.gsc_period_end, gsc_clicks_90d = excluded.gsc_clicks_90d,
    gsc_impressions_90d = excluded.gsc_impressions_90d, ai_responses_checked = excluded.ai_responses_checked,
    ai_mentions = excluded.ai_mentions, ai_citations = excluded.ai_citations;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.seop_capture_baseline(text) from public, anon;
grant execute on function public.seop_capture_baseline(text) to authenticated;

-- The baseline for Google's December 2026 core update (captured when this
-- migration first ran; re-running refreshes it, so don't re-run it after the
-- update has started rolling out).
select public.seop_capture_baseline('Before Dec 2026 core update')
where not exists (select 1 from public.ranking_baselines where label = 'Before Dec 2026 core update');
