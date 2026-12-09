-- Design switch (console V5.56.0): which console design each person gets.
--  profiles.ui_version: 'current' (the main console) or 'classic' (the frozen
--  pre-redesign console at /classic/). profiles.ui_admin: who may change it
--  (Scott). Profiles aren't writable by signed-in users directly, so the only
--  way to change either is set_ui_version(), which checks ui_admin.
alter table public.profiles add column if not exists ui_version text not null default 'current';
alter table public.profiles drop constraint if exists profiles_ui_version_check;
alter table public.profiles add constraint profiles_ui_version_check check (ui_version in ('current', 'classic'));
alter table public.profiles add column if not exists ui_admin boolean not null default false;
update public.profiles set ui_admin = true where lower(email) = 'scott@44interactive.com';

create or replace function public.set_ui_version(p_user uuid, p_version text)
returns text language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and ui_admin) then
    raise exception 'only the design admin can change this';
  end if;
  if p_version not in ('current', 'classic') then raise exception 'unknown design %', p_version; end if;
  update public.profiles set ui_version = p_version where id = p_user;
  if not found then raise exception 'no such user'; end if;
  return p_version;
end $$;
revoke all on function public.set_ui_version(uuid, text) from public, anon;
grant execute on function public.set_ui_version(uuid, text) to authenticated;
