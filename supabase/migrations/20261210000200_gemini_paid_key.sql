-- A member's pay-as-you-go Gemini key (owner, Dec 1 2026): a key from a Google project WITH billing, used only when
-- the free key(s) can't answer and only inside the monthly cap (Settings → AI spending). Sealed like every member key.
alter table public.member_keys drop constraint if exists member_keys_service_check;
alter table public.member_keys add constraint member_keys_service_check check (service = any (array['youtube','gemini','gemini_paid','groq','cloudflare','openrouter','apollo','hunter','clay','brave']));
