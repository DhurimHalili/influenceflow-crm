-- Inbound v2 (owner, Dec 1 2026): people not in the CRM who want to work with the agency. Rules + an AI second
-- opinion; "unsure" when only one of them thinks so (you confirm or reject). Additive, idempotent.
alter table public.inbound_leads add column if not exists summary text not null default '';
alter table public.inbound_leads add column if not exists ai_verdict text not null default '';
alter table public.inbound_leads add column if not exists ai_why text not null default '';
alter table public.inbound_leads add column if not exists confidence real not null default 0;
alter table public.inbound_leads add column if not exists found_by text not null default '';
alter table public.inbound_leads drop constraint if exists inbound_leads_status_check;
alter table public.inbound_leads add constraint inbound_leads_status_check check (status = any (array['new', 'unsure', 'added', 'dismissed']));
alter table public.inbound_leads drop constraint if exists inbound_leads_ai_verdict_check;
alter table public.inbound_leads add constraint inbound_leads_ai_verdict_check check (ai_verdict = any (array['', 'yes', 'no', 'unsure']));
create index if not exists inbound_leads_gmail on public.inbound_leads (user_id, gmail_id);
-- When this mailbox was last scanned for inbound (only newer mail is read next time).
alter table public.gmail_tokens add column if not exists inbound_at timestamptz;
