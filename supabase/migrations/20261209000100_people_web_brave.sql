-- People finder v2 (owner, Nov 30 2026): people found on the open web (LinkedIn profiles via Brave Search or
-- Gemini's Google Search), who holds the budget, where they're based, and email guesses checked with Hunter.
-- Additive and idempotent. brand_people stays server-written (RLS select own + restrictive, unchanged).
alter table public.brand_people drop constraint if exists brand_people_source_check;
alter table public.brand_people add constraint brand_people_source_check check (source = any (array['apollo','hunter','clay','web']));
alter table public.brand_people drop constraint if exists brand_people_unlock_via_check;
alter table public.brand_people add constraint brand_people_unlock_via_check check (unlock_via = any (array['','apollo','hunter','search','guess']));
alter table public.brand_people add column if not exists middle_name text not null default '';
alter table public.brand_people add column if not exists location text not null default '';
alter table public.brand_people add column if not exists power text not null default '';
alter table public.brand_people add column if not exists power_why text not null default '';
alter table public.brand_people add column if not exists found_via text not null default '';
alter table public.brand_people add column if not exists evidence text not null default '';
alter table public.brand_people add column if not exists guesses jsonb not null default '[]'::jsonb;
alter table public.brand_people drop constraint if exists brand_people_v2_check;
alter table public.brand_people add constraint brand_people_v2_check check (
  char_length(middle_name) <= 80 and char_length(location) <= 120 and power = any (array['','budget','decides','hands_on','routes','other'])
  and char_length(power_why) <= 160 and found_via = any (array['','apollo','hunter','clay','brave','gemini','paste']) and char_length(evidence) <= 300
  and jsonb_typeof(guesses) = 'array' and jsonb_array_length(guesses) <= 12);

-- Brave Search as a member key (free: $5 of searches every month ≈ 1,000 searches).
alter table public.member_keys drop constraint if exists member_keys_service_check;
alter table public.member_keys add constraint member_keys_service_check check (service = any (array['youtube','gemini','groq','cloudflare','openrouter','apollo','hunter','clay','brave']));
