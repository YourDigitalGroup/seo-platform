-- The console's baseline strip reads gsc_pull_health as the signed-in staff
-- user; the table had RLS on with no grant or policy, so every read failed
-- with "permission denied". Staff read only, like gsc_search_appearance.
grant select on public.gsc_pull_health to authenticated;
drop policy if exists gsc_pull_health_staff_read on public.gsc_pull_health;
create policy gsc_pull_health_staff_read on public.gsc_pull_health for select to authenticated using (public.is_staff());
