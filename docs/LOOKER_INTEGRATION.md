# Looker Studio + TapClicks integration

Everything in the client **SEO & AEO Progress Report** (all eight sections,
every number, list, grade and plan item) is available to Looker Studio and
TapClicks. Both tools connect the same way: TapClicks' PostgreSQL connector
takes the same connection details as Looker's. A token-protected CSV feed is
the fallback for TapClicks plans without a database connector.

## What's in the data source

`supabase/migrations/looker_views.sql` creates seven read-only views.

**The progress report.** Each time a report is built, `generate-report`
2.2.0+ saves exactly what it rendered, so these views match the PDF:

| View | One row per | Covers |
|---|---|---|
| `looker_reports` | report | every headline number: program month/phase/state + summary (§1), content published, fixes deployed, schema types, audit checks passing vs baseline (§2), this cycle's counts (§3), Search Console query surface/impressions/clicks/striking distance with last-cycle and baseline (§4), ranking keywords, est. visits, domain authority with baseline and the delta notes (§5), AEO readiness %, AI citation metrics (§6), next-actions count and review flag (§8). `is_latest` marks each client's newest report. |
| `looker_report_grades` | pillar per report | §7: baseline / last cycle / now, not-assessed + coverage, regression, and the "Notes & next moves" text |
| `looker_report_items` | list line per report | every table in the report, keyed by `section`: `content_by_type`, `schema_types` (§2) · `fixes_deployed`, `content_published` (§3: content approved this cycle, across all of the client's packages) · `gsc_trend`, `early_movement` (§4) · `position_improvements`, `newly_ranking` (§5) · `citation_trend` (§6) · `next_actions`, `verified_fixed`, `not_pursuing`, `roadmap` (§8) |

**Monthly dashboards: use the `_monthly` versions.** The weekly rebuild
(plus any manual Rebuild) leaves several reports per client per month, so a
month-long date range returns several rows and scorecards add them up.
`looker_reports_monthly`, `looker_report_grades_monthly` and
`looker_report_items_monthly` keep only each client's **last report of each
calendar month**: same columns, one report per client per month. Put the
dashboard's date range on `report_date` and every widget stays in step.

Display-ready text fields on `looker_reports` (scorecards can't show text,
so use a table or text chart): `phase_banner` ("FOUNDATION | Months 1–3
build & deploy assets"), `phase_title`, `phase_detail`, `program_label`,
`checks_change_label` ("+8 since baseline (33 → 41 of 61)"),
`checks_passing_pct` / `checks_baseline_pct`, `ai_citation_status`,
`aeo_readiness_label`, `yoy_note`, `cycle_fixes_note`. On
`looker_report_items`: `position_before_label` / `position_after_label`
("#6").

**Platform data** (live, not tied to a report build):

| View | One row per |
|---|---|
| `looker_audits` | audit run: score, all grades, headline metrics |
| `looker_clients` | client: roster, contract, latest score |
| `looker_content` | content piece: pipeline status |
| `looker_deliverables` | campaign deliverable: planned vs delivered per month |

Every view carries `client_id`, `client_url` and `partner_group`. Blend on
`report_id` (report views) or `client_id` (everything).

## Content lists

`looker_report_items_monthly` section **`content_owned`** lists every piece
behind the "Content Published" total ("What You Own So Far"): `title`,
`category` (type: Landing page, Blog article, ...) and `item_date` (approval
date), for each monthly report. Use it for the program-to-date content table;
`content_published` is only the current cycle's work and is often empty in a
month with no new approvals. (`content_owned_reporting.sql`)

## Reputation Monitoring pages

`supabase/migrations/reputation_looker.sql` (applied on the live project)
adds three views fed by Local Incite through the `reputation` function. Filter
by client and `month` (first day of the report month).

| View | One row per | Report widget |
|---|---|---|
| `looker_reputation_monthly` | client per month | Overview: `total_reviews` + `period_reviews` ("Total Reviews 230 / Reviews (Oct) 4"), `overall_rating` + `period_rating` ("Overall Rating 4.92 / Rating in Oct 5"), `industry_average_rating` (4.4), and the "Review Site Rating Last 12 Months" pie: `stars_1_12m` … `stars_5_12m` and `stars_*_pct_12m` |
| `looker_reputation_sites` | review site per client per month | the per-site tiles: `review_site`, `total_reviews`, `rating` ("Todays Rating"), `period_reviews`, `period_rating` |
| `looker_reputation_reviews` | review | "Public Reviews": `review_heading` ("Google Review By Rick Crouse"), `location_name`, `location_address`, `review_date`, `rating` / `stars_label`, `review_text`, `review_url` |

Totals and site ratings are as of the end of the month. The daily run keeps
the current month up to date and re-finalizes last month during the first
five days of a month; the 12 months before Nov 2026 were backfilled from the
review history. Clients must be linked to their Local Incite location
(Reputation panel on the client's Setup tab).

## Setup — once, in Supabase

1. **SQL Editor → paste `looker_views.sql` → Run.** Safe to re-run: it never
   resets the reader password.
2. **Redeploy `generate-report`** (2.2.0) so reports start saving snapshots.
3. **Populate every client now** instead of waiting for Monday's weekly run:
   `select seop_invoke_scheduler('weekly-reports');` in the SQL Editor.
4. **Reader password** (first time only):
   `alter role looker_reader password '…';`

## Connection details (paste into both tools)

Supabase → **Connect** (top bar) → Connection String → **Transaction pooler**.

Use the transaction pooler (port **6543**), not the session pooler (5432).
Looker opens one connection per chart, and session mode holds each one for
its whole life against a pool of 15, so long report pages fail with
`(EMAXCONNSESSION) max clients reached in session mode`. Transaction mode
only holds a slot while a query runs.

| Field | Value |
|---|---|
| Connector | PostgreSQL (not MySQL) |
| Host | the pooler host, e.g. `aws-0-us-east-2.pooler.supabase.com` |
| Port | 6543 (transaction pooler) |
| Database | postgres |
| Username | `looker_reader.<project-ref>`, where the project ref is Project Settings → General → Project ID |
| Password | the looker_reader password |
| SSL | on; upload the certificate from Database → Settings → SSL Configuration (rename `.crt` → `.pem` if the picker asks for PEM) |

**Looker Studio:** Create → Data source → PostgreSQL → the above → pick a
view. **TapClicks:** Connections → PostgreSQL → the same values.

**Already set up on 5432?** Edit the data source, change the port to 6543 and
reconnect. If Looker then reports a prepared-statement error, go back to 5432
and raise Database → Settings → Connection pooling → Pool Size instead (the
project allows 60 connections and the API uses about 14, so 25–30 is safe).

Every daily audit and weekly report build lands in the views immediately.
Looker's cache refresh defaults to 12h; set data freshness to 1h if needed.

## Whitelabel notes
- Filter each partner's dashboard on `partner_group`.
- The views exclude internal fields (keys, Trello ids, intake contact details).
  `looker_report_items` section `review_flags` is internal (strategist-review
  triggers), so leave it off client-facing dashboards.

## Fallback: the CSV feed (`report-feed` Edge Function)

For TapClicks plans without a database connector (SmartConnector pulls a URL):

1. **Deployed** on the live project (`report-feed` 1.1.0, JWT verification off:
   BI pullers can't send Supabase JWTs, so the token is the gate).
2. **Set the token:** make up a long random string (32+ characters, letters
   and numbers; a password manager's generator is ideal) and paste it into
   **Team & access → API keys → Report feed token**. It takes effect within a
   minute; change it the same way to revoke every URL that used the old one.
3. Feed URLs (treat them as secrets, since the token rides in the URL):

   `https://qjmwsxwoefixuuqvkqmz.supabase.co/functions/v1/report-feed?token=TOKEN&view=reports`

   - `view=` `reports_monthly` · `report_grades_monthly` · `report_items_monthly` ·
     `ai_visibility` · `ai_visibility_items` · `reputation` · `reputation_sites` ·
     `reputation_reviews` ·
     `reports` · `report_grades` · `report_items` · `audits` ·
     `clients` · `content` · `deliverables`
   - `&format=json` for JSON instead of CSV
   - `&group=Partner Name` for a per-partner feed
   - `&days=90` (audits only) for a trailing window

In TapClicks: Connections → SmartConnectors → New → URL, one per view,
fetched daily after 13:00 UTC.
