-- Media kit uploads from the app always failed ("Upload failed", owner Dec 2026). Two faults in the upload rule:
--  1. its 300 MB storage check read storage.objects from inside a policy ON storage.objects — Postgres refuses
--     that ("infinite recursion detected in policy"), so every insert failed;
--  2. storage.foldername(name) sat inside a subquery on creators, where `name` is the creator's name column,
--     not the file path, so "is this creator yours?" could never match.
-- The storage check now runs in a security-definer function (owner bypasses RLS, reads only the caller's own
-- total), and the path is named explicitly.

create or replace function public.creator_files_used()
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum((o.metadata ->> 'size')::bigint), 0)::bigint
  from storage.objects o
  where o.bucket_id = 'creator-files' and o.owner = (select auth.uid());
$$;
revoke all on function public.creator_files_used() from public, anon;
grant execute on function public.creator_files_used() to authenticated;

drop policy if exists creator_files_upload on storage.objects;
create policy creator_files_upload on storage.objects for insert to authenticated
with check (
  bucket_id = 'creator-files'
  and (storage.foldername(objects.name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.creators c
    where c.user_id = (select auth.uid())
      and c.id::text = (storage.foldername(objects.name))[2]
  )
  and (select public.creator_files_used()) < 314572800
);
