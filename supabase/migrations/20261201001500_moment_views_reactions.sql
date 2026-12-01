create table if not exists public.moment_views (
  moment_id uuid not null references public.moments (id) on delete cascade,
  viewer_id uuid not null references auth.users (id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (moment_id, viewer_id)
);

create index if not exists moment_views_creator_idx
  on public.moment_views (moment_id, viewed_at desc);

alter table public.moment_views enable row level security;
revoke all on public.moment_views from public, anon, authenticated;
grant all on public.moment_views to service_role;

create table if not exists public.moment_reactions (
  moment_id uuid not null references public.moments (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  reaction text not null
    check (reaction in ('heart', 'laugh', 'wow', 'celebrate', 'support')),
  created_at timestamptz not null default now(),
  primary key (moment_id, user_id)
);

create index if not exists moment_reactions_moment_idx
  on public.moment_reactions (moment_id);

alter table public.moment_reactions enable row level security;
revoke all on public.moment_reactions from public, anon, authenticated;
grant all on public.moment_reactions to service_role;

create or replace function public.can_view_moment_as(
  p_moment_id uuid,
  p_viewer_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p_viewer_id is not null
    and exists (
      select 1
      from public.moments as moment
      where moment.id = p_moment_id
        and moment.expires_at > now()
        and (
          (
            moment.author_id = p_viewer_id
            and public.moment_user_can_manage_own(p_viewer_id)
          )
          or (
            public.moment_user_is_eligible(p_viewer_id)
            and public.moment_user_is_eligible(moment.author_id)
            and not public.moment_users_are_blocked(
              p_viewer_id,
              moment.author_id
            )
            and case moment.audience
              when 'everyone' then true
              when 'matches' then exists (
                select 1
                from public.matches as match
                where match.status = 'active'
                  and (
                    (
                      match.user_one_id = p_viewer_id
                      and match.user_two_id = moment.author_id
                    )
                    or (
                      match.user_two_id = p_viewer_id
                      and match.user_one_id = moment.author_id
                    )
                  )
              )
              when 'chosen' then exists (
                select 1
                from public.moment_audience_members as audience_member
                where audience_member.moment_id = moment.id
                  and audience_member.user_id = p_viewer_id
                  and audience_member.member_type = 'include'
              )
              when 'hide_from' then not exists (
                select 1
                from public.moment_audience_members as audience_member
                where audience_member.moment_id = moment.id
                  and audience_member.user_id = p_viewer_id
                  and audience_member.member_type = 'exclude'
              )
              else false
            end
          )
        )
    );
$$;

revoke all on function public.can_view_moment_as(uuid, uuid)
  from public, anon, authenticated;

create or replace function public.can_view_moment(p_moment_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.can_view_moment_as(p_moment_id, auth.uid());
$$;

revoke all on function public.can_view_moment(uuid)
  from public, anon, authenticated;

create or replace function public.record_moment_view(p_moment_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_author_id uuid;
begin
  if v_user_id is null or not public.moment_user_is_eligible(v_user_id) then
    raise exception 'An active VEYRA account is required to view Moments.'
      using errcode = '42501';
  end if;

  select moment.author_id into v_author_id
  from public.moments as moment
  where moment.id = p_moment_id
    and moment.expires_at > now()
    and public.can_view_moment(moment.id);

  if not found then
    raise exception 'This Moment is no longer available.'
      using errcode = 'P0002';
  end if;
  if v_author_id = v_user_id then
    return false;
  end if;

  insert into public.moment_views (moment_id, viewer_id)
  values (p_moment_id, v_user_id)
  on conflict (moment_id, viewer_id) do nothing;
  return found;
end;
$$;

revoke all on function public.record_moment_view(uuid)
  from public, anon, authenticated;
grant execute on function public.record_moment_view(uuid)
  to authenticated;

create or replace function public.get_moment_reaction_summary(
  p_moment_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_result jsonb;
begin
  if v_user_id is null or not public.can_view_moment(p_moment_id) then
    raise exception 'This Moment is no longer available.'
      using errcode = 'P0002';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'value', grouped.reaction,
        'count', grouped.reaction_count,
        'reactedByMe', grouped.reacted_by_me
      )
      order by grouped.reaction
    ),
    '[]'::jsonb
  )
  into v_result
  from (
    select
      reaction.reaction,
      count(*)::integer as reaction_count,
      bool_or(reaction.user_id = v_user_id) as reacted_by_me
    from public.moment_reactions as reaction
    where reaction.moment_id = p_moment_id
    group by reaction.reaction
  ) as grouped;

  return v_result;
end;
$$;

revoke all on function public.get_moment_reaction_summary(uuid)
  from public, anon, authenticated;
grant execute on function public.get_moment_reaction_summary(uuid)
  to authenticated;

create or replace function public.set_moment_reaction(
  p_moment_id uuid,
  p_reaction text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null or not public.moment_user_is_eligible(v_user_id) then
    raise exception 'An active VEYRA account is required to react to Moments.'
      using errcode = '42501';
  end if;
  if p_reaction is null
    or p_reaction not in ('heart', 'laugh', 'wow', 'celebrate', 'support')
  then
    raise exception 'Choose a supported Moment reaction.'
      using errcode = '22023';
  end if;
  if not public.can_view_moment(p_moment_id) then
    raise exception 'This Moment is no longer available.'
      using errcode = 'P0002';
  end if;

  if exists (
    select 1
    from public.moment_reactions as reaction
    where reaction.moment_id = p_moment_id
      and reaction.user_id = v_user_id
      and reaction.reaction = p_reaction
  ) then
    delete from public.moment_reactions
    where moment_id = p_moment_id
      and user_id = v_user_id;
  else
    insert into public.moment_reactions (moment_id, user_id, reaction)
    values (p_moment_id, v_user_id, p_reaction)
    on conflict (moment_id, user_id)
    do update set
      reaction = excluded.reaction,
      created_at = now();
  end if;
end;
$$;

revoke all on function public.set_moment_reaction(uuid, text)
  from public, anon, authenticated;
grant execute on function public.set_moment_reaction(uuid, text)
  to authenticated;

create or replace function public.get_moment_viewers(p_moment_id uuid)
returns table (
  display_name text,
  avatar_path text,
  viewed_at timestamptz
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
    viewer.viewed_at
  from public.moment_views as viewer
  join public.dating_profiles as profile
    on profile.user_id = viewer.viewer_id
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
