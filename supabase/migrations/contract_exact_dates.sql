-- Exact contract dates. The start date was always editable through the
-- "current month" picker (it backdates engagement_start_date); now a
-- strategist can also type the exact start date, and an exact END date when
-- a contract doesn't end on a whole month (contract_end_on). The computed
-- contract_end_date uses the override when there is one, so reports, emails
-- and Looker all follow it.
alter table public.clients add column if not exists contract_end_on date;
alter table public.clients alter column contract_end_date set expression as (
  case
    when contract_is_evergreen or engagement_start_date is null then null::date
    when contract_end_on is not null then contract_end_on
    else (engagement_start_date + make_interval(months => contract_length_months))::date
  end);
