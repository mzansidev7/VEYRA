drop function public.get_moments_feed();
create function public.get_moments_feed()
returns table (
  author_id uuid,
  author_name text,
  avatar_path text,
  moment_count integer,
  latest_moment_at timestamptz,
  viewed_statuses boolean[]
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    moment.author_id,
    coalesce(
      nullif(profile.profile->'profile'->>'nickname', ''),
      case when moment.author_id = auth.uid() then 'You' else 'A member' end
    ),
    case
      when jsonb_typeof(profile.profile->'profile'->'photos') = 'array'
        and (profile.profile->'profile'->'photos'->>0)
          like moment.author_id::text || '/%'
      then profile.profile->'profile'->'photos'->>0
      else null
    end,
    count(*)::integer,
    max(moment.created_at),
    array_agg(
      view_record.moment_id is not null
      order by moment.created_at, moment.id
    )
  from public.moments as moment
  left join public.dating_profiles as profile
    on profile.user_id = moment.author_id
  left join public.moment_views as view_record
    on view_record.moment_id = moment.id
    and view_record.viewer_id = auth.uid()
  where moment.expires_at > now()
    and public.can_view_moment(moment.id)
  group by moment.author_id, profile.profile
  order by max(moment.created_at) desc;
$$;

revoke all on function public.get_moments_feed()
  from public, anon, authenticated;
grant execute on function public.get_moments_feed()
  to authenticated;

create or replace function public.get_moments_for_author(p_author_id uuid)
returns table (
  moment_id uuid,
  author_id uuid,
  author_name text,
  avatar_path text,
  storage_path text,
  media_type text,
  mime_type text,
  caption text,
  created_at timestamptz,
  expires_at timestamptz,
  audience_type text,
  audience_members jsonb
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    moment.id,
    moment.author_id,
    coalesce(
      nullif(profile.profile->'profile'->>'nickname', ''),
      case when moment.author_id = auth.uid() then 'You' else 'A member' end
    ),
    case
      when jsonb_typeof(profile.profile->'profile'->'photos') = 'array'
        and (profile.profile->'profile'->'photos'->>0)
          like moment.author_id::text || '/%'
      then profile.profile->'profile'->'photos'->>0
      else null
    end,
    moment.storage_path,
    moment.media_type,
    moment.mime_type,
    moment.caption,
    moment.created_at,
    moment.expires_at,
    case when moment.author_id = auth.uid()
      then moment.audience
      else null
    end,
    case when moment.author_id = auth.uid() then coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'userId', audience_member.user_id,
          'displayName', coalesce(
            nullif(btrim(target_profile.profile->'profile'->>'nickname'), ''),
            'Unavailable member'
          )
        )
        order by lower(coalesce(
          nullif(btrim(target_profile.profile->'profile'->>'nickname'), ''),
          'Unavailable member'
        ))
      )
      from public.moment_audience_members as audience_member
      left join public.dating_profiles as target_profile
        on target_profile.user_id = audience_member.user_id
      where audience_member.moment_id = moment.id
    ), '[]'::jsonb) else '[]'::jsonb end
  from public.moments as moment
  left join public.dating_profiles as profile
    on profile.user_id = moment.author_id
  where moment.author_id = p_author_id
    and moment.expires_at > now()
    and public.can_view_moment(moment.id)
  order by moment.created_at asc, moment.id asc;
$$;
