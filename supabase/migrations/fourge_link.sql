-- Fourge sites connect by themselves (the fourge-link function). Once an hour the
-- clients on Fourge that aren't connected yet are asked to: a client added here,
-- or switched to Fourge, is connected within the hour without anyone doing
-- anything. Deploy fourge-link first. Safe to run more than once.
select cron.unschedule('seop-hourly-fourge-connect') where exists (select 1 from cron.job where jobname = 'seop-hourly-fourge-connect');
select cron.schedule('seop-hourly-fourge-connect', '35 * * * *',
  $$select public.seop_invoke_function('fourge-link', '{"action":"connect_all"}'::jsonb)$$);
