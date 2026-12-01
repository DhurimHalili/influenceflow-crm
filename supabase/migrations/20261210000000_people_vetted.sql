-- People finder v3 (owner, Dec 1 2026): when a person was last checked on the web ("Name" "Company"), so a new
-- search doesn't spend another free Brave query on them within 30 days. Additive, idempotent.
alter table public.brand_people add column if not exists vetted_at timestamptz;
