-- Strategist email notifications (notify-strategists Edge Function).
-- Each weekday morning every strategist gets one email listing the manual
-- work on their clients: Business Profile posts to post, website pieces to
-- place by hand, drafts to approve, setup blockers, contracts ending.

-- A manual piece (GBP post, hand-placed page) is marked done here, so it
-- drops off the emails and the schedule.
alter table public.deliverables add column if not exists delivered_at timestamptz;
alter table public.deliverables add column if not exists delivered_by uuid;

-- One row per email sent (or skipped in a dry run is not logged).
create table if not exists public.notification_log (
  id bigserial primary key,
  sent_at timestamptz not null default now(),
  recipient text not null,
  strategist_id uuid,
  kind text not null default 'daily_digest',
  item_count int not null default 0,
  item_keys text[] not null default '{}',
  ok boolean not null default true,
  error text
);
create index if not exists notification_log_recipient_day on public.notification_log (recipient, sent_at desc);
alter table public.notification_log enable row level security;
drop policy if exists "staff read notification_log" on public.notification_log;
create policy "staff read notification_log" on public.notification_log for select to authenticated using (public.is_staff());
grant select on public.notification_log to authenticated;

-- Settings: emails stay OFF until an admin turns them on (after reviewing a
-- preview). Items for clients with no strategist go to fallback_email.
create table if not exists public.notify_settings (
  id int primary key default 1 check (id = 1),
  enabled boolean not null default false,
  fallback_email text not null default 'scott@44interactive.com',
  console_url text not null default 'https://seo.yourdigitalgroupresources.com/',
  from_address text not null default '44i SEO Platform <noreply@mail.yourdigitalgroupresources.com>',
  updated_at timestamptz not null default now()
);
insert into public.notify_settings (id) values (1) on conflict (id) do nothing;
alter table public.notify_settings enable row level security;
drop policy if exists "staff read notify_settings" on public.notify_settings;
create policy "staff read notify_settings" on public.notify_settings for select to authenticated using (public.is_staff());
grant select on public.notify_settings to authenticated;

-- Weekdays 13:20 UTC (7:20am Central), after the morning audits and pulls.
select cron.unschedule('seop-daily-strategist-email') where exists (select 1 from cron.job where jobname = 'seop-daily-strategist-email');
select cron.schedule('seop-daily-strategist-email', '20 13 * * 1-5',
  $$select public.seop_invoke_function('notify-strategists', '{"action":"send"}'::jsonb)$$);
