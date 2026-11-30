-- Brand outreach, person by person (Nov 2026).
--  • brands.contact_email_label — what the brand's shared address is ("General email", "Partnerships", "Press"):
--    your words, shown on the profile and the people board.
--  • followups.contact_id — which person at the brand a touch you logged by hand was with (a LinkedIn message,
--    a call), so it moves only that person's follow-up clock. Null = the brand's general inbox / not said.
--    No foreign key on purpose: deleting a person must never make a later save of an older touch fail
--    (the app treats an unknown id as "not said"); the row stays the owner's own under the existing RLS.
-- Additive and idempotent. workspace_stamps hashes whole rows, so both columns are part of the fingerprints.

alter table public.brands add column if not exists contact_email_label text not null default '';
alter table public.brands drop constraint if exists brands_contact_email_label_len;
alter table public.brands add constraint brands_contact_email_label_len check (char_length(contact_email_label) <= 40);

alter table public.followups add column if not exists contact_id uuid;
