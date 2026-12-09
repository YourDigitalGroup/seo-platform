-- Call coach notes (console V5.60.0): each person's own reminders, one per
-- intake screen ("Remember to ask about financing"). They show in the Call
-- coach every time that person reaches that screen, for every client.
create table if not exists public.coach_notes (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  screen_key text not null,
  note text not null default '',
  updated_at timestamptz not null default now(),
  primary key (user_id, screen_key)
);
alter table public.coach_notes enable row level security;
drop policy if exists "own coach notes" on public.coach_notes;
create policy "own coach notes" on public.coach_notes for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.coach_notes to authenticated;
