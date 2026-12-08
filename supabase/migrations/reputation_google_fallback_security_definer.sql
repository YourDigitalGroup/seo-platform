-- looker_localincite_reputation calls seop_reputation_google_fallback(). Functions
-- called from a view run with the caller's rights, and looker_reader has no grant
-- on reputation_snapshots, so Looker failed with "permission denied for table
-- reputation_snapshots". Run the function as its owner and limit who may call it.
-- Must run after reputation_google_fallback.sql (re-running that file resets it).
alter function public.seop_reputation_google_fallback(uuid, date, integer) security definer;
revoke execute on function public.seop_reputation_google_fallback(uuid, date, integer) from public, anon, authenticated;
grant execute on function public.seop_reputation_google_fallback(uuid, date, integer) to looker_reader, service_role;
