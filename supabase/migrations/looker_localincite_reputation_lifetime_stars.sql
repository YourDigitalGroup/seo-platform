-- Rep monitoring pie chart: break down EVERY review (lifetime), not just the
-- last 12 months. star_count / star_pct on the star_rating rows now come from
-- reputation_monthly.stars_all (Local Incite's lifetime breakdown, as of the
-- month end; reputation function 1.4.0+), falling back to the 12-month counts
-- where a lifetime figure isn't available. Rewrites the live view definition
-- in place so every other column stays exactly as it is.
do $$
declare d text; n text;
begin
  d := pg_get_viewdef('public.looker_localincite_reputation'::regclass, true);
  n := replace(d, E'm.stars_12m\n           FROM looker_reputation_monthly rm',
                  E'm.stars_12m,\n            m.stars_all\n           FROM looker_reputation_monthly rm');
  if n = d then raise exception 'base CTE pattern not found'; end if;
  d := n;
  n := replace(d,
    'VALUES (1,b_1.stars_1_12m,b_1.stars_1_pct_12m), (2,b_1.stars_2_12m,b_1.stars_2_pct_12m), (3,b_1.stars_3_12m,b_1.stars_3_pct_12m), (4,b_1.stars_4_12m,b_1.stars_4_pct_12m), (5,b_1.stars_5_12m,b_1.stars_5_pct_12m)',
    'VALUES '
    || '(1, COALESCE((b_1.stars_all ->> ''1'')::integer, b_1.stars_1_12m), CASE WHEN b_1.stars_all IS NOT NULL THEN round(100.0 * (b_1.stars_all ->> ''1'')::numeric / NULLIF((SELECT sum(e.value::numeric) FROM jsonb_each_text(b_1.stars_all) e), 0), 1) ELSE b_1.stars_1_pct_12m END), '
    || '(2, COALESCE((b_1.stars_all ->> ''2'')::integer, b_1.stars_2_12m), CASE WHEN b_1.stars_all IS NOT NULL THEN round(100.0 * (b_1.stars_all ->> ''2'')::numeric / NULLIF((SELECT sum(e.value::numeric) FROM jsonb_each_text(b_1.stars_all) e), 0), 1) ELSE b_1.stars_2_pct_12m END), '
    || '(3, COALESCE((b_1.stars_all ->> ''3'')::integer, b_1.stars_3_12m), CASE WHEN b_1.stars_all IS NOT NULL THEN round(100.0 * (b_1.stars_all ->> ''3'')::numeric / NULLIF((SELECT sum(e.value::numeric) FROM jsonb_each_text(b_1.stars_all) e), 0), 1) ELSE b_1.stars_3_pct_12m END), '
    || '(4, COALESCE((b_1.stars_all ->> ''4'')::integer, b_1.stars_4_12m), CASE WHEN b_1.stars_all IS NOT NULL THEN round(100.0 * (b_1.stars_all ->> ''4'')::numeric / NULLIF((SELECT sum(e.value::numeric) FROM jsonb_each_text(b_1.stars_all) e), 0), 1) ELSE b_1.stars_4_pct_12m END), '
    || '(5, COALESCE((b_1.stars_all ->> ''5'')::integer, b_1.stars_5_12m), CASE WHEN b_1.stars_all IS NOT NULL THEN round(100.0 * (b_1.stars_all ->> ''5'')::numeric / NULLIF((SELECT sum(e.value::numeric) FROM jsonb_each_text(b_1.stars_all) e), 0), 1) ELSE b_1.stars_5_pct_12m END)');
  if n = d then raise exception 'star VALUES pattern not found'; end if;
  execute 'create or replace view public.looker_localincite_reputation as ' || n;
end $$;
grant select on public.looker_localincite_reputation to looker_reader;
