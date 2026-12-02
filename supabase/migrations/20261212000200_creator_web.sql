-- "Look deeper" (owner, Dec 2026): a creator's older videos + brand deals on the open web. One row per creator,
-- written by brand-match (service role) — what was checked and when, and the web's "Likely" deals (2+ different
-- sites agreeing, each source kept: site, link, page title, the exact sentence). Deals proven by their own videos
-- are NOT here: those videos are read like every other and land in creator_brands with their proof.
-- Members read their own rows only. Additive and idempotent.
create table if not exists public.creator_web (
  creator_id uuid primary key references public.creators (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  checked_at timestamptz not null default now(),
  deep jsonb not null default '{}'::jsonb,
  searches integer not null default 0,
  web text not null default '',
  read integer not null default 0,
  found integer not null default 0,
  deals integer not null default 0,
  likely jsonb not null default '[]'::jsonb,
  single integer not null default 0,
  sites jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);
create index if not exists creator_web_user_idx on public.creator_web (user_id, checked_at);

alter table public.creator_web enable row level security;
drop policy if exists creator_web_select_own on public.creator_web;
create policy creator_web_select_own on public.creator_web for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists approved_members_only on public.creator_web;
create policy approved_members_only on public.creator_web as restrictive for all to authenticated using ((select public.is_approved())) with check ((select public.is_approved()));
-- Only the server writes it.
revoke insert, update, delete on public.creator_web from anon, authenticated;
revoke all on public.creator_web from anon;
