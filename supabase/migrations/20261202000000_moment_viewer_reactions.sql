drop function if exists public.get_moment_viewers(uuid);

create function public.get_moment_viewers(p_moment_id uuid)
returns table (
  display_name text,
  avatar_path text,
  viewed_at timestamptz,
  reaction text
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null or not public.moment_user_can_manage_own(v_user_id) then
    raise exception 'An active account is required to view Moment viewers.'
      using errcode = '42501';
  end if;
  if not exists (
    select 1
    from public.moments as moment
    where moment.id = p_moment_id
      and moment.author_id = v_user_id
      and moment.expires_at > now()
      and moment.deleted_at is null
  ) then
    raise exception 'This Moment is no longer available.'
      using errcode = 'P0002';
  end if;

  return query
  select
    coalesce(
      nullif(btrim(profile.profile->'profile'->>'nickname'), ''),
      'VEYRA member'
    ),
    case
      when jsonb_typeof(profile.profile->'profile'->'photos') = 'array'
        and (profile.profile->'profile'->'photos'->>0)
          like viewer.viewer_id::text || '/%'
      then profile.profile->'profile'->'photos'->>0
      else null
    end,
    viewer.viewed_at,
    reaction.reaction
  from public.moment_views as viewer
  join public.dating_profiles as profile
    on profile.user_id = viewer.viewer_id
  left join public.moment_reactions as reaction
    on reaction.moment_id = viewer.moment_id
    and reaction.user_id = viewer.viewer_id
  where viewer.moment_id = p_moment_id
    and public.moment_user_is_eligible(viewer.viewer_id)
    and public.can_view_moment_as(p_moment_id, viewer.viewer_id)
    and not public.moment_users_are_blocked(v_user_id, viewer.viewer_id)
  order by viewer.viewed_at desc;
end;
$$;

revoke all on function public.get_moment_viewers(uuid)
  from public, anon, authenticated;
grant execute on function public.get_moment_viewers(uuid)
  to authenticated;
