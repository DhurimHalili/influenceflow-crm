-- Where a brand person works inside their country (owner, Dec 10 2026): "Anchorage, Alaska", "Austin, TX". A country
-- alone spans several time zones for the US, Canada, Australia, Mexico, Brazil, Russia and Indonesia, so Autopilot
-- plans their working day in the city's zone (web/src/lib/placeZone.ts). '' = not said. The AI prompt fills it only
-- from a verified location; you can edit it. Existing RLS covers it. Additive and idempotent.
alter table public.brand_contacts add column if not exists city text not null default '';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'brand_contacts_city_len') then
    alter table public.brand_contacts add constraint brand_contacts_city_len check (char_length(city) <= 80);
  end if;
end $$;
