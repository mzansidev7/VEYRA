create or replace function public.broadcast_moment_invalidation()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform realtime.send(
    jsonb_build_object('refresh', true),
    'moments_changed',
    'moments:global',
    false
  );
  return null;
end;
$$;

revoke all on function public.broadcast_moment_invalidation()
  from public, anon, authenticated;

drop trigger if exists moments_realtime_broadcast on public.moments;
create trigger moments_realtime_broadcast
  after insert or update or delete on public.moments
  for each statement execute function public.broadcast_moment_invalidation();

drop trigger if exists moment_audience_realtime_broadcast
  on public.moment_audience_members;
create trigger moment_audience_realtime_broadcast
  after insert or update or delete on public.moment_audience_members
  for each statement execute function public.broadcast_moment_invalidation();

drop trigger if exists matches_moments_realtime_broadcast on public.matches;
create trigger matches_moments_realtime_broadcast
  after insert or update or delete on public.matches
  for each statement execute function public.broadcast_moment_invalidation();

drop trigger if exists blocked_users_moments_realtime_broadcast
  on public.blocked_users;
create trigger blocked_users_moments_realtime_broadcast
  after insert or update or delete on public.blocked_users
  for each statement execute function public.broadcast_moment_invalidation();
