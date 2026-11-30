-- Brand stages (owner's rule, Nov 30 2026: "for brands there is no roster"). A brand's road is
-- New → Contacted (No reply) → Replied → Interested → Creators sent → Negotiating → Deal signed,
-- Denied = not interested / lost. Two new values, for brands and brand people only:
--   interested = they want to hear more;  pitched = you sent them creators.
-- Any brand still at 'roster' (an old won value) becomes 'signed'. Additive and idempotent.

alter table public.brands drop constraint if exists brands_pipeline_status_check;
alter table public.brands add constraint brands_pipeline_status_check
  check (pipeline_status = any (array['new','inbound','contacted','reach_back','replied','interested','pitched','negotiating','roster','signed','denied','no_reply']));

alter table public.brand_contacts drop constraint if exists brand_contacts_pipeline_status_check;
alter table public.brand_contacts add constraint brand_contacts_pipeline_status_check
  check (pipeline_status = any (array['new','inbound','contacted','reach_back','replied','interested','pitched','negotiating','roster','signed','denied','no_reply']));

update public.brands set pipeline_status = 'signed' where pipeline_status = 'roster';
update public.brand_contacts set pipeline_status = 'signed' where pipeline_status = 'roster';
