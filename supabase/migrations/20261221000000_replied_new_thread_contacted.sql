-- A new thread after their reply is a new email (owner, Dec 9 2026 — TMT): Replied → Contacted.
-- From now on the sync does this as mail arrives (gmail-sync/statusRules.ts → applyStatuses). This one-time pass
-- moves the records that were already in that state, by the same rule:
--   status Replied, your email (sent, not scheduled, no In-Reply-To, no "Re:"/"Fwd:") was the FIRST message in its
--   thread, after the status was set, and no real answer (not an out-of-office, reaction or their team's "no for
--   them") came since. Negotiating, Roster, Signed, Interested… never move. Safe to run again: moved rows are
--   Contacted and no longer match.
do $$
declare m record;
begin
  for m in
    with recs as (
      select 'creator'::text k, id, user_id, name, status_updated_at from public.creators where pipeline_status = 'replied' and archived_at is null
      union all
      select 'brand', id, user_id, name, status_updated_at from public.brands where pipeline_status = 'replied' and archived_at is null
    ), fresh as (
      select c.k, c.id, c.user_id, c.name, e.at, e.subject,
             row_number() over (partition by c.id order by e.at desc) n
      from recs c
      join public.email_events e on e.user_id = c.user_id and e.entity_id = c.id
      where e.direction = 'out' and not coalesce(e.scheduled, false) and e.bounced_at is null
        and coalesce(e.in_reply_to, '') = '' and coalesce(e.subject, '') !~* '^\s*(re|fwd?)\s*:'
        and coalesce(e.thread_id, '') <> '' and e.at > coalesce(c.status_updated_at, '-infinity'::timestamptz) and e.at <= now()
        and not exists (select 1 from public.email_events x where x.user_id = e.user_id and x.thread_id = e.thread_id and x.at < e.at)
    )
    select f.* from fresh f
    where f.n = 1
      and not exists (
        select 1 from public.email_events i
        where i.user_id = f.user_id and i.entity_id = f.id and i.direction = 'in' and i.at > f.at
          and coalesce(i.reply_kind, '') not in ('auto', 'reaction', 'managed_no'))
  loop
    if m.k = 'creator' then
      update public.creators set pipeline_status = 'contacted', status_updated_at = m.at, status_source = 'gmail'
       where id = m.id and user_id = m.user_id and pipeline_status = 'replied';
    else
      update public.brands set pipeline_status = 'contacted', status_updated_at = m.at, status_source = 'gmail'
       where id = m.id and user_id = m.user_id and pipeline_status = 'replied';
    end if;
    if found then
      insert into public.activities (user_id, text, at, entity_type, entity_id)
      values (m.user_id, left(format('Gmail: %s moved to Contacted — you started a new thread after their reply — “%s”', m.name, coalesce(nullif(m.subject, ''), '(no subject)')), 500), now(), m.k, m.id);
    end if;
  end loop;
end $$;
