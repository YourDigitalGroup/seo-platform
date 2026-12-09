-- The Friday week-in-review moved to its own function (notify-summary).
select cron.unschedule('seop-friday-strategist-summary') where exists (select 1 from cron.job where jobname = 'seop-friday-strategist-summary');
select cron.schedule('seop-friday-strategist-summary', '30 21 * * 5',
  $$select public.seop_invoke_function('notify-summary', '{"action":"send"}'::jsonb)$$);
