-- Security pass (Dec 2 2026, Claude Security scan): additive and idempotent.
--
-- 1. Team functions run as the table owner (SECURITY DEFINER), so they skip the RESTRICTIVE
--    approved_members_only policy. A pending or demoted account could create or join a team and read
--    teammates' names, goals and daily sent counts through team_leaderboard. Each now asks is_approved()
--    first, like merge_records and confirm_reply already do. leave_team stays open (leaving is always fine).
-- 2. creator_files.path is written by the member; RLS checks only its "<uid>/<creator>/" start. The
--    server reads files with the service key, so a path that climbs out ("../") could reach another
--    member's folder. Paths are now plain segments only (gmail-sync also refuses such a path).

create or replace function public.create_team(p_name text, p_display text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare t public.teams;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not public.is_approved() then raise exception 'Your access is waiting for the owner''s approval.'; end if;
  if (select count(*) from public.teams where owner = auth.uid()) >= 3 then raise exception 'You can own up to 3 teams'; end if;
  insert into public.teams (name, owner, invite_code)
  values (left(btrim(coalesce(p_name, '')), 60), auth.uid(), upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)))
  returning * into t;
  insert into public.team_members (team_id, user_id, display_name) values (t.id, auth.uid(), left(coalesce(nullif(btrim(p_display), ''), 'Me'), 40));
  return jsonb_build_object('id', t.id, 'invite_code', t.invite_code);
end; $function$;

create or replace function public.join_team(p_code text, p_display text)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare t public.teams;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not public.is_approved() then raise exception 'Your access is waiting for the owner''s approval.'; end if;
  select * into t from public.teams where invite_code = upper(btrim(coalesce(p_code, '')));
  if t.id is null then raise exception 'That invite code doesn''t exist'; end if;
  if (select count(*) from public.team_members where team_id = t.id) >= 25 then raise exception 'This team is full (25 people)'; end if;
  insert into public.team_members (team_id, user_id, display_name) values (t.id, auth.uid(), left(coalesce(nullif(btrim(p_display), ''), 'Teammate'), 40))
  on conflict (team_id, user_id) do update set display_name = excluded.display_name;
  return t.id;
end; $function$;

create or replace function public.team_leaderboard(p_team uuid, p_tz text default 'UTC'::text, p_days integer default 14)
 returns table(user_id uuid, display_name text, goal integer, day date, sent integer)
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
#variable_conflict use_column
declare
  tz text := case when exists (select 1 from pg_timezone_names where name = p_tz) then p_tz else 'UTC' end;
  n_days integer := greatest(1, least(coalesce(p_days, 14), 31));
  since timestamptz := (date_trunc('day', now() at time zone tz) - make_interval(days => n_days - 1)) at time zone tz;
begin
  if not public.is_approved() then raise exception 'Your access is waiting for the owner''s approval.'; end if;
  if not public.is_team_member(p_team) then raise exception 'not a member of this team'; end if;
  return query
  with members as (
    select m.user_id, m.display_name, case when p.preferences->>'daily_email_goal' ~ '^[0-9]{1,4}$' then (p.preferences->>'daily_email_goal')::integer else 50 end as goal
    from public.team_members m left join public.profiles p on p.id = m.user_id
    where m.team_id = p_team
  ),
  mail as (
    select e.user_id, (e.at at time zone tz)::date as d, e.gmail_id, e.entity_id
    from public.email_events e join members mm on mm.user_id = e.user_id
    where e.direction = 'out' and not e.scheduled and e.at >= since
  ),
  manual as (
    select f.user_id, (f.at at time zone tz)::date as d, coalesce(f.creator_id, f.brand_id) as entity_id
    from public.followups f join members mm on mm.user_id = f.user_id
    where f.at >= since and coalesce(f.kind, 'followup') <> 'reply'
  ),
  counts as (
    select x.user_id, x.d, count(distinct x.gmail_id)::integer as n from mail x group by 1, 2
    union all
    select y.user_id, y.d, count(*)::integer from manual y
    where not exists (select 1 from mail z where z.user_id = y.user_id and z.d = y.d and z.entity_id = y.entity_id)
    group by 1, 2
  )
  select mm.user_id, mm.display_name, mm.goal, c.d, coalesce(sum(c.n), 0)::integer
  from members mm left join counts c on c.user_id = mm.user_id
  group by mm.user_id, mm.display_name, mm.goal, c.d;
end; $function$;

-- 2. Storage paths stay in their own folder (every existing path is app-made "<uid>/<creator>/<hash>.<ext>"
--    or empty, so the check holds for all rows).
alter table public.creator_files drop constraint if exists creator_files_path_safe;
alter table public.creator_files add constraint creator_files_path_safe check (
  coalesce(path, '') = ''
  or (left(path, 1) <> '/' and path !~ '(^|/)\.\.?(/|$)' and path !~ '//' and position(E'\\' in path) = 0 and position('%' in path) = 0)
);

-- 3. Weekly report "Send now" (3 an hour): the server takes its slot first ("sending") and counts after, so
--    requests sent all at once can't all pass the limit before any of them is written down.
alter table public.weekly_reports drop constraint if exists weekly_reports_status_check;
alter table public.weekly_reports add constraint weekly_reports_status_check check (status in ('sent', 'failed', 'sending'));
