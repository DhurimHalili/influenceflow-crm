-- Who to email at a brand, in order (owner, Dec 2 2026 — web/src/lib/reachPlan.ts): each saved person's role
-- (lead = "Budget owner", backup = "Plan B", skip = "Leave out"), the team it was read for, why, their place in the
-- email order, and whether you set it by hand or the CRM ranked it. Written by the app (validated by readPlan on
-- load and before save); brand_contacts' existing RLS covers it. Additive and idempotent.
alter table public.brand_contacts add column if not exists plan jsonb;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'brand_contacts_plan_shape') then
    alter table public.brand_contacts add constraint brand_contacts_plan_shape
      check (plan is null or (jsonb_typeof(plan) = 'object' and pg_column_size(plan) <= 4000));
  end if;
end $$;
