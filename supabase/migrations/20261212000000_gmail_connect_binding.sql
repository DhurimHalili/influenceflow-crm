-- Gmail connect is bound to the browser that started it (Dec 2026). Additive and idempotent.
-- gmail-oauth-start stores the SHA-256 of a secret the app keeps on that device (`browser_hash`); the
-- callback parks Google's sealed answer in a "gmail-confirm" row (`consent`) instead of saving the mailbox;
-- the same browser, signed in as the same member, confirms with the secret. Rows live 15 minutes, once.
-- The table stays server-only: RLS on, no permissive policy (only the restrictive approved_members_only).
alter table public.oauth_states add column if not exists browser_hash text;
alter table public.oauth_states add column if not exists consent jsonb;
