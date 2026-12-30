# 44i SEO Platform Connector (WordPress plugin)

A tiny, **SEO-only** connector that lets the platform push changes to a client's
WordPress site automatically — without ever touching the site's appearance.

## What it can do (and only this)
- **Content** → create a blog post / page as a **draft** (human publishes in WP).
- **SEO meta** → set SEO title, meta description, canonical (writes to Yoast or
  Rank Math's own fields). Invisible on the page.
- **Schema** → inject JSON-LD into the `<head>` (multiple blocks per page,
  site-wide blocks for the front page). Invisible.
- **v1.1 — Import package (one file deploys everything)**: upload the
  `deploy-*.json` exported by the platform's **⬇ Deploy file** button under
  **Settings → SEO Platform → Import package** (or POST it to the `/package`
  REST endpoint). In one shot it applies SEO meta, JSON-LD, OG/social tags,
  robots.txt (when WP serves it), llms.txt (served at `/llms.txt`),
  301 redirects, security headers, and creates the content — **approved
  content is scheduled** (weekly publish dates set by the platform),
  unapproved content lands as drafts. It finishes with an apply report:
  applied / skipped-with-reason / manual follow-ups (GBP posts, server-level
  rules). Re-importing the same file updates rather than duplicates
  (external-id + hash idempotency).

- **v1.2 — AI auto-fix**: with an Anthropic API key saved, fills **missing**
  SEO titles, meta descriptions, and image alt text. Never overwrites.
- **v1.3 — Site-wide schema engine**: correct JSON-LD on **every** page,
  built from real data only — `WebSite` (+SearchAction), `LocalBusiness`
  (NAP, hours, service area, GBP/social sameAs — from the deploy package's
  approved business facts), `WebPage`, `BreadcrumbList`, and `BlogPosting`
  with a real author `Person` (E-E-A-T). Types the platform already imported
  for a page — or that Yoast/Rank Math print — are skipped, never duplicated.
  Plus `geo.placename`/`geo.region` meta on every page.
- **v1.3 — Media-library alt text**: the AI auto-fix now also fills missing
  `_wp_attachment_image_alt` on library images (20 per run, filename fallback
  when the AI is unavailable), covering theme/builder-placed images.
- **v1.3 — Import guardrails**: body `<h1>` in imported content is demoted to
  `<h2>` (the theme's title is the page's one H1 — two H1s fail the audit),
  and `Content-Security-Policy` is never auto-applied (a wrong CSP breaks
  rendering and tanks PageSpeed) — it lands in the manual follow-up list.
- **v1.3 — Outbound HTTP unblock**: defines `WP_HTTP_BLOCK_EXTERNAL = false`
  (when wp-config.php hasn't already set it) so the AI auto-fix can reach
  `api.anthropic.com` on 44i-hosted sites that block outbound HTTP by default.

- **v1.4 — Second-pass auto-fix (the "make it all automatic" release)**:
  - Default **security headers** (HSTS on SSL, X-Content-Type-Options,
    X-Frame-Options, Referrer-Policy) always sent; package values override.
    CSP still never auto-applies.
  - AI rewrites **weak** titles/metas (outside the audit's 20–65 / 70–165
    ranges), not just missing ones. In-range values are never touched.
  - **Internal links**: the first plain-text mention of an imported page's
    focus keyword on another published page gets linked to it (never inside
    existing links, headings, buttons, or shortcodes; 10 per run; idempotent).
  - **FAQPage schema** auto-built from a page's own question-formatted
    headings (≥2 questions with real answers) — no invented Q&A, ever.
  - **llms.txt fallback** auto-generated from business facts + published
    pages when no package file exists.
  - **Privacy Policy page** created from WordPress's core template when the
    site has none (review text; link it in the footer).
  - **AggregateRating** rendered only when the package delivers real rating
    data (`business.rating_value`/`rating_count`) — never fabricated.

- **v1.11 — AI-answer readiness (AEO)**:
  - **Visible FAQ that mirrors its schema**: an FAQ shipped in the deploy
    package as FAQPage JSON-LD is also printed on the page (a plain
    "Frequently Asked Questions" section after the content, H3 question +
    answer, word-for-word from the schema) for any question the page doesn't
    already show. AI engines skip FAQ markup visitors can't read.
  - **Auto-FAQ reads the rendered page**: Elementor pages (content lives
    outside post_content) now get FAQPage too, from question headings,
    `<details>/<summary>` blocks and Elementor accordion/toggle widgets.
    Answers are copied whole (never truncated), so schema = page text.
  - **HowTo schema** for "How to …" posts and pages, one `HowToStep` per
    item of the page's numbered list.
- **v1.12 — No key copying + go-live notices**:
  - **Connector key comes from the deploy file**: the console puts the
    client's connector API key in every Deploy file (minting one if the
    client has none) and the plugin adopts it on import — only when the
    file's `site` is this site. Nobody pastes keys into Platform Access any
    more (the paste box stays for plugins older than 1.12).
  - **Scheduled post goes live → Trello**: when WordPress publishes a
    scheduled piece the platform sent, the plugin pings the `wp-events`
    function (non-blocking). The platform marks the deliverable delivered
    with the live URL and comments on the client's Trello card tagging the
    client's social media strategist (Team & access → Social media
    strategists: per client, else per partner group; falls back to the
    group's account manager).

- **v1.13 — Site experience + richer data** (each switchable under
  Settings → SEO Platform → Site features, or from the deploy file's
  `features` block; all on by default):
  - **Faster pages**: chat widgets and reCAPTCHA load on the visitor's first
    interaction; new uploads get WebP
    sub-sizes, served through WordPress' responsive srcset.
  - **Branded share images**: a 1200×630 card (page title, business name,
    city) for every page without an image — wired into Yoast, Rank Math, or
    printed directly; `[IMAGE_URL]` placeholders in imported OG tags are
    replaced with it. Font: DejaVu Sans Bold (license in `assets/`).
  - **Footer NAP**: business name, address and click-to-call phone, only
    when the page doesn't already show the street address.
  - **E-E-A-T box** under platform-written posts, from the approved intake
    (owner, years in business, credentials, license, associations).
  - **llms-full.txt**: the whole site as Markdown at `/llms-full.txt` (the
    package's copy, else built from published pages; 12-hour cache).
  - **Per-piece schema**: each imported piece's own JSON-LD (Article /
    BlogPosting, Service, HowTo, FAQPage) is printed in its `<head>`.

- **v1.14 — Photos in the copy**: photos a strategist uploads in the
  platform's content editor arrive as `<img>` tags hosted on the platform.
  On import they are copied into this site's media library (once per photo;
  re-imports reuse the same attachment, alt text included) and the copy is
  pointed at the local file, so live pages never hotlink the platform.

