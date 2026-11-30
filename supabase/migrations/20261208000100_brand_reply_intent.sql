-- Brand replies read person by person (owner, Nov 30 2026):
--  * "Creators sent" is gone from the brand road (the first email already names the creators) — brands
--    there move back to Interested. The value stays allowed so an old open tab can still save.
--  * email_events.intent: what a brand's reply means, read by gmail-sync (`readBrandReply`):
--      interested  they want more            redirect  "talk to Jane" / forwarded / not the right person
--      away        out of office (+ until)   no_brand  the brand said no (company-wide / general inbox)
--      no_person   one person said no — the rest of the brand is still open
--    intent_to = the address they pointed you to (redirect / away), intent_until = back on (away).
-- Additive and idempotent. RLS on email_events is unchanged (select own + restrictive).

update public.brands set pipeline_status = 'interested' where pipeline_status = 'pitched';
update public.brand_contacts set pipeline_status = 'interested' where pipeline_status = 'pitched';

alter table public.email_events add column if not exists intent text not null default '';
alter table public.email_events add column if not exists intent_to text not null default '';
alter table public.email_events add column if not exists intent_until date;
alter table public.email_events drop constraint if exists email_events_intent_check;
alter table public.email_events add constraint email_events_intent_check
  check (intent in ('', 'interested', 'redirect', 'away', 'no_brand', 'no_person') and char_length(intent_to) <= 320);

-- The app re-pulls mail when its fingerprint changes: the reading is part of it.
create or replace function public.workspace_stamps()
 returns jsonb
 language sql
 stable
 set search_path to 'public'
as $function$
  select jsonb_build_object(
    'profile',   (select coalesce(md5(string_agg(p::text, '')), '') from profiles p where p.id = auth.uid()),
    'creators',  (select count(*) || '.' || coalesce(sum(hashtext(c::text)::bigint), 0) from creators c where c.user_id = auth.uid()),
    'brands',    (select count(*) || '.' || coalesce(sum(hashtext(b::text)::bigint), 0) from brands b where b.user_id = auth.uid()),
    'contacts',  (select count(*) || '.' || coalesce(sum(hashtext(x::text)::bigint), 0) from brand_contacts x where x.user_id = auth.uid()),
    'campaigns', (select count(*) || '.' || coalesce(sum(hashtext(x::text)::bigint), 0) from campaigns x where x.user_id = auth.uid()),
    'joins',     (select count(*) || '.' || coalesce(sum(hashtext(x::text)::bigint), 0) from campaign_creators x where x.user_id = auth.uid()),
    'meetings',  (select count(*) || '.' || coalesce(sum(hashtext(x::text)::bigint), 0) from meetings x where x.user_id = auth.uid()),
    'activities',(select count(*) || '.' || coalesce(sum(hashtext(x::text)::bigint), 0) from activities x where x.user_id = auth.uid()),
    'followups', (select count(*) || '.' || coalesce(sum(hashtext(x::text)::bigint), 0) from followups x where x.user_id = auth.uid()),
    'events',    (select count(*) || '.' || coalesce(sum(hashtext(concat_ws('|', e.id, e.gmail_id, e.thread_id, e.direction, e.entity_type, e.entity_id,
                    e.counterpart, e.subject, e.snippet, e.at, e.mailbox, e.message_key, e.scheduled, e.reply_kind, e.in_reply_to, e.gone, e.gone_at, e.bounced_at,
                    e.intent, e.intent_to, e.intent_until))::bigint), 0)
                  from email_events e where e.user_id = auth.uid())
  );
$function$;
