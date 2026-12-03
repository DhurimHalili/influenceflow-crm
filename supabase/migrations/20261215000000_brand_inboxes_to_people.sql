-- A brand has people, not a "general email" (owner, Dec 3 2026: "remove the general email entirely — the general
-- email has to be added as a person"). Every address kept on a brand (contact_email / secondary_email) becomes one of
-- its people (brand_contacts), named from its label or its address, placed as Backup, and its brand fields are
-- emptied. Nothing is lost: an address that already is one of the brand's people is just emptied on the brand, and
-- the email history stays (it was always kept by brand, matched by address).
--
-- The same move runs as a trigger on brands, so an older open tab, a backup import or anything else that still
-- writes those fields can never bring the general email back: the address lands with the brand's people instead.
--
-- Also: brands.people_hidden — addresses at the brand that wrote with you but that you removed from its people
-- ("every person must be deletable"); they show again only if they write after that. Written by the app.
-- Additive and idempotent.

alter table public.brands add column if not exists people_hidden jsonb not null default '[]'::jsonb;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'brands_people_hidden_shape') then
    alter table public.brands add constraint brands_people_hidden_shape
      check (jsonb_typeof(people_hidden) = 'array' and pg_column_size(people_hidden) <= 20000);
  end if;
end $$;

-- One address on a brand → one of its people (unless it already is one). Runs as the table owner so a member's
-- write lands in the brand owner's workspace (brand_contacts.user_id = the brand's user_id) exactly as the app
-- itself would save it; it only ever copies an address the caller was already allowed to write on that brand.
create or replace function public.brand_inbox_to_person(p_brand public.brands, p_email text, p_label text, p_contacted date)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_label text := trim(coalesce(p_label, ''));
  v_local text;
  v_name text;
  v_first text;
  v_last text := '';
  v_first_out timestamptz;
  v_generic boolean;
begin
  if v_email = '' or position('@' in v_email) < 2 then return; end if;
  if exists (select 1 from public.brand_contacts c where c.brand_id = p_brand.id and lower(trim(c.email)) = v_email) then return; end if;
  v_local := split_part(v_email, '@', 1);
  v_generic := v_local ~ '^(info|hello|hi|contact|contacts|team|support|help|office|mail|email|enquiries|inquiries|marketing|partners|partnerships|partner|collab|collabs|collaborations|influencer|influencers|creators|pr|press|media|sponsor|sponsorships|brand|social|business|sales|admin|general|ugc|affiliates?)([._-].*)?$';
  -- The label you gave it ("Partnerships", "PR agency"), else the address read as a name ("john.doe" → "John Doe").
  if lower(v_label) in ('general email', 'general', 'second email', 'email', 'email 2') then v_label := ''; end if;
  v_name := case when v_label <> '' then v_label else trim(initcap(regexp_replace(v_local, '[._+-]+', ' ', 'g'))) end;
  -- A name read from a personal address ("john.doe" → John / Doe) splits like the app does (lib/inboxPerson.ts).
  v_first := v_name;
  if v_label = '' and not v_generic and position(' ' in v_name) > 0 then
    v_first := split_part(v_name, ' ', 1);
    v_last := trim(substr(v_name, length(v_first) + 2));
  end if;
  select min(e.at) into v_first_out from public.email_events e
    where e.entity_id = p_brand.id and e.direction = 'out' and lower(e.counterpart) = v_email;
  insert into public.brand_contacts (user_id, brand_id, first_name, last_name, title, email, linkedin_url, pipeline_status, date_contacted, notes, plan)
  values (
    p_brand.user_id, p_brand.id, left(v_first, 80), left(v_last, 80), case when v_generic then 'Shared inbox' else '' end, v_email, '',
    -- Contacted from its first email out, else from the brand's own contact date (written to outside Gmail).
    case when coalesce((v_first_out at time zone 'UTC')::date, p_contacted) is not null then 'contacted' else 'new' end,
    coalesce((v_first_out at time zone 'UTC')::date, p_contacted),
    'Was the brand''s ' || case when v_label <> '' then '"' || left(v_label, 40) || '" address' else 'general email' end || '.',
    jsonb_build_object('role', 'backup', 'by', 'you', 'why', 'Was the brand''s general email', 'team', '', 'order', null,
      'at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'title', case when v_generic then 'Shared inbox' else '' end, 'ai', false, 'locked', false)
  );
end $$;
revoke all on function public.brand_inbox_to_person(public.brands, text, text, date) from public, anon, authenticated;

create or replace function public.brand_inboxes_to_people()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.brand_inbox_to_person(new, new.contact_email, new.contact_email_label, new.date_contacted);
  perform public.brand_inbox_to_person(new, new.secondary_email, new.secondary_email_label, null);
  update public.brands set contact_email = '', contact_email_label = '', secondary_email = '', secondary_email_label = '' where id = new.id;
  return null;
end $$;
revoke all on function public.brand_inboxes_to_people() from public, anon, authenticated;

drop trigger if exists brands_inboxes_to_people on public.brands;
create trigger brands_inboxes_to_people
  after insert or update of contact_email, secondary_email on public.brands
  for each row
  when (coalesce(trim(new.contact_email), '') <> '' or coalesce(trim(new.secondary_email), '') <> '')
  execute function public.brand_inboxes_to_people();

-- Every brand that has one today (archived ones too — restoring a brand brings its people back with it).
update public.brands set contact_email = contact_email
  where coalesce(trim(contact_email), '') <> '' or coalesce(trim(secondary_email), '') <> '';
