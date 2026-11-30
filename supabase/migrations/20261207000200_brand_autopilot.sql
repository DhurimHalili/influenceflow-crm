-- Autopilot for brands (owner's request, Nov 30 2026): the CRM may send a brand PERSON's 1st–4th follow-up,
-- only when you switched it on (preferences.autopilot.brands) and with your brand templates
-- (preferences.brand_followup_templates). A queued row is now either an influencer's (creator_id) or one person
-- at a brand (brand_id + lane_key = the person's lane, to_email = their address, kept only to check against).
-- Writes stay server-only (the function); the existing RLS select-own + restrictive policies cover the new columns.
-- Additive and idempotent.

alter table public.autosend_queue alter column creator_id drop not null;
alter table public.autosend_queue add column if not exists brand_id uuid references public.brands (id) on delete cascade;
alter table public.autosend_queue add column if not exists lane_key text not null default '';
alter table public.autosend_queue add column if not exists to_email text not null default '';

alter table public.autosend_queue drop constraint if exists autosend_queue_one_target;
alter table public.autosend_queue add constraint autosend_queue_one_target
  check ((creator_id is not null and brand_id is null and lane_key = '') or (creator_id is null and brand_id is not null and lane_key <> '' and to_email <> ''));
alter table public.autosend_queue drop constraint if exists autosend_queue_lane_len;
alter table public.autosend_queue add constraint autosend_queue_lane_len check (char_length(lane_key) <= 300 and char_length(to_email) <= 320);

-- One waiting follow-up per brand person (influencers keep autosend_one_waiting).
create unique index if not exists autosend_one_waiting_lane on public.autosend_queue (brand_id, lane_key) where status in ('pending', 'sending') and brand_id is not null;
create index if not exists autosend_brand on public.autosend_queue (brand_id) where brand_id is not null;