- **v1.15 — Search Console verification**: the platform can set up a client's
  Search Console property itself. It asks Google for a verification token and
  sends it to `POST /verification` (or in the deploy file's
  `site_verification.google`); the plugin prints
  `<meta name="google-site-verification">` on the home page, and Google
  verifies the property. New posts going live also resubmit the sitemaps.
- **v1.15.1**: content sent with `status: "publish"` (targeted landing pages
  publish as soon as the deploy file is imported) also sends the "went live"
  ping, so the Trello note and the sitemap resubmission happen for them too.
- **v1.16 — Honest dates**: re-importing a deploy file no longer touches posts
  whose copy, status and schedule haven't changed, so WordPress' "last
  modified" date only moves when the content really changes (Google's
  guidance). Article / BlogPosting schema takes its `datePublished` /
  `dateModified` from WordPress, never from the export, and each import's
  per-piece schema replaces the previous one instead of piling up.

## What it cannot do (by design)
- No theme, template, CSS, layout, menu, widget, or settings changes.
- Unapproved content is never published — it arrives as drafts; only content
  explicitly approved in the platform gets a publish schedule.
- Visible/technical fixes (H1, page copy, internal links) are **not**
  auto-deployed — the platform refuses them and they stay manual. (Missing
  image alts are the exception: the AI auto-fix fills those, invisibly.)
