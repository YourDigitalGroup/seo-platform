-- Topic approval gate + calendar extras (console V5.68.0).
--  1. content_topics.topic_approved_at / topic_approved_by: a new topic waits
--     for a person to approve it before anything is written. The scheduled
--     draft-backlog job (run-scheduled) only writes approved topics, and the
--     console no longer writes every new topic right after an audit. Topics
--     that already have a draft (or were approved, or retired) count as
--     approved.
--  2. deliverables.extra: a tactic added on top of the contract ("Extra").
--     It gets a badge, doesn't count against the contract meters, and the
--     re-planner never removes it. deliverables.state 'tray' = removed from
--     the calendar into the "Not yet scheduled" tray (no date).
--  3. seop_dashboard(): adds topics_waiting (My Day: "Approve N new topics")
--     and leaves tray items out of the due / overdue counts.
alter table public.content_topics add column if not exists topic_approved_at timestamptz;
alter table public.content_topics add column if not exists topic_approved_by uuid;
update public.content_topics set topic_approved_at = coalesce(created_at, now())
  where topic_approved_at is null and status <> 'queued';
create index if not exists content_topics_waiting_idx on public.content_topics (package_id) where status = 'queued' and topic_approved_at is null;
alter table public.deliverables add column if not exists extra boolean not null default false;

