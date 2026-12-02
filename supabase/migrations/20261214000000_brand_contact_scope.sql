-- What a brand person covers (owner, Dec 2 2026 — web/src/lib/titleParts.ts): "Global", "Global / US", "Europe"…
-- moved out of titles like "Manager of Influencer Marketing | Shenzhen, China (Global / US)" so the title stays the
-- job title and the place lives in `country`. '' = not said. Existing RLS covers it. Additive and idempotent.
alter table public.brand_contacts add column if not exists scope text not null default '';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'brand_contacts_scope_len') then
    alter table public.brand_contacts add constraint brand_contacts_scope_len check (char_length(scope) <= 80);
  end if;
end $$;
