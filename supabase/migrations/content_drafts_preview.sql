-- Shareable client-review links (connector 1.21+): the draft sent to the
-- client's WordPress as an unpublished draft, and when.
alter table public.content_drafts add column if not exists preview_url text;
alter table public.content_drafts add column if not exists preview_sent_at timestamptz;
