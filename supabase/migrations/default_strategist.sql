-- Default SEO/AEO strategist on client setup.
-- Each partner group has one strategist who handles social, SEO/AEO and
-- email for its clients: the group's "Social media strategist" in the console
-- (app_settings 'social_strategists': groups.<group id> = Trello @handle,
-- clients.<client id> = per-client override). A client added without a
-- strategist gets that person, matched to a strategist account by
-- profiles.trello_username. The console pre-selects the same person in the
-- Add client form; this trigger covers every other insert path.
-- Idempotent.

create or replace function public.seop_default_strategist()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v jsonb; h text; pid uuid;
begin
  if new.strategist_id is not null then return new; end if;
  select value into v from app_settings where key = 'social_strategists';
  if v is null then return new; end if;
  h := coalesce(v->'clients'->>new.id::text, v->'groups'->>new.partner_group_id::text);
  if h is null or h = '' then return new; end if;
  select id into pid from profiles
   where role = 'strategist' and lower(ltrim(coalesce(trello_username, ''), '@')) = lower(ltrim(h, '@'))
   order by created_at limit 1;
  if pid is not null then
    new.strategist_id := pid;
    new.assigned_at := coalesce(new.assigned_at, now());
  end if;
  return new;
end $$;

drop trigger if exists clients_default_strategist on public.clients;
create trigger clients_default_strategist
  before insert on public.clients
  for each row execute function public.seop_default_strategist();
