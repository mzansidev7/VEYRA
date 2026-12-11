create or replace function public.broadcast_moment_invalidation()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform realtime.send(
    jsonb_build_object('refresh', true, 'table', tg_table_name),
    'moments_changed',
    'moments:global',
    false
  );
  return null;
end;
$$;

revoke all on function public.broadcast_moment_invalidation()
  from public, anon, authenticated;

drop trigger if exists moment_reactions_realtime_broadcast
  on public.moment_reactions;
create trigger moment_reactions_realtime_broadcast
  after insert or update or delete on public.moment_reactions
  for each statement execute function public.broadcast_moment_invalidation();
