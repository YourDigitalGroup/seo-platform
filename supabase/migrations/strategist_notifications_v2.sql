-- Strategist emails v2: one weekly digest (Mondays), task reminders about
-- two hours before each manual task is due, "check it" emails when a piece
-- goes live by itself, and open/click tracking.

-- A manual task's date is locked once set (the console used to recompute
-- dates on every load, so unposted work slid forward and was never due).
alter table public.deliverables add column if not exists due_at timestamptz;

-- Each email gets a message id; opens and clicks are recorded against it.
alter table public.notification_log add column if not exists message_id uuid;
alter table public.notification_log add column if not exists subject text;
create unique index if not exists notification_log_message_id on public.notification_log (message_id) where message_id is not null;
create index if not exists notification_log_kind_keys on public.notification_log using gin (item_keys);

create table if not exists public.notification_events (
  id bigserial primary key,
  message_id uuid not null,
  kind text not null check (kind in ('open', 'click')),
  link_index int,
  url text,
  at timestamptz not null default now(),
  user_agent text
);
create index if not exists notification_events_msg on public.notification_events (message_id, kind);
alter table public.notification_events enable row level security;
drop policy if exists "staff read notification_events" on public.notification_events;
create policy "staff read notification_events" on public.notification_events for select to authenticated using (public.is_staff());
grant select on public.notification_events to authenticated;

-- Per email: when it was first opened and clicked, and how often.
create or replace view public.notification_stats with (security_invoker = true) as
select l.id, l.sent_at, l.recipient, l.kind, l.subject, l.item_count, l.ok, l.message_id,
  min(e.at) filter (where e.kind = 'open')  as first_opened_at,
  count(*)  filter (where e.kind = 'open')  as opens,
  min(e.at) filter (where e.kind = 'click') as first_clicked_at,
  count(*)  filter (where e.kind = 'click') as clicks
from public.notification_log l
left join public.notification_events e on e.message_id = l.message_id
group by l.id;
grant select on public.notification_stats to authenticated;

-- Schedule: weekly digest Mondays 13:20 UTC (7:20am Central); every hour at
-- :05 for task reminders (due within ~2 hours) and go-live checks.
select cron.unschedule('seop-daily-strategist-email') where exists (select 1 from cron.job where jobname = 'seop-daily-strategist-email');
select cron.unschedule('seop-weekly-strategist-email') where exists (select 1 from cron.job where jobname = 'seop-weekly-strategist-email');
select cron.unschedule('seop-hourly-strategist-reminders') where exists (select 1 from cron.job where jobname = 'seop-hourly-strategist-reminders');
select cron.schedule('seop-weekly-strategist-email', '20 13 * * 1',
  $$select public.seop_invoke_function('notify-strategists', '{"action":"weekly"}'::jsonb)$$);
select cron.schedule('seop-hourly-strategist-reminders', '5 * * * *',
  $$select public.seop_invoke_function('notify-strategists', '{"action":"hourly"}'::jsonb)$$);
