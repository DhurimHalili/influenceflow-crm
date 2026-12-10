-- A member's Anthropic (Claude) key (owner, Dec 10 2026: "Haiku number 1, Gemini second"). Sealed like every member
-- key; the owner's saved key (or the ANTHROPIC_API_KEY secret) is shared with members who have none, while the
-- owner leaves `preferences.ai_claude.share` on. Spend is kept in ai_budget (`cl-<task>`, `clsum`, `clteam-<id>`).
alter table public.member_keys drop constraint if exists member_keys_service_check;
alter table public.member_keys add constraint member_keys_service_check check (service = any (array['youtube','gemini','gemini_paid','groq','cloudflare','openrouter','anthropic','apollo','hunter','clay','brave']));
