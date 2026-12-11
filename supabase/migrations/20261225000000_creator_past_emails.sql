-- An influencer's earlier email addresses (owner, Dec 11 2026 — an influencer asked to be written to at a new business
-- address). Changing the main email keeps the old one here: still theirs (Gmail matches mail from it to them, the
-- inbound scan skips it, duplicates are found by it), never written to. [{email, until, why?}], at most 10
-- (web/src/lib/creatorEmails.ts). Mail is filed by record, so no history moves. Existing RLS on creators covers it.
-- Additive and idempotent.
alter table public.creators add column if not exists past_emails jsonb not null default '[]'::jsonb;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'creators_past_emails_list') then
    alter table public.creators add constraint creators_past_emails_list
      check (jsonb_typeof(past_emails) = 'array' and jsonb_array_length(past_emails) <= 10);
  end if;
end $$;
