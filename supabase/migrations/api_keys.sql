-- API access for outside agents (console V5.79.0).
-- Each key belongs to its own API user (an auth user with a super_admin
-- profile). Only a SHA-256 hash of the key is stored; the key itself is shown
-- once in the console when it is created. Read and written only by the
-- agent-api Edge Function (service role): RLS is on with no policies.
create table if not exists public.api_keys (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  key_hash text not null unique,
  key_prefix text not null,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  last_used_at timestamptz,
  use_count integer not null default 0,
  revoked_at timestamptz,
  revoked_by uuid references auth.users(id) on delete set null
);
alter table public.api_keys enable row level security;
revoke all on public.api_keys from anon, authenticated;
create index if not exists api_keys_user_idx on public.api_keys(user_id);
