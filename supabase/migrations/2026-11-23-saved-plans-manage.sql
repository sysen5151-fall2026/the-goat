-- ============================================================
-- Wayly NYC — saved plan management (rename / duplicate / delete).
-- Additive and safe to re-run. Paste into the Supabase SQL editor.
--
-- Adds nyc_itineraries.updated_at so the profile can show "edited <date>"
-- and sort by most recent activity. Existing rows are backfilled with their
-- created_at, so nothing looks edited that wasn't.
--
-- No RLS policy changes: this table stays deny-all for anon/authenticated
-- (RLS on, no grants, no policies). Only the server (secret key) reads and
-- writes it, and every query in lib/nyc-account.ts filters by user_id, so
-- rename/duplicate/delete are owner-scoped in server code.
-- ============================================================

alter table public.nyc_itineraries add column if not exists updated_at timestamptz;
update public.nyc_itineraries set updated_at = created_at where updated_at is null;
alter table public.nyc_itineraries alter column updated_at set default now();
alter table public.nyc_itineraries alter column updated_at set not null;
create index if not exists nyc_itineraries_user_updated_idx on public.nyc_itineraries (user_id, updated_at desc);

-- Re-assert the deny-all access model (no-op if already in place).
alter table public.nyc_itineraries enable row level security;
revoke all on table public.nyc_itineraries from anon, authenticated;

-- Let the API see the new column right away.
notify pgrst, 'reload schema';
