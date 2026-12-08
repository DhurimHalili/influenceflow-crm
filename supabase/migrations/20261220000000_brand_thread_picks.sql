-- Brand threads per person (owner, Dec 8 2026 — "make sure the new thread system is perfect for brands and
-- influencers"). Every person at a brand has their own email threads, but the brand had ONE primary_thread,
-- which the follow-up lanes ignored: "Got it" / "Use another thread" on a brand did nothing.
--   thread_picks  { "<gmail thread id>": "<when you chose it>" } — a person follows the thread of theirs you
--                 picked last (web/src/lib/followupEngine.ts lanePick / pickThread, at most 40 kept).
-- Additive and idempotent. The brands table's RLS (own rows + RESTRICTIVE approved_members_only) covers it.

alter table public.brands add column if not exists thread_picks jsonb not null default '{}'::jsonb;

alter table public.brands drop constraint if exists brands_thread_picks_shape;
alter table public.brands add constraint brands_thread_picks_shape
  check (jsonb_typeof(thread_picks) = 'object' and pg_column_size(thread_picks) <= 8192);

-- A choice made before this column existed was saved but never used: carry it over once.
update public.brands
set thread_picks = jsonb_build_object(primary_thread, to_jsonb(coalesce(primary_thread_at, now())))
where coalesce(primary_thread, '') <> ''
  and primary_thread ~ '^[0-9a-fA-F]{6,32}$'
  and thread_picks = '{}'::jsonb;

comment on column public.brands.thread_picks is 'Per-person thread choice at a brand: Gmail thread id -> when chosen (web/src/lib/followupEngine.ts lanePick).';
