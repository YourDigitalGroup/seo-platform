-- Business Profile posts scheduled ahead inside Google: when the strategist
-- marked it (delivered_at holds the date it actually posts).
alter table public.deliverables add column if not exists gbp_scheduled_at timestamptz;