create or replace function public.seop_dashboard()
returns jsonb language sql stable security definer set search_path = public as $$
with c as (
  select c.id, c.name, c.url, c.tier, c.strategist_id, c.partner_group_id, c.addons, c.setup,
         c.gsc_connected, c.gbp_connected, c.wp_connected, c.ga4_connected, (c.wp_api_key is not null) as wp_key,
         c.engagement_start_date, c.contract_end_date, c.contract_is_evergreen, c.created_at,
         c.al_client_id, c.gbp_place_id, c.local_incite_location_id, c.trello_card_id,
         g.name as group_name, g.am_name, lower(g.am_email) as am_email
  from clients c left join partner_groups g on g.id = c.partner_group_id
  where c.status = 'active' and public.is_staff()   -- staff only: this function reads past table permissions
),
snap as (
  select distinct on (s.client_id) s.client_id, s.report_date, s.built_at,
    jsonb_build_object('report_version', s.data->'report_version', 'state', s.data->'state', 'review_flags', s.data->'review_flags',
      'review_recommended', s.data->'review_recommended', 'gsc_connected', s.data->'gsc_connected', 'gsc_clicks', s.data->'gsc_clicks',
      'gsc_impressions', s.data->'gsc_impressions', 'gsc_clicks_last_cycle', s.data->'gsc_clicks_last_cycle',
      'gsc_impressions_last_cycle', s.data->'gsc_impressions_last_cycle', 'est_visits', s.data->'est_visits', 'est_visits_delta', s.data->'est_visits_delta',
      'ranking_keywords', s.data->'ranking_keywords', 'ranking_keywords_delta', s.data->'ranking_keywords_delta', 'audit_score', s.data->'audit_score',
      'program_month', s.data->'program_month', 'ai_mention_rate_pct', s.data->'ai_mention_rate_pct', 'cycle_content_count', s.data->'cycle_content_count',
      'cycle_fixes_deployed', s.data->'cycle_fixes_deployed', 'window_ok', s.data->'window_ok') as d
  from report_snapshots s where s.client_id in (select id from c)
  order by s.client_id, s.built_at desc
),
dl as (
  select client_id,
    count(*) filter (where due_at < date_trunc('day', now()) and state not in ('delivered', 'skipped', 'tray')) as overdue,
    count(*) filter (where due_at >= date_trunc('day', now()) and due_at < date_trunc('day', now()) + interval '1 day' and state not in ('delivered', 'skipped', 'tray')) as due_today,
    count(*) filter (where due_at >= date_trunc('day', now()) and due_at < date_trunc('day', now()) + interval '7 days' and state not in ('delivered', 'skipped', 'tray')) as due_week,
    count(*) filter (where delivered_at >= date_trunc('month', now())) as delivered_month,
    min(due_at) filter (where due_at >= date_trunc('day', now()) and state not in ('delivered', 'skipped', 'tray')) as next_due
  from deliverables where client_id in (select id from c) group by client_id
),
appr as (
  select p.client_id, count(*) filter (where t.status = 'drafted') as n,
    count(*) filter (where t.status = 'queued' and t.topic_approved_at is null) as waiting
  from content_topics t join packages p on p.id = t.package_id
  where t.status in ('drafted', 'queued') and p.client_id in (select id from c) group by p.client_id
),
live as (
  select client_id, count(*) filter (where published_at >= date_trunc('month', now())) as month, max(published_at) as last
  from wp_publish_events where client_id in (select id from c) group by client_id
),
push as (
  select distinct on (client_id) client_id, pushed_at, ok, scheduled from site_pushes where client_id in (select id from c) order by client_id, pushed_at desc
),
rep as (
  select distinct on (client_id) client_id, month, total_reviews, overall_rating, period_reviews,
    lag(total_reviews) over (partition by client_id order by month) as prev_total
  from reputation_monthly where client_id in (select id from c) order by client_id, month desc
),
llo as (
  select distinct on (client_id) client_id, report_month, live_count, directory_count, attn_count
  from advice_local_directory_monthly where client_id in (select id from c) order by client_id, report_month desc
),
gbp as (
  select distinct on (client_id) client_id, report_month, call_clicks, website_clicks, directions_requests,
    coalesce(search_views, 0) + coalesce(maps_views, 0) as views
  from gbp_performance_monthly where client_id in (select id from c) order by client_id, report_month desc
)
select coalesce(jsonb_agg(jsonb_build_object(
  'id', c.id, 'name', c.name, 'url', c.url, 'tier', c.tier, 'strategist_id', c.strategist_id, 'group_id', c.partner_group_id,
  'group', c.group_name, 'am_name', c.am_name, 'am_email', c.am_email, 'addons', c.addons, 'setup', c.setup,
  'gsc', c.gsc_connected, 'gbp', c.gbp_connected, 'wp', c.wp_connected, 'wp_key', c.wp_key, 'ga4', c.ga4_connected,
  'llo_on', c.al_client_id is not null, 'rep_on', (c.gbp_place_id is not null or c.local_incite_location_id is not null),
  'start', c.engagement_start_date, 'end', c.contract_end_date, 'evergreen', c.contract_is_evergreen, 'created_at', c.created_at,
  'snap', case when snap.client_id is null then null else snap.d || jsonb_build_object('report_date', snap.report_date, 'built_at', snap.built_at) end,
  'health', (select jsonb_build_object('status', h.last_status, 'ok_at', h.last_success_at, 'tried_at', h.last_attempt_at, 'error', h.error_code, 'note', h.validation_note,
              'clicks', h.property_clicks, 'impressions', h.property_impressions) from gsc_pull_health h where h.client_id = c.id),
  'dl', jsonb_build_object('overdue', coalesce(dl.overdue, 0), 'today', coalesce(dl.due_today, 0), 'week', coalesce(dl.due_week, 0),
        'delivered_month', coalesce(dl.delivered_month, 0), 'next_due', dl.next_due),
  'to_approve', coalesce(appr.n, 0), 'topics_waiting', coalesce(appr.waiting, 0),
  'live_month', coalesce(live.month, 0), 'live_last', live.last,
  'push', case when push.client_id is null then null else jsonb_build_object('at', push.pushed_at, 'ok', push.ok, 'scheduled', push.scheduled) end,
  'rep', case when rep.client_id is null then null else jsonb_build_object('month', rep.month, 'total', rep.total_reviews, 'rating', rep.overall_rating, 'new', rep.period_reviews, 'prev_total', rep.prev_total) end,
  'llo', case when llo.client_id is null then null else jsonb_build_object('month', llo.report_month, 'live', llo.live_count, 'total', llo.directory_count, 'attn', llo.attn_count) end,
  'gbpm', case when gbp.client_id is null then null else jsonb_build_object('month', gbp.report_month, 'calls', gbp.call_clicks, 'web', gbp.website_clicks, 'dirs', gbp.directions_requests, 'views', gbp.views) end
) order by c.name), '[]'::jsonb)
from c
left join snap on snap.client_id = c.id
left join dl on dl.client_id = c.id
left join appr on appr.client_id = c.id
left join live on live.client_id = c.id
left join push on push.client_id = c.id
left join rep on rep.client_id = c.id
left join llo on llo.client_id = c.id
left join gbp on gbp.client_id = c.id
$$;
revoke all on function public.seop_dashboard() from public, anon;
grant execute on function public.seop_dashboard() to authenticated;
