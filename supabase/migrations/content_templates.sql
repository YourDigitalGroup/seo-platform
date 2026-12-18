-- Pages built on one of the client's own pages (targeted landing pages).
-- content_topics.template_url: the site page this piece copies the design of
-- (a path such as /ac-repair-in-walnut-ridge-ar/). content_drafts.template_url:
-- set when the draft was written from that template; its body then holds one
-- paragraph per text piece of the template, in page order.
alter table public.content_topics add column if not exists template_url text;
alter table public.content_drafts add column if not exists template_url text;
