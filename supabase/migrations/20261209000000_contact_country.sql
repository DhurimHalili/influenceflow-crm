-- Where a brand person is based (owner, Nov 30 2026: "when I add people at a brand, I can pick their country").
-- A country name like creators.country (the app's country list, or free text). Additive, idempotent.
alter table public.brand_contacts add column if not exists country text not null default '';
alter table public.brand_contacts drop constraint if exists brand_contacts_country_len;
alter table public.brand_contacts add constraint brand_contacts_country_len check (char_length(country) <= 80);
