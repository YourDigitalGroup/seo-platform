-- Best audit per day: when an audit is re-run, only the highest-scoring run
-- of that day (America/Chicago; ties go to the latest run) counts for
-- scores, history, client cards and reports. The other runs stay stored
-- with superseded = true so admins can still open them for diagnostics.
alter table public.audits add column if not exists superseded boolean not null default false;
create index if not exists audits_client_kept_idx on public.audits (client_id, run_at desc) where not superseded;

create or replace function public.audits_pick_best_of_day(p_client uuid, p_day date)
returns void language sql security definer set search_path = public as $$
  with ranked as (
    select id, row_number() over (order by score desc nulls last, run_at desc) as rn
    from public.audits
    where client_id = p_client and (run_at at time zone 'America/Chicago')::date = p_day
  )
  update public.audits a set superseded = (r.rn > 1)
  from ranked r
  where a.id = r.id and a.superseded is distinct from (r.rn > 1);
$$;

create or replace function public.audits_best_of_day_trg()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.client_id is not null and new.run_at is not null then
    perform public.audits_pick_best_of_day(new.client_id, (new.run_at at time zone 'America/Chicago')::date);
  end if;
  return null;
end $$;

drop trigger if exists audits_best_of_day on public.audits;
create trigger audits_best_of_day
  after insert or update of score, run_at on public.audits
  for each row execute function public.audits_best_of_day_trg();

-- backfill every existing client-day
select public.audits_pick_best_of_day(client_id, d)
from (select distinct client_id, (run_at at time zone 'America/Chicago')::date d
      from public.audits where client_id is not null and run_at is not null) x;
