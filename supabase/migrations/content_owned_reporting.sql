-- Content lists that match the report's "Content Published" total.
--
-- 1. content_drafts.approved_at: when a draft was approved (stamped by a
--    trigger; cleared if it is un-approved). Existing approvals are backfilled
--    from updated_at, the closest record available.
-- 2. looker_report_items_monthly gains section 'content_owned' (section 2):
--    every piece approved up to each report's build time, across ALL of the
--    client's packages. title = content title, category = type label,
--    item_date = approval date. It is the list behind content_published_total
--    ("What You Own So Far"); 'content_published' stays the cycle's list.
--    Read live from the content tables, so past reports get it too. The
--    cutoff is the snapshot's build time, or data.content_cutoff when a
--    report was restated to include later work.
-- Idempotent.

alter table public.content_drafts add column if not exists approved_at timestamptz;

update public.content_drafts set approved_at = updated_at
 where approved and approved_at is null;

create or replace function public.seop_stamp_draft_approval()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if new.approved then
    if tg_op = 'INSERT' or not coalesce(old.approved, false) then
      new.approved_at := coalesce(new.approved_at, now());
    end if;
  else
    new.approved_at := null;
  end if;
  return new;
end $$;

drop trigger if exists content_drafts_stamp_approval on public.content_drafts;
create trigger content_drafts_stamp_approval
  before insert or update of approved on public.content_drafts
  for each row execute function public.seop_stamp_draft_approval();

create or replace view public.looker_report_items_monthly as
 SELECT i.report_id, i.client_id, i.client_name, i.client_url, i.plan, i.partner_group, i.report_date,
    i.section_number, i.section, i.item_order, i.title, i.detail, i.category, i.item_date,
    i.count_value, i.volume, i.position_before, i.position_after,
    i.gsc_queries, i.gsc_impressions, i.gsc_clicks, i.ai_mentions, i.ai_sov_pct,
    i.is_latest, i.report_month, i.is_month_final,
    i.position_before_label, i.position_after_label,
    NULL::text AS al_listing_url
   FROM looker_report_items i
  WHERE i.is_month_final
UNION ALL
 SELECT r.report_id, r.client_id, r.client_name, r.client_url, r.plan, r.partner_group, r.report_date,
    10 AS section_number, 'advice_local_directory'::text AS section,
    row_number() OVER (PARTITION BY r.report_id ORDER BY d.directory)::integer AS item_order,
    d.directory AS title, d.initial_status AS detail, d.status_group AS category, d.fetched_at AS item_date,
    NULL::numeric, NULL::numeric, NULL::numeric, NULL::numeric,
    NULL::numeric, NULL::numeric, NULL::numeric, NULL::numeric, NULL::numeric,
    r.is_latest, r.report_month, r.is_month_final,
    NULL::text, NULL::text,
    d.listing_url AS al_listing_url
   FROM looker_reports_monthly r
     JOIN advice_local_directory_status d ON d.client_id = r.client_id
      AND date_trunc('month'::text, d.fetched_at)::date = r.report_month
UNION ALL
 SELECT r.report_id, r.client_id, r.client_name, r.client_url, r.plan, r.partner_group, r.report_date,
    5 AS section_number, 'all_ranking'::text AS section,
    row_number() OVER (PARTITION BY r.report_id ORDER BY k."position", k.keyword)::integer AS item_order,
    k.keyword AS title, NULL::text AS detail, 'organic_ranking'::text AS category,
    NULL::timestamp with time zone AS item_date,
    NULL::numeric, k.volume::numeric, NULL::numeric, k."position"::numeric,
    NULL::numeric, NULL::numeric, NULL::numeric, NULL::numeric, NULL::numeric,
    r.is_latest, r.report_month, r.is_month_final,
    NULL::text, '#'::text || k."position"::text,
    NULL::text
   FROM looker_reports_monthly r
     JOIN report_snapshots rs ON rs.id = r.report_id
     JOIN keywords k ON k.audit_id = rs.audit_id
  WHERE k."position" >= 1 AND k."position" <= 100 AND k.keyword IS NOT NULL
UNION ALL
 SELECT r.report_id, r.client_id, r.client_name, r.client_url, r.plan, r.partner_group, r.report_date,
    2 AS section_number, 'content_owned'::text AS section,
    row_number() OVER (PARTITION BY r.report_id ORDER BY o.approved_on, o.title)::integer AS item_order,
    o.title, NULL::text AS detail, o.type_label AS category, o.approved_on AS item_date,
    NULL::numeric, NULL::numeric, NULL::numeric, NULL::numeric,
    NULL::numeric, NULL::numeric, NULL::numeric, NULL::numeric, NULL::numeric,
    r.is_latest, r.report_month, r.is_month_final,
    NULL::text, NULL::text,
    NULL::text
   FROM looker_reports_monthly r
   CROSS JOIN LATERAL (
     SELECT coalesce(d.title, t.title) AS title,
       CASE t.kind::text
         WHEN 'blog' THEN 'Blog article' WHEN 'landing' THEN 'Landing page'
         WHEN 'service' THEN 'Service page' WHEN 'pillar' THEN 'Pillar article'
         WHEN 'gbp_post' THEN 'Business Profile post' WHEN 'faq' THEN 'FAQ content'
         ELSE t.kind::text END AS type_label,
       coalesce(d.approved_at, d.updated_at, t.created_at) AS approved_on
     FROM content_topics t
     JOIN packages p ON p.id = t.package_id
     LEFT JOIN LATERAL (
       SELECT cd.title, cd.approved_at, cd.updated_at FROM content_drafts cd
        WHERE cd.topic_id = t.id AND cd.approved
        ORDER BY coalesce(cd.approved_at, cd.updated_at) LIMIT 1
     ) d ON true
     WHERE p.client_id = r.client_id
       AND coalesce(t.status, '') <> 'retired'
       AND (t.status IN ('approved', 'published') OR d.updated_at IS NOT NULL)
       AND coalesce(d.approved_at, d.updated_at, t.created_at)
           <= coalesce((SELECT coalesce((rs.data->>'content_cutoff')::timestamptz, rs.built_at) FROM report_snapshots rs WHERE rs.id = r.report_id), r.report_date)
   ) o;

revoke all on public.looker_report_items_monthly from anon, authenticated;
grant select on public.looker_report_items_monthly to looker_reader;
