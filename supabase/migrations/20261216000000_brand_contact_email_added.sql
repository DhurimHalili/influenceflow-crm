-- When a brand person got their email (owner, Dec 5 2026 — "the weekend goal counts new brand emails too; one brand
-- counts once however many emails I find"). People are often saved first and their email found later (people finder,
-- Apollo, a paste), so created_at can't tell when the email arrived. The database stamps it: on insert (keeping a
-- stamp a restore carries, else created_at), and on update only when the address really changes — what the app sends
-- for an unchanged address is ignored. No email = null. Existing RLS covers the column. Additive and idempotent.
alter table public.brand_contacts add column if not exists email_added_at timestamptz;

update public.brand_contacts
   set email_added_at = created_at
 where email_added_at is null and coalesce(btrim(email), '') <> '';

create or replace function public.brand_contact_email_added()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if coalesce(btrim(new.email), '') = '' then
    new.email_added_at := null;
  elsif tg_op = 'INSERT' then
    new.email_added_at := coalesce(new.email_added_at, new.created_at, now());
  elsif lower(btrim(new.email)) is distinct from lower(btrim(coalesce(old.email, ''))) then
    new.email_added_at := now();
  else
    new.email_added_at := old.email_added_at;
  end if;
  return new;
end;
$$;

drop trigger if exists brand_contact_email_added on public.brand_contacts;
create trigger brand_contact_email_added
  before insert or update on public.brand_contacts
  for each row execute function public.brand_contact_email_added();
