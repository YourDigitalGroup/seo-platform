-- V5.110.0: a client can be moved to another partner group from the Edit
-- campaign form. Each move is logged here (who, when, from, to).
create table if not exists public.client_group_moves (
  id bigserial primary key,
  client_id uuid not null references public.clients(id) on delete cascade,
  from_group_id uuid, to_group_id uuid,
  from_name text, to_name text,
  moved_by uuid, moved_by_name text,
  moved_at timestamptz not null default now()
);
create index if not exists client_group_moves_client on public.client_group_moves(client_id, moved_at desc);
alter table public.client_group_moves enable row level security;
drop policy if exists "staff read group moves" on public.client_group_moves;
create policy "staff read group moves" on public.client_group_moves for select using (is_staff());
drop policy if exists "staff log group moves" on public.client_group_moves;
create policy "staff log group moves" on public.client_group_moves for insert with check (is_staff());
