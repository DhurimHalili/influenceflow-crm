-- Answer scores, templates only and cold only (owner, Dec 5 2026 — "it should get the replies of the follow-ups that are
-- in the templates … if I add a new template the CRM also looks if I ever sent that template before … even if I
-- followed up myself … it doesn't count for influencers that already replied to me … for non replies, influencers or
-- brands, it gets every single one perfectly"). Replaces 20261217000000's outreach_scores():
--   Cold      = the person never answered you before that email (in any thread; an out-of-office isn't an answer),
--               in a thread you started. Follow-ups and first emails to someone who already wrote back are left out.
--   Template  = the follow-up Autopilot sent with that template (autosend_queue.template_id, while the template still
--               exists), or else a follow-up whose words are that template's words: tokens ({first_name}, {company}…)
--               stand for whatever was filled in; case, punctuation, spacing and an opening "Hi Sam," don't matter.
--               The WHOLE template must be there, followed by Gmail's quote line or the end of the snippet — an email
--               that starts with a template's words and goes on is not that template. Gmail keeps ~200 characters
--               (snippet): a template longer than that can't be recognised in mail you sent by hand (Autopilot's
--               sends still count by id); it is missed, never miscounted.
--               Two templates that both fit: the one with more of its own words; tied (same words) = neither. A
--               follow-up that is no template's words isn't counted anywhere ("written yourself" is gone). A template
--               sent before it was added counts too: it is matched on the words, every time.
--   Removed   = Autopilot sends of a template you have since deleted (and whose words no template has), by its id.
--   Which templates: the ones the app has saved, passed in (`templates` = {creator: {"1": [{id, name, text}], …},
--               brand: …}), so a template is scored on your past mail the moment you save it; without them, the ones
--               stored in your profile. Only strings are read, at most 40 per follow-up and 2,000 characters each; the
--               words are reduced to letters, digits, ' and spaces before they become a pattern (nothing else reaches
--               the regex); a pattern with fewer than 8 letters, more than 6 {tokens} or more than 150 characters of
--               words (too long to be sure it fits in a snippet; Settings says so on that card) is never used.
-- Everything else as before: sent = left your mailbox (not bounced, not still scheduled; trashed counts); an answer is
-- credited to the follow-up it came after; "no" = every answer was a no. SECURITY INVOKER: own rows only (RLS).
drop function if exists public.outreach_scores();
create or replace function public.outreach_scores(templates jsonb default null)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with me as (
    select case when jsonb_typeof(templates) = 'object' then templates
                else jsonb_build_object('creator', p.preferences->'followup_templates', 'brand', p.preferences->'brand_followup_templates') end as book
    from profiles p where p.id = (select auth.uid())
  ),
  -- Words only: curly quotes straightened, lower case, everything but letters, digits, ' and {tokens} turned to spaces.
  tpl as (
    select x.kind, x.round, x.id, x.name, btrim(regexp_replace(x.nt, '\s+', ' ', 'g')) as n2
    from (
      select k.kind, r.key::int as round,
             case when jsonb_typeof(t.v->'id') = 'string' then left(t.v->>'id', 40) else '' end as id,
             case when jsonb_typeof(t.v->'name') = 'string' then left(t.v->>'name', 80) else '' end as name,
             regexp_replace(lower(translate(case when jsonb_typeof(t.v->'text') = 'string' then left(t.v->>'text', 2000) else '' end, '‘’“”', '''''""')),
                            '[^[:alnum:]{}_'' ]+', ' ', 'g') as nt
      from me
      cross join lateral (values ('creator', me.book->'creator'), ('brand', me.book->'brand')) k(kind, v)
      cross join lateral jsonb_each(case when jsonb_typeof(k.v) = 'object' then k.v else '{}'::jsonb end) r
      cross join lateral jsonb_array_elements(case when jsonb_typeof(r.value) = 'array' then r.value else '[]'::jsonb end) with ordinality t(v, i)
      where r.key in ('1', '2', '3', '4') and t.i <= 40
    ) x
    where x.id <> ''
  ),
  -- A template's whole words, then what must come right after them in Gmail's snippet: Gmail's quote line ("On Fri,
  -- 13 Nov 2026 … wrote") or the end of a snippet that wasn't cut short. So an email that starts with a template's words
  -- and goes on with others is never that template; one too long for the snippet (~200 characters) is simply not found.
  pat as (
    select t.kind, t.round, t.id,
           length(regexp_replace(t.n2, '\{[a-z_]+\}|\s', '', 'g')) as lit,
           '^(?:(?:hi|hey|hello|dear)(?: [^ ]+){0,3} )?' ||
             regexp_replace(btrim(regexp_replace(regexp_replace(regexp_replace(t.n2, '\{(first_name|name|my_name|agency|company)\}', '§', 'g'),
                            '[{}_]', ' ', 'g'), '\s+', ' ', 'g')), ' ?§ ?', ' ?.{0,80}? ?', 'g') as body
    from tpl t
    where length(regexp_replace(t.n2, '\{[a-z_]+\}|\s', '', 'g')) >= 8
      and length(t.n2) <= 150   -- = HAND_MATCH_MAX in web/src/lib/outreachScores.ts (Settings says so on longer ones)
      and length(t.n2) - length(replace(t.n2, '{', '')) <= 6
  ),
  ev as (
    select e.gmail_id, e.thread_id, e.direction, e.entity_type, e.subject, e.at,
           coalesce(nullif(lower(btrim(e.counterpart)), ''), 'thread:' || e.thread_id) as person,
           (e.direction = 'in' and coalesce(e.reply_kind, '') <> 'auto') as answer,
           (coalesce(e.reply_kind, '') in ('no', 'managed_no') or coalesce(e.intent, '') in ('no_brand', 'no_person')) as said_no,
           btrim(regexp_replace(regexp_replace(lower(translate(replace(replace(replace(replace(replace(replace(coalesce(e.snippet, ''),
             '&#39;', ''''), '&quot;', '"'), '&lt;', '<'), '&gt;', '>'), '&nbsp;', ' '), '&amp;', '&'), '‘’“”', '''''""')),
             '[^[:alnum:]'' ]+', ' ', 'g'), '\s+', ' ', 'g')) as words,
           length(coalesce(e.snippet, '')) < 190 as whole
    from email_events e
    where e.user_id = (select auth.uid())
      and coalesce(e.thread_id, '') <> ''
      and e.entity_type in ('creator', 'brand')
      and (e.direction = 'in' or (e.bounced_at is null and (not e.scheduled or e.at <= now())))
  ),
  ordered as (
    select ev.*,
      first_value(direction) over w as opener,
      first_value(entity_type) over w as kind,
      count(*) filter (where answer) over (w rows between unbounded preceding and 1 preceding) as answers_before,
      count(*) filter (where direction = 'out') over (w rows between unbounded preceding and current row) as nth,
      count(*) filter (where answer) over (partition by person order by at, gmail_id rows between unbounded preceding and 1 preceding) as person_answers_before
    from ev
    window w as (partition by thread_id order by at, gmail_id)
  ),
  threads as (
    select thread_id, min(at) filter (where answer) as first_answer, coalesce(bool_or(answer and not said_no), false) as any_yes
    from ev group by thread_id
  ),
  outs as (
    select o.*, lead(o.at) over (partition by o.thread_id order by o.at, o.gmail_id) as next_at
    from ordered o
    where o.direction = 'out' and o.opener = 'out' and o.answers_before = 0
  ),
  -- Every out here came before their first answer in the thread, so that answer belongs to the last of them.
  cold as (
    select o.gmail_id, o.kind, o.nth, o.subject, o.at, o.words, o.whole, r.replied, r.replied and not t.any_yes as only_no,
           (t.first_answer > o.at) is true as thread_replied, (t.first_answer > o.at) is true and not t.any_yes as thread_only_no
    from outs o
    join threads t on t.thread_id = o.thread_id
    cross join lateral (select (t.first_answer > o.at and (o.next_at is null or t.first_answer <= o.next_at)) is true as replied) r
    where o.person_answers_before = 0
  ),
  auto as (
    select q.gmail_id, q.template_id, coalesce(q.template_name, '') as template_name, q.round
    from autosend_queue q
    where q.user_id = (select auth.uid()) and q.status = 'sent' and coalesce(q.gmail_id, '') <> '' and coalesce(q.template_id, '') <> ''
  ),
  -- Which template's words each cold follow-up is: the one with the most literal words wins; a tie (e.g. two templates
  -- with the same words) → none, never a guess (Settings flags those twins).
  hits as (
    select c.gmail_id, p.id, p.lit
    from cold c join pat p on p.kind = c.kind
      and (c.words ~ (p.body || ' on (?:mon|tue|wed|thu|fri|sat|sun|[0-9])') or (c.whole and c.words ~ (p.body || '$')))
    where c.nth >= 2
  ),
  top as (
    select h.* from hits h where h.lit = (select max(h2.lit) from hits h2 where h2.gmail_id = h.gmail_id)
  ),
  pick as (
    select gmail_id,
           case when count(*) = 1 then min(id) end as id
    from top group by gmail_id
  ),
  -- Autopilot's own record while that template still exists, else the words, else (template since deleted) "removed".
  credited as (
    select c.kind, c.replied, c.only_no, a.template_name as qname, a.round as qround,
           case when a.template_id is not null and exists (select 1 from tpl t where t.kind = c.kind and t.id = a.template_id) then a.template_id
                when w.id is not null then w.id
                else a.template_id end as tid,
           (a.template_id is not null and w.id is null and not exists (select 1 from tpl t where t.kind = c.kind and t.id = a.template_id)) as removed
    from cold c
    left join auto a on a.gmail_id = c.gmail_id
    left join pick w on w.gmail_id = c.gmail_id
    where c.nth >= 2
  )
  select jsonb_build_object(
    -- [kind, subject, answered, only "no", sent at]: every cold first email.
    'firsts', coalesce((select jsonb_agg(jsonb_build_array(s.kind, coalesce(s.subject, ''), s.thread_replied, s.thread_only_no, s.at) order by s.at)
                        from cold s where s.nth = 1), '[]'::jsonb),
    -- [kind, follow-up, template id, template name, sent, answered, only "no", removed]: one row per template.
    'follow', coalesce((select jsonb_agg(jsonb_build_array(g.kind, g.round, g.tid, g.name, g.sent, g.replied, g.no, g.removed) order by g.kind, g.round, g.tid)
                        from (
                          select x.kind, x.tid, bool_or(x.removed) as removed,
                                 coalesce((select max(t.round) from tpl t where t.kind = x.kind and t.id = x.tid), max(x.qround), 0)::int as round,
                                 coalesce(nullif((select max(t.name) from tpl t where t.kind = x.kind and t.id = x.tid), ''), max(x.qname), '') as name,
                                 count(*)::int as sent, count(*) filter (where x.replied)::int as replied, count(*) filter (where x.only_no)::int as no
                          from credited x
                          where x.tid is not null
                          group by x.kind, x.tid
                        ) g), '[]'::jsonb)
  );
$$;

revoke all on function public.outreach_scores(jsonb) from public, anon;
grant execute on function public.outreach_scores(jsonb) to authenticated;
