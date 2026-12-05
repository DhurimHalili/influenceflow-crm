-- Which words get answers (owner, Dec 5 2026 — "subject scores, and which follow-ups are the best, for influencers
-- and brands — precise"). One small read for Settings: every conversation YOU started (the first email in the thread is
-- yours) with its subject and whether they answered, and every follow-up with whether it got the answer.
--   Answer   = an email from them in that thread that isn't an out-of-office (reply_kind 'auto'). "No" = every answer
--              in the window was a no (reply_kind no / managed_no, or a brand's intent no_brand / no_person).
--   Sent     = left your mailbox: not a Gmail-scheduled email still waiting, not bounced. Mail later moved to Gmail's
--              Trash still counts (they received it).
--   Follow-up N = your (N+1)th email in a thread you started, before anyone answered (your emails after their answer
--              are conversation, not follow-ups, and aren't scored). It is credited with an answer
--              that came after it and before your next email in that thread (the email they answered).
--   Autopilot follow-ups carry their template (autosend_queue, joined by gmail_id); the rest are "written yourself".
--   A subject line's conversation counts an answer anywhere later in the thread (the subject got the thread opened).
-- Runs as the caller: RLS (own rows + approved_members_only) applies; reads only the caller's rows. Additive, idempotent.
create or replace function public.outreach_scores()
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with ev as (
    select e.gmail_id, e.thread_id, e.direction, e.entity_type, e.subject, e.at,
           (e.direction = 'in' and coalesce(e.reply_kind, '') <> 'auto') as answer,
           (coalesce(e.reply_kind, '') in ('no', 'managed_no') or coalesce(e.intent, '') in ('no_brand', 'no_person')) as said_no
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
      count(*) filter (where direction = 'out') over (w rows between unbounded preceding and current row) as nth
    from ev
    window w as (partition by thread_id order by at, gmail_id)
  ),
  -- Per thread: when they first answered, and whether any answer wasn't a "no".
  threads as (
    select thread_id, min(at) filter (where answer) as first_answer, coalesce(bool_or(answer and not said_no), false) as any_yes
    from ev group by thread_id
  ),
  outs as (
    select o.*, lead(o.at) over (partition by o.thread_id order by o.at, o.gmail_id) as next_at
    from ordered o
    where o.direction = 'out' and o.opener = 'out' and o.answers_before = 0
  ),
  -- Every out here came before their first answer, so that answer belongs to the last of them (the one it followed),
  -- and every later answer came after it too: "only no" = no answer in the thread wasn't a no.
  scored as (
    select o.gmail_id, o.kind, o.nth, o.subject, o.at, r.replied, r.replied and not t.any_yes as only_no,
           (t.first_answer > o.at) is true as thread_replied, (t.first_answer > o.at) is true and not t.any_yes as thread_only_no
    from outs o
    join threads t on t.thread_id = o.thread_id
    cross join lateral (select (t.first_answer > o.at and (o.next_at is null or t.first_answer <= o.next_at)) is true as replied) r
  ),
  auto as (
    select q.gmail_id, coalesce(q.template_id, '') as template_id, coalesce(q.template_name, '') as template_name, q.round
    from autosend_queue q
    where q.user_id = (select auth.uid()) and q.status = 'sent' and coalesce(q.gmail_id, '') <> ''
  )
  select jsonb_build_object(
    -- [kind, subject, answered, only "no", sent at] for every conversation you started.
    'firsts', coalesce((select jsonb_agg(jsonb_build_array(s.kind, coalesce(s.subject, ''), s.thread_replied, s.thread_only_no, s.at) order by s.at)
                        from scored s where s.nth = 1), '[]'::jsonb),
    -- [kind, follow-up, template id, template name, sent, answered, only "no"]: each Autopilot template on its own
    -- (whatever follow-up it was saved under), and everything else as "written yourself" (template id '') by the
    -- follow-up it was in that thread (6 = 6th or later). Your own words sent through Autopilot are "written yourself".
    'follow', coalesce((select jsonb_agg(jsonb_build_array(g.kind, g.round, g.template_id, g.template_name, g.sent, g.replied, g.no) order by g.kind, g.round, g.template_id)
                        from (
                          select x.kind, case when x.tid <> '' then max(x.qround)::int else max(x.hand_round)::int end as round,
                                 x.tid as template_id, coalesce(max(x.tname), '') as template_name,
                                 count(*)::int as sent, count(*) filter (where x.replied)::int as replied, count(*) filter (where x.only_no)::int as no
                          from (
                            select s.kind, s.replied, s.only_no, coalesce(a.template_id, '') as tid, a.template_name as tname, a.round as qround,
                                   case when coalesce(a.template_id, '') <> '' then 0 else least(s.nth - 1, 6) end as hand_round
                            from scored s left join auto a on a.gmail_id = s.gmail_id
                            where s.nth >= 2
                          ) x
                          group by x.kind, x.tid, x.hand_round
                        ) g), '[]'::jsonb)
  );
$$;

revoke all on function public.outreach_scores() from public, anon;
grant execute on function public.outreach_scores() to authenticated;
