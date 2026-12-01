create table if not exists public.moment_reaction_notification_events (
  moment_id uuid not null references public.moments (id) on delete cascade,
  actor_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (moment_id, actor_id)
);

alter table public.moment_reaction_notification_events enable row level security;
revoke all on public.moment_reaction_notification_events
  from public, anon, authenticated;
grant all on public.moment_reaction_notification_events to service_role;

create or replace function public.notify_moment_reaction()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_author_id uuid;
begin
  select moment.author_id
  into v_author_id
  from public.moments as moment
  where moment.id = new.moment_id
    and moment.expires_at > now()
    and moment.deleted_at is null
    and moment.author_id <> new.user_id
    and public.moment_user_is_eligible(new.user_id)
    and public.moment_user_is_eligible(moment.author_id)
    and public.can_view_moment_as(moment.id, new.user_id);

  if v_author_id is null then
    return new;
  end if;

  insert into public.moment_reaction_notification_events (
    moment_id,
    actor_id
  )
  values (new.moment_id, new.user_id)
  on conflict (moment_id, actor_id) do nothing;
  if not found then
    return new;
  end if;

  perform public.emit_member_event_notification(
    v_author_id,
    'like',
    new.user_id,
    'New reaction on your Moment',
    'Someone reacted to a Moment you shared.'
  );
  return new;
end;
$$;

revoke all on function public.notify_moment_reaction()
  from public, anon, authenticated;

drop trigger if exists moment_reaction_notification on public.moment_reactions;
create trigger moment_reaction_notification
  after insert on public.moment_reactions
  for each row
  execute function public.notify_moment_reaction();
