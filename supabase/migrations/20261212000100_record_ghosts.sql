-- Your numbers never shrink because you tidied up (owner, Dec 2026). When an influencer or brand is deleted for
-- good, the app first saves a small "ghost" here (web/src/lib/ghosts.ts): the dates and stages the reports count,
-- their activity, hand-logged touches and agreed deals — no notes, drafts, email addresses, files or team. Only
-- history numbers read it (emails sent, replies, reply rate, funnel, roster joins, money); it's never shown as a
-- record, chased, matched or emailed. Additive and idempotent.
create table if not exists public.record_ghosts (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('creator', 'brand')),
  deleted_at timestamptz not null default now(),
  record jsonb not null default '{}'::jsonb,
  activities jsonb not null default '[]'::jsonb,
  followups jsonb not null default '[]'::jsonb,
  campaigns jsonb not null default '[]'::jsonb
);
create index if not exists record_ghosts_user_idx on public.record_ghosts (user_id);

alter table public.record_ghosts enable row level security;
drop policy if exists record_ghosts_select_own on public.record_ghosts;
create policy record_ghosts_select_own on public.record_ghosts for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists record_ghosts_insert_own on public.record_ghosts;
create policy record_ghosts_insert_own on public.record_ghosts for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists record_ghosts_delete_own on public.record_ghosts;
create policy record_ghosts_delete_own on public.record_ghosts for delete to authenticated using ((select auth.uid()) = user_id);
drop policy if exists approved_members_only on public.record_ghosts;
create policy approved_members_only on public.record_ghosts as restrictive for all to authenticated using ((select public.is_approved())) with check ((select public.is_approved()));
-- Insert-only from the app: a ghost is never edited.
revoke update on public.record_ghosts from anon, authenticated;
revoke all on public.record_ghosts from anon;
