-- The Bench (owner, Dec 7 2026): influencers below your criteria for now, hidden from the pipeline and never
-- chased, still synced, refreshed and counted. A flag beside the status, never a status (web/src/lib/bench.ts).
--   benched_at  when this stay began (null = in your pipeline)
--   bench       { at, status, seen, level, views, how, bounce, past: [{ from, to }] }
-- Additive and idempotent. The creators table's RLS (own rows + RESTRICTIVE approved_members_only) covers both.

alter table public.creators add column if not exists benched_at timestamptz;
alter table public.creators add column if not exists bench jsonb;

comment on column public.creators.benched_at is 'On the Bench since (null = in the pipeline). Follow-ups and Autopilot skip benched creators; replies still show.';
comment on column public.creators.bench is 'Bench stay: status/criteria when benched, last status seen, earlier stays (web/src/lib/bench.ts).';
