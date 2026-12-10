-- Disk IO (owner, Dec 10 2026: Supabase warned again that the Disk IO budget is running out).
-- The database box has 426 MB of RAM and was swapping all day (≈ 200 reads/s on the system disk), so every
-- page a query touches can be a disk read. The biggest toucher was `workspace_stamps()`: every open tab asks it
-- every 45 s, and it hashed EVERY row of the workspace (creators, brands, emails, activities, …) — ≈ 3,900 pages
-- (30 MB) per call, 77 M pages since Nov 19.
--
-- Now each part keeps a change counter, bumped by a statement trigger in the same transaction as the change
-- (so a change can never be missed), and `workspace_stamps()` reads one row. Emails count only the columns the
-- app shows (the server's bookkeeping — intel_at, … — never makes the app re-download); every other part counts
-- any real change of a row. An UPDATE that changes nothing bumps nothing, like the old hashes.
-- Additive and idempotent. The app is unchanged: a stamp is still an opaque string per part.

create table if not exists public.workspace_versions (
  user_id uuid primary key,
  profile bigint not null default 0,
  creators bigint not null default 0,
  brands bigint not null default 0,
  contacts bigint not null default 0,
  campaigns bigint not null default 0,
  joins bigint not null default 0,
  meetings bigint not null default 0,
  activities bigint not null default 0,
  followups bigint not null default 0,
  events bigint not null default 0
);
-- No foreign key on purpose: deleting a member cascades through their tables, and those deletes bump this row
-- in the same transaction (a key to auth.users would refuse that). The counters hold no personal data.

alter table public.workspace_versions enable row level security;
drop policy if exists workspace_versions_select_own on public.workspace_versions;
create policy workspace_versions_select_own on public.workspace_versions for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists approved_members_only on public.workspace_versions;
create policy approved_members_only on public.workspace_versions as restrictive for all to authenticated using ((select public.is_approved())) with check ((select public.is_approved()));
-- Only the triggers write it.
revoke insert, update, delete on public.workspace_versions from anon, authenticated;
revoke all on public.workspace_versions from anon;

-- tg_argv: [0] part (a column above), [1] the owner column of the table, [2] columns that count (empty = the whole row).
create or replace function public.bump_workspace_version()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  part text := tg_argv[0];
  owner_col text := tg_argv[1];
  watch text := coalesce(tg_argv[2], '');
  changed text;
  users uuid[];
begin
  if tg_op = 'INSERT' then
    execute format('select array_agg(distinct %I) from new_rows', owner_col) into users;
  elsif tg_op = 'DELETE' then
    execute format('select array_agg(distinct %I) from old_rows', owner_col) into users;
  else
    changed := case when watch = '' then 'to_jsonb(o) is distinct from to_jsonb(n)'
      else format('jsonb_build_array(%s) is distinct from jsonb_build_array(%s)',
        (select string_agg('o.' || quote_ident(c), ', ') from unnest(string_to_array(watch, ',')) c),
        (select string_agg('n.' || quote_ident(c), ', ') from unnest(string_to_array(watch, ',')) c)) end;
    -- Both owners: a row moved to another member changes both workspaces.
    execute format('select array_agg(distinct u) from (select o.%1$I u from old_rows o join new_rows n using (id) where %2$s '
      || 'union select n.%1$I from old_rows o join new_rows n using (id) where %2$s) x', owner_col, changed) into users;
  end if;
  if users is null then return null; end if;
  execute format('insert into public.workspace_versions as w (user_id, %1$I) select u, 1 from unnest($1) u where u is not null '
    || 'on conflict (user_id) do update set %1$I = w.%1$I + 1', part) using users;
  return null;
end;
$function$;
revoke all on function public.bump_workspace_version() from public, anon, authenticated;

do $$
declare
  t record;
begin
  for t in select * from (values
    ('profiles', 'profile', 'id', ''),
    ('creators', 'creators', 'user_id', ''),
    ('brands', 'brands', 'user_id', ''),
    ('brand_contacts', 'contacts', 'user_id', ''),
    ('campaigns', 'campaigns', 'user_id', ''),
    ('campaign_creators', 'joins', 'user_id', ''),
    ('meetings', 'meetings', 'user_id', ''),
    ('activities', 'activities', 'user_id', ''),
    ('followups', 'followups', 'user_id', ''),
    ('email_events', 'events', 'user_id', 'id,user_id,gmail_id,thread_id,direction,entity_type,entity_id,counterpart,subject,snippet,at,mailbox,message_key,scheduled,reply_kind,in_reply_to,gone,gone_at,bounced_at,bounce_reason,bounce_to,intent,intent_to,intent_until')
  ) as v(tbl, part, owner_col, watch) loop
    execute format('drop trigger if exists workspace_version_ins on public.%I', t.tbl);
    execute format('drop trigger if exists workspace_version_upd on public.%I', t.tbl);
    execute format('drop trigger if exists workspace_version_del on public.%I', t.tbl);
    execute format('create trigger workspace_version_ins after insert on public.%I referencing new table as new_rows for each statement execute function public.bump_workspace_version(%L, %L, %L)', t.tbl, t.part, t.owner_col, t.watch);
    execute format('create trigger workspace_version_upd after update on public.%I referencing old table as old_rows new table as new_rows for each statement execute function public.bump_workspace_version(%L, %L, %L)', t.tbl, t.part, t.owner_col, t.watch);
    execute format('create trigger workspace_version_del after delete on public.%I referencing old table as old_rows for each statement execute function public.bump_workspace_version(%L, %L, %L)', t.tbl, t.part, t.owner_col, t.watch);
  end loop;
end $$;

-- One row instead of every row. Same shape as before (a string per part), so open tabs keep working: their
-- first call after this sees every part as changed and loads once, then only real changes load.
create or replace function public.workspace_stamps()
 returns jsonb
 language sql
 stable
 set search_path to ''
as $function$
  select jsonb_build_object(
    'profile', 'v' || coalesce(w.profile, 0),
    'creators', 'v' || coalesce(w.creators, 0),
    'brands', 'v' || coalesce(w.brands, 0),
    'contacts', 'v' || coalesce(w.contacts, 0),
    'campaigns', 'v' || coalesce(w.campaigns, 0),
    'joins', 'v' || coalesce(w.joins, 0),
    'meetings', 'v' || coalesce(w.meetings, 0),
    'activities', 'v' || coalesce(w.activities, 0),
    'followups', 'v' || coalesce(w.followups, 0),
    'events', 'v' || coalesce(w.events, 0))
  from (select (select auth.uid()) as uid) me
  left join public.workspace_versions w on w.user_id = me.uid;
$function$;
revoke all on function public.workspace_stamps() from public, anon;
grant execute on function public.workspace_stamps() to authenticated;
