-- Account setup flow (console V5.54.0)
--  clients.setup: who is where in setting a client up.
--    { am: { step, started_at, started_by, done_at, done_by, done_by_name, note },
--      handoff: { to, to_name, at, by_name },
--      strat: { opened_at, checks: {key: iso}, done_at },
--      questions: [ { at, from, from_name, to_role, text, answered_at } ] }
--  site_pushes: every one-click "Schedule posts" push to a client site
--    (publish-wp package mode → the connector's /package route).
alter table public.clients add column if not exists setup jsonb not null default '{}'::jsonb;

create table if not exists public.site_pushes (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  pushed_by uuid,
  pushed_at timestamptz not null default now(),
  ok boolean not null default false,
  scheduled int not null default 0,
  published int not null default 0,
  applied int not null default 0,
  skipped int not null default 0,
  report jsonb,
  error text
);
create index if not exists site_pushes_client_idx on public.site_pushes (client_id, pushed_at desc);
alter table public.site_pushes enable row level security;
drop policy if exists "staff read site_pushes" on public.site_pushes;
create policy "staff read site_pushes" on public.site_pushes for select to authenticated using (public.is_staff());
