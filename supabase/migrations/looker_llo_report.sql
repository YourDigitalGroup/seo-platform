-- Local Listing Optimization (LLO) report data for Looker Studio.
-- Clients on an SEO plan forget they have LLO and buy listing services
-- elsewhere. These views give the report page what it needs to make the
-- service obvious: a summary per client with ready-to-use sentences, every
-- directory with a friendly name and link (major ones first), and the
-- searches being tracked. Current state; one row per client / directory.
-- Idempotent; safe to re-run.

-- Friendly names and ordering for the directories Advice Local reports.
create or replace view public.looker_llo_directory_names as
select * from (values
  ('Apple', 'Apple Maps', 1, true),
  ('Bing', 'Bing Places', 2, true),
  ('Waze', 'Waze', 3, true),
  ('Uber', 'Uber', 4, true),
  ('MapQuest', 'MapQuest', 5, true),
  ('Here Live Maps', 'HERE Maps', 6, true),
  ('FourSquare', 'Foursquare', 7, true),
  ('YellowPages', 'YellowPages', 8, true),
  ('Superpages', 'Superpages', 9, true),
  ('DnB', 'Dun & Bradstreet', 10, true),
  ('Chamber of Commerce', 'Chamber of Commerce', 11, true),
  ('Alignable', 'Alignable', 12, true),
  ('Verizon411', 'Verizon 411', 13, false),
  ('DexKnows', 'DexKnows', 14, false),
  ('City Search', 'Citysearch', 15, false),
  ('Insider Pages', 'Insider Pages', 16, false),
  ('BrownBook-Manual', 'Brownbook', 50, false),
  ('MerchantCircle-Manual', 'MerchantCircle', 50, false),
  ('OpenDi.us', 'Opendi', 50, false),
  ('Site.cards', 'Site.cards', 50, false)
) as t(directory, display_name, sort_order, is_major);

-- Every directory per client, readable.
create or replace view public.looker_llo_directories as
select
  c.id as client_id, c.name as client_name, c.url as client_url, g.name as partner_group,
  coalesce(n.display_name, d.directory) as directory,
  case d.status_group
    when 'live' then 'Live'
    when 'verify' then 'Waiting on verification'
    when 'attn' then 'Needs attention'
    else 'In progress' end as status_label,
  (d.status_group = 'live') as is_live,
  coalesce(n.is_major, false) as is_major,
  coalesce(n.sort_order, 30) as sort_order,
  nullif(d.listing_url, '') as listing_url,
  d.fetched_at as last_checked_at
from public.advice_local_directory_status d
join public.clients c on c.id = d.client_id
left join public.partner_groups g on g.id = c.partner_group_id
left join public.looker_llo_directory_names n on n.directory = d.directory;

-- One row per client: the service, its counts and sentences for the page.
create or replace view public.looker_llo_summary as
with dirs as (
  select client_id,
    count(*)::integer as directories_total,
    count(*) filter (where is_live)::integer as directories_live,
    count(*) filter (where status_label = 'In progress' or status_label = 'Waiting on verification')::integer as directories_in_progress,
    count(*) filter (where status_label = 'Needs attention')::integer as directories_needing_attention,
    max(last_checked_at) as last_checked_at,
    (array_agg(directory order by sort_order, directory) filter (where is_live and is_major))[1:4] as top_live
  from public.looker_llo_directories group by client_id
), kw as (
  select c.id as client_id, count(*)::integer as searches_tracked
  from public.clients c, generate_series(1, 40) i
  where nullif(trim(c.intake ->> ('kw' || i)), '') is not null
  group by c.id
)
select
  c.id as client_id, c.name as client_name, c.url as client_url, g.name as partner_group,
  c.tier::text as plan,
  case c.tier::text when 'starter' then 'SEO Starter' when 'builder' then 'SEO Pro' when 'pro' then 'AEO Pro' else c.tier::text end as plan_label,
  'Local Listing Optimization'::text as service_name,
  true as included_in_plan,
  c.engagement_start_date as included_since,
  case when c.al_client_id is not null and coalesce(d.directories_total, 0) > 0 then 'Active' else 'Being set up' end as service_status,
  coalesce(d.directories_total, 0) as directories_total,
  coalesce(d.directories_live, 0) as directories_live,
  coalesce(d.directories_in_progress, 0) as directories_in_progress,
  coalesce(d.directories_needing_attention, 0) as directories_needing_attention,
  coalesce(k.searches_tracked, 0) as searches_tracked,
  d.last_checked_at,
  -- sentences for the page
  'Local Listing Optimization is included in your '
    || case c.tier::text when 'starter' then 'SEO Starter' when 'builder' then 'SEO Pro' when 'pro' then 'AEO Pro' else 'SEO' end
    || ' plan' || coalesce(' since ' || to_char(c.engagement_start_date, 'FMMonth YYYY'), '') || '.' as included_line,
  case
    when coalesce(d.directories_live, 0) > 0 then
      'Your business is live on ' || d.directories_live || ' directories, apps and maps'
      || coalesce(', including ' || array_to_string(d.top_live[1:array_length(d.top_live, 1) - 1], ', ')
         || case when array_length(d.top_live, 1) > 1 then ' and ' else '' end || d.top_live[array_length(d.top_live, 1)], '')
      || '.'
    else 'We are setting up your business listing across our directory network.'
  end as headline,
  case when coalesce(d.directories_in_progress, 0) > 0
    then d.directories_in_progress || ' more ' || case when d.directories_in_progress = 1 then 'is' else 'are' end || ' in progress.'
    else null end as in_progress_line,
  'We keep your name, address, phone number and hours the same everywhere, so customers and search engines get the right details.'::text as what_we_do_line,
  'If another company offers you listing management, it is already part of your plan. Talk to us first.'::text as already_included_note
from public.clients c
left join public.partner_groups g on g.id = c.partner_group_id
left join dirs d on d.client_id = c.id
left join kw k on k.client_id = c.id
where c.status in ('active', 'onboarding');

-- The searches being tracked (the client's searches to win).
create or replace view public.looker_llo_searches as
select c.id as client_id, c.name as client_name, g.name as partner_group, i as item_order,
  trim(c.intake ->> ('kw' || i)) as search,
  nullif(trim(c.intake ->> ('kwl' || i)), '') as location
from public.clients c
left join public.partner_groups g on g.id = c.partner_group_id
cross join generate_series(1, 40) i
where nullif(trim(c.intake ->> ('kw' || i)), '') is not null;

revoke all on public.looker_llo_directory_names, public.looker_llo_directories, public.looker_llo_summary, public.looker_llo_searches from anon, authenticated;
grant select on public.looker_llo_directory_names, public.looker_llo_directories, public.looker_llo_summary, public.looker_llo_searches to looker_reader;
