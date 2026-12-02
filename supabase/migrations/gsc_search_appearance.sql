-- Search Console "search appearance" breakdown per client (90 days), pulled
-- daily by pull-gsc. Today Google reports rich results, video, review
-- snippets and similar here; AI Overviews / AI Mode clicks are shown in the
-- Search Console UI (generative AI report) but not yet confirmed in the API.
-- Any appearance whose name looks AI-related (AI_OVERVIEW, AI_MODE,
-- GENERATIVE…) is flagged is_ai, so the console and reports pick AI clicks
-- up automatically the day Google exposes them. Idempotent; safe to re-run.
create table if not exists public.gsc_search_appearance (
  client_id    uuid not null references public.clients(id) on delete cascade,
  appearance   text not null,
  is_ai        boolean not null default false,
  clicks       bigint not null default 0,
  impressions  bigint not null default 0,
  ctr          numeric,
  position     numeric,
  period_start date not null,
  period_end   date not null,
  pulled_at    timestamptz not null default now(),
  primary key (client_id, appearance)
);
alter table public.gsc_search_appearance enable row level security;
revoke all on public.gsc_search_appearance from anon;
drop policy if exists gsc_search_appearance_staff_read on public.gsc_search_appearance;
create policy gsc_search_appearance_staff_read on public.gsc_search_appearance
  for select to authenticated using (public.is_staff());