- Google Business Profile posts stay manual (listed in the import report).

The same deploy-package file format is consumed by the Fourge CMS importer —
see `docs/FOURGE_IMPORTER_PROMPT.md` for the spec.

## Install (once per client site)
1. Zip the `seo-platform-connector/` folder and upload it under
   **Plugins → Add New → Upload Plugin**, then **Activate**.
2. Go to **Settings → SEO Platform**. Copy the **REST base URL** and **API key**.
3. In the platform, on that client, save the API key (stored server-side in
   `clients.wp_api_key`). The site URL is the client's existing URL.
4. The platform's `publish-wp` function calls this connector over HTTPS with the
   key as a Bearer token.

## Security
- Per-site random API key; every request is checked with a constant-time compare.
- Use HTTPS so the key isn't exposed in transit.
- Regenerate the key anytime from the settings screen.

## v1.24.1

- **Sites that aren't SEO clients are left alone.** The weekly auto-fix used to
  run on every site the connector was installed on, an hour after install. On
  sites no client uses, the platform refused the AI calls, but the run still
  named up to 20 library images after their files and published a Privacy
  Policy page when it found none. It now runs only once the site is engaged.
- On a site the platform says no client uses, and that never belonged to one,
  the connector clears the alt text that run added: only alt text that still
  equals the file name, newest first, no more than the run reported. Pages it
  created are not touched.
- Such a site asks the platform once a day whether it has become a client,
  instead of every minute it has visitors. Opening WP Admin asks again after
  ten minutes; so does any other failed registration.
- When testing dormant behavior, run the scheduled jobs too
  (`wp cron event run seop_ai_autofix_event`), not only page views.

## v1.24.0

- **The connector no longer compresses pages.** Since 1.13 it gzipped HTML
  when PHP wasn't doing so. On a host that caches pages (WP Engine behind
  Cloudflare), the compressed bytes were cached without their
  Content-Encoding label, so visitors saw garbage on most pages. Compression
  is the web server's job. The feature is gone from the connector, its
  settings and the deploy package; an old saved or incoming `gzip` switch is
  ignored.
- Before a release, test on a real WordPress install (request pages with
  `Accept-Encoding: gzip` and check the first bytes), not only against stubs.

## v1.23.4

- Template pages: on client preview links animated sections always show (Otter
  can queue its animation script there without printing it), and elsewhere
  the fallback applies whenever the script isn't queued.

## v1.23.3

- Template pages: when Otter's animation script doesn't load (client previews
  of drafts, where Otter treats the page as unpublished), animated sections
  show without the animation instead of staying hidden. Published pages are
  unchanged: Otter loads its scripts there as usual.

## v1.23.2

- A connector update that changes how template pages are built re-applies on
  the next send (the "unchanged copy" check counts the connector version for
  template pages), and the template link is always kept.
- The update manifest is cached 2 hours instead of 6.

## v1.23.1 — template pages fixes

