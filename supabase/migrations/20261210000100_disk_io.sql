-- Disk IO (owner, Dec 1 2026: Supabase warned the project is running out of its Disk IO budget).
-- The Match status counts (match_video_counts, asked every few minutes per open tab) read every row of
-- creator_videos (~100 MB) per call, and the helper's caption queue counted its waiting videos the same way.
-- Covering indexes let both be answered from small indexes (index-only scans). Additive, idempotent.

-- Counts: everything the counts need, in one index on (user, date). Replaces the plain (user_id, published_at) one.
create index if not exists creator_videos_counts on public.creator_videos (user_id, published_at) include (paid, transcript_status, secs, listened_at);
drop index if exists public.creator_videos_user_published;

-- Listening queue (paid clip waiting to be heard): the same partial index, now carrying the caption status.
create index if not exists creator_videos_listen_q on public.creator_videos (user_id, published_at desc) include (transcript_status) where listen is not null and listened_at is null;
drop index if exists public.creator_videos_listen_idx;

-- Captions waiting for the helper / transcript services: carries `secs` so the "> 60 s" filter and the count
-- never touch the table.
create index if not exists creator_videos_tx_wait on public.creator_videos (user_id, paid, published_at desc) include (secs) where transcript_status = '';
drop index if exists public.creator_videos_transcript_idx;

-- Index-only scans need an up-to-date visibility map: vacuum this busy table a little sooner.
alter table public.creator_videos set (autovacuum_vacuum_scale_factor = 0.05, autovacuum_analyze_scale_factor = 0.05);

create or replace function public.match_video_counts(p_user uuid, p_since timestamptz)
 returns jsonb
 language sql
 stable
 set search_path to ''
as $function$
  select (
    select jsonb_build_object(
      'videos', count(*),
      'paid', count(*) filter (where paid),
      'transcripts', count(*) filter (where transcript_status = 'ok'),
      'none', count(*) filter (where transcript_status = 'none'),
      'waiting', count(*) filter (where transcript_status = '' and secs > 60),
      'listened', count(*) filter (where listened_at is not null))
    from public.creator_videos
    where user_id = p_user and published_at >= p_since
  ) || jsonb_build_object('queue', (
    select count(*) from public.creator_videos
    where user_id = p_user and published_at >= p_since and listen is not null and listened_at is null and transcript_status is distinct from 'ok'));
$function$;
