-- Reputation Monitoring: Google fallback.
-- When a client's Local Incite location has no reviews for a month (location
-- not connected to the Google listing yet), the Overview and per-site tiles
-- use the Google Places snapshot instead (reputation_snapshots, source
-- 'google', the latest one captured before the month ended):
--   total_reviews / overall_rating = Google's count and rating
--   period_reviews = change in Google's count over the month, only when a
--   snapshot exists from before the month started (else NULL, never guessed)
--   sites = a single "Google" tile
-- The star breakdown stays Local Incite's (Google exposes only 5 reviews).
-- looker_reputation_reviews already falls back to Google review text.
-- Idempotent.

create or replace function public.seop_reputation_google_fallback(p_client uuid, p_month date, p_li_total integer)
returns table(use boolean, review_count integer, rating numeric, period_reviews integer)
language sql stable
set search_path to 'public'
as $$
  with e as (
    select s.review_count, s.rating from reputation_snapshots s
     where s.client_id = p_client and s.source = 'google' and s.error is null and s.review_count is not null
       and s.captured_at < (p_month + interval '1 month')
     order by s.captured_at desc limit 1),
  b as (
    select s.review_count from reputation_snapshots s
     where s.client_id = p_client and s.source = 'google' and s.error is null and s.review_count is not null
       and s.captured_at < p_month
     order by s.captured_at desc limit 1)
  select coalesce(p_li_total, 0) = 0 and coalesce((select review_count from e), 0) > 0,
         (select review_count from e), (select rating from e),
         (select e.review_count - b.review_count from e, b)
$$;

create or replace view public.looker_reputation_monthly as
 SELECT m.client_id, c.name AS client_name, c.url AS client_url, c.tier AS plan, g.name AS partner_group,
    m.month, to_char(m.month::timestamp with time zone, 'Mon YYYY'::text) AS month_label,
    m.month = date_trunc('month'::text, now())::date AS is_current_month,
    m.location_name,
    regexp_replace(m.location_address, '\s*,(\s*,)+'::text, ','::text, 'g'::text) AS location_address,
    CASE WHEN fb.use THEN fb.review_count ELSE m.total_reviews END AS total_reviews,
    CASE WHEN fb.use THEN fb.rating ELSE m.overall_rating END AS overall_rating,
    CASE WHEN fb.use THEN fb.period_reviews ELSE m.period_reviews END AS period_reviews,
    CASE WHEN fb.use THEN NULL::numeric ELSE m.period_rating END AS period_rating,
    4.4 AS industry_average_rating,
    s.star_total AS reviews_12m,
    (m.stars_12m ->> '1'::text)::integer AS stars_1_12m,
    (m.stars_12m ->> '2'::text)::integer AS stars_2_12m,
    (m.stars_12m ->> '3'::text)::integer AS stars_3_12m,
    (m.stars_12m ->> '4'::text)::integer AS stars_4_12m,
    (m.stars_12m ->> '5'::text)::integer AS stars_5_12m,
    round(100.0 * ((m.stars_12m ->> '1'::text)::integer)::numeric / NULLIF(s.star_total, 0)::numeric, 1) AS stars_1_pct_12m,
    round(100.0 * ((m.stars_12m ->> '2'::text)::integer)::numeric / NULLIF(s.star_total, 0)::numeric, 1) AS stars_2_pct_12m,
    round(100.0 * ((m.stars_12m ->> '3'::text)::integer)::numeric / NULLIF(s.star_total, 0)::numeric, 1) AS stars_3_pct_12m,
    round(100.0 * ((m.stars_12m ->> '4'::text)::integer)::numeric / NULLIF(s.star_total, 0)::numeric, 1) AS stars_4_pct_12m,
    round(100.0 * ((m.stars_12m ->> '5'::text)::integer)::numeric / NULLIF(s.star_total, 0)::numeric, 1) AS stars_5_pct_12m,
    m.captured_at
   FROM reputation_monthly m
     CROSS JOIN LATERAL ( SELECT COALESCE((m.stars_12m ->> '1'::text)::integer, 0) + COALESCE((m.stars_12m ->> '2'::text)::integer, 0) + COALESCE((m.stars_12m ->> '3'::text)::integer, 0) + COALESCE((m.stars_12m ->> '4'::text)::integer, 0) + COALESCE((m.stars_12m ->> '5'::text)::integer, 0) AS star_total) s
     CROSS JOIN LATERAL public.seop_reputation_google_fallback(m.client_id, m.month, m.total_reviews) fb
     JOIN clients c ON c.id = m.client_id
     LEFT JOIN partner_groups g ON g.id = c.partner_group_id;

create or replace view public.looker_reputation_sites as
 SELECT m.client_id, c.name AS client_name, c.url AS client_url, c.tier AS plan, g.name AS partner_group,
    m.month, to_char(m.month::timestamp with time zone, 'Mon YYYY'::text) AS month_label,
    t.x ->> 'site'::text AS review_site,
    t.n::integer AS site_order,
    (t.x ->> 'total_reviews'::text)::integer AS total_reviews,
    (t.x ->> 'rating'::text)::numeric AS rating,
    (t.x ->> 'period_reviews'::text)::integer AS period_reviews,
    (t.x ->> 'period_rating'::text)::numeric AS period_rating,
    m.captured_at
   FROM reputation_monthly m
     CROSS JOIN LATERAL public.seop_reputation_google_fallback(m.client_id, m.month, m.total_reviews) fb
     CROSS JOIN LATERAL jsonb_array_elements(
       CASE WHEN fb.use THEN jsonb_build_array(jsonb_build_object('site', 'Google', 'total_reviews', fb.review_count,
              'rating', fb.rating, 'period_reviews', fb.period_reviews, 'period_rating', NULL))
            ELSE m.sites END) WITH ORDINALITY t(x, n)
     JOIN clients c ON c.id = m.client_id
     LEFT JOIN partner_groups g ON g.id = c.partner_group_id;

revoke all on public.looker_reputation_monthly from anon, authenticated;
revoke all on public.looker_reputation_sites from anon, authenticated;
grant select on public.looker_reputation_monthly to looker_reader;
grant select on public.looker_reputation_sites to looker_reader;