- Template pages save unfiltered (the site's own markup), so embedded `data:`
  icons in forms survive; the new words are escaped.
- The block plugin prints its styles only for the page it saved them for: a
  page built on a template now prints the template's current block styles
  (layout, spacing, background photos) in the footer.
- Copied page settings are stored exactly as the template has them.

## v1.23 — pages built on the client's own pages

- **Template pages.** `/template` (POST `{url}`) lists a published page's
  visible text as numbered pieces in page order (text between tags, plus image
  alt text), with the element and block each sits in. `/content` and the
  package import take `template: {url, segments}`: the new page is a copy of
  that page's blocks with only the words swapped, piece for piece, and its
  page settings (layout, hidden theme title, block styles) copied too. Text the
  blocks also keep in their settings is swapped along with it, so the block
  editor doesn't flag the copy. A template page keeps the template's own photos
  and featured image. A piece count that doesn't match the template is refused
  (409) rather than guessed.
- "Check again" under Dashboard → Updates reads the newest release at once.

## v1.22 — photos on pages, and the connector updates itself

- **Pages show their photo.** Most themes never print a page's featured
  image, so the photo the platform picked was invisible on landing and
  service pages. The connector now also places it in the page copy after the
  first paragraph, served from the site's own media library. It's skipped when
  the copy already has an image or the live copy was kept. Filter
  `seop_page_lead_image` (return false) turns it off.
- **Updates itself, with or without Fortified 44i.** The connector reads
  `connector-latest.json` through WordPress's own plugin updates: it shows
  under Dashboard → Updates, automatic updates are on for it, and the zip's
  SHA-256 is checked before WordPress installs it. Respects
  DISALLOW_FILE_MODS. Filter `seop_self_update` (return false) turns it off.
  Sites we don't host only need one manual upload of 1.22.0; after that they
  stay current.

## v1.19 — reschedule from the campaign calendar

New authenticated route `POST /wp-json/seo-platform/v1/reschedule` with
`{external_id, schedule}`. It changes only the publish date of a piece the
platform already scheduled (a WordPress "future" post found by its external
id); the copy is never touched. A live post answers `live` and is left alone, a
draft answers `not_scheduled`, and an unknown id answers `not_on_site`. The
console's drag-and-drop calendar calls it through `publish-wp` (reschedule
mode) whenever a scheduled piece is moved. Sites on older connectors are
updated by re-sending the client's posts, which also moves the dates.

## v1.18 — dormant on non-client sites, installed fleet-wide

- **Installed on every WordPress site we host** by the Fortified 44i plugin
  (2.5.0+, published through SiteVitals). Fortified reads
  `wp-plugin/connector-latest.json` daily and installs, updates and activates
  the connector (SHA-256 checked; respects DISALLOW_FILE_MODS). Status per site:
  option `seop_boot_status`.
- **Dormant until the site is an SEO client.** On a site that isn't linked to
  a client the connector changes nothing visitors see or receive (no schema,
  headers, footer link, about-page sentence, llms.txt, script delay, gzip, WebP
  or share images). It only registers itself, keeps itself current and prints
  Google's verification tag when the platform sets one. It switches on for good
  the first time the platform proves the site is a client: a successful
  registration, an authenticated platform call, or a deploy-file import.
  Settings → SEO Platform shows Status: active / dormant.

## v1.17.1 — import fix

- **Import & apply no longer crashes.** Since 1.15.1, a deploy file holding a
  piece set to publish right away (an approved landing page that wasn't live
  yet) stopped the import with WordPress's "There has been a critical error on
  this website". The "went live" ping overwrote the imported item with the post
  object, and the next field read failed. Items before the crash were applied;
  everything after it was not. Update the plugin, then re-import the same file.
  The piece that already went live is updated in place, not duplicated.

## v1.17 — self-registration and fleet rollout

- **The site connects itself.** About a minute after activation (and daily until
  it succeeds), the connector posts `{event:"register", site}` to the platform's
  `wp-events` function with its own API key. The platform matches the site's
  domain to a client, calls the site's `/status` endpoint with that key to prove
  it belongs there, saves it (`wp_api_key`, `wp_connected`) and runs the Search
  Console setup: property, verification tag (pushed back through
  `/verification`) and sitemaps. Nothing to copy. Status shows under
  Settings → SEO Platform → Platform registration.
- **Rollout through an existing agency plugin.** `bootstrap/seop-connector-bootstrap.php`
  is a drop-in for any plugin that is already on every site. It reads
  `connector-latest.json` (version, zip URL, SHA-256) daily, installs or updates
  the connector when needed (checking the SHA-256) and activates it.
  Releasing a new connector: run `./build-zip.sh`, copy the zip to
  `dist/seo-platform-connector-<version>.zip` (the working zip is gitignored;
  the dist copy is what sites download), point `connector-latest.json` at it
  with the new version and `sha256sum` of that file, then merge to main.
