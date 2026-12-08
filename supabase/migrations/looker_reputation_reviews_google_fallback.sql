-- "Public Reviews" in Looker: Local Incite's review list is preferred for
-- clients linked to it, but some linked locations return totals without any
-- individual reviews (Rollins, Hoksbergen & De Stigter, Rock's Liquors, AAA,
-- Warsaw Masonry), which left the table empty. Fall back to the reviews pulled
-- from Google whenever Local Incite has none for that client.
create or replace view public.looker_reputation_reviews as
 SELECT r.client_id,
    c.name AS client_name,
    c.url AS client_url,
    c.tier AS plan,
    g.name AS partner_group,
    date_trunc('month'::text, r.published_at)::date AS month,
    r.published_at,
    r.published_at::date AS review_date,
    COALESCE(r.site, 'Google'::text) AS review_site,
    r.author AS reviewer,
    r.rating,
    r.text AS review_text,
    r.review_url,
    r.location_name,
    regexp_replace(r.location_address, '\s*,(\s*,)+'::text, ','::text, 'g'::text) AS location_address,
    (COALESCE(r.site, 'Google'::text) || ' Review By '::text) || COALESCE(r.author, 'a customer'::text) AS review_heading,
        CASE
            WHEN r.rating IS NOT NULL THEN repeat('★'::text, GREATEST(0, LEAST(5, r.rating)))
            ELSE NULL::text
        END AS stars_label
   FROM reputation_reviews r
     JOIN clients c ON c.id = r.client_id
     LEFT JOIN partner_groups g ON g.id = c.partner_group_id
  WHERE r.published_at IS NOT NULL AND r.source =
        CASE
            WHEN c.local_incite_location_id IS NOT NULL AND EXISTS (
              SELECT 1 FROM reputation_reviews x
               WHERE x.client_id = r.client_id AND x.source = 'local_incite'::text) THEN 'local_incite'::text
            ELSE 'google'::text
        END;
grant select on public.looker_reputation_reviews to looker_reader;
