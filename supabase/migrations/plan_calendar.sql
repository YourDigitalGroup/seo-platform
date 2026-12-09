-- Campaign calendar (console V5.62.0, redesign stage 1)
--  deliverables.site_sync: what happened on the client's site after the last
--    move: {state: ok|pending|failed|na, at, msg}.
--  plan_changes: every move on the calendar (who, from, to, what the site did),
--    for the activity list and Undo.
alter table public.deliverables add column if not exists site_sync jsonb;

create table if not exists public.plan_changes (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  deliverable_id uuid references public.deliverables(id) on delete set null,
  title text,
  changed_by uuid default auth.uid(),
  changed_at timestamptz not null default now(),
  from_due timestamptz, to_due timestamptz,
  from_month int, to_month int,
  site_result text,
  undone_at timestamptz
);
create index if not exists plan_changes_client_idx on public.plan_changes (client_id, changed_at desc);
create index if not exists plan_changes_time_idx on public.plan_changes (changed_at desc);
alter table public.plan_changes enable row level security;
drop policy if exists "staff read plan_changes" on public.plan_changes;
create policy "staff read plan_changes" on public.plan_changes for select to authenticated using (public.is_staff());
drop policy if exists "staff write plan_changes" on public.plan_changes;
create policy "staff write plan_changes" on public.plan_changes for insert to authenticated with check (public.is_staff());
drop policy if exists "staff update plan_changes" on public.plan_changes;
create policy "staff update plan_changes" on public.plan_changes for update to authenticated using (public.is_staff());
grant select, insert, update on public.plan_changes to authenticated;
