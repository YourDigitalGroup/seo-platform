-- "Second location" add-on: one website serving two locations on two plans
-- (e.g. Prestige: SEO Pro for one location, SEO Starter for the other). The
-- client's main plan stays as is; the add-on adds an SEO Starter's monthly
-- content on top so the totals are one lump sum, counted against the
-- contract like any other plan item. Available on every tier. Idempotent.
insert into public.service_templates (tier, name, engine, content_kind, cadence_type, recurrence_interval, quantity_per_interval, quantity_total, auto, sort_order, active, is_addon, addon_key)
select t.tier, x.name, 'content', x.kind, x.cadence, 1, x.per, x.total, true, x.sort, true, true, 'second_location'
from (values ('starter'), ('builder'), ('pro')) as t(tier)
cross join (values
  ('GBP Management & Posting (second location)', 'gbp_post', 'recurring', 1, null::int, 11),
  ('Branded Blog Writing (second location)', 'blog', 'fixed_quantity', null::int, 1, 21)
) as x(name, kind, cadence, per, total, sort)
where not exists (select 1 from public.service_templates s where s.tier = t.tier and s.addon_key = 'second_location' and s.name = x.name);
