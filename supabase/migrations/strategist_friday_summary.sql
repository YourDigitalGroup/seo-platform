-- Friday summary: what each strategist got done this week (posts marked
-- posted, pieces gone live, drafts approved, fixes applied), what slipped,
-- and whether they open and click their emails. Fridays 21:30 UTC
-- (3:30pm Central) to notify_settings.summary_to.
alter table public.notify_settings add column if not exists summary_to text[] not null default array['scott@44interactive.com', 'jon@44i.com'];
select cron.unschedule('seop-friday-strategist-summary') where exists (select 1 from cron.job where jobname = 'seop-friday-strategist-summary');
select cron.schedule('seop-friday-strategist-summary', '30 21 * * 5',
  $$select public.seop_invoke_function('notify-strategists', '{"action":"friday"}'::jsonb)$$);
