alter table public.moments
  add column if not exists audience text not null default 'matches';

alter table public.moments
  drop constraint if exists moments_audience_check;
alter table public.moments
  add constraint moments_audience_check
    check (audience in ('everyone', 'matches', 'chosen', 'hide_from'));

create table if not exists public.moment_audience_members (
  moment_id uuid not null references public.moments (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  member_type text not null check (member_type in ('include', 'exclude')),
  created_at timestamptz not null default now(),
  primary key (moment_id, user_id)
);

create index if not exists moment_audience_members_user_idx
  on public.moment_audience_members (user_id, moment_id);

alter table public.moment_audience_members enable row level security;
revoke all on public.moment_audience_members from public, anon, authenticated;
grant all on public.moment_audience_members to service_role;

create or replace function public.moment_user_is_eligible(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p_user_id is not null and exists (
    select 1
    from auth.users as auth_user
    join public.dating_profiles as dating_profile
      on dating_profile.user_id = auth_user.id
    where auth_user.id = p_user_id
      and not auth_user.is_anonymous
      and auth_user.deleted_at is null
      and (
        auth_user.banned_until is null
        or auth_user.banned_until <= now()
      )
      and not exists (
        select 1
        from public.staff_members as staff
        where staff.user_id = auth_user.id
      )
  );
$$;

revoke all on function public.moment_user_is_eligible(uuid)
  from public, anon, authenticated;

create or replace function public.moment_user_can_manage_own(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p_user_id is not null and exists (
    select 1
    from auth.users as auth_user
    where auth_user.id = p_user_id
      and not auth_user.is_anonymous
      and auth_user.deleted_at is null
  );
$$;

revoke all on function public.moment_user_can_manage_own(uuid)
  from public, anon, authenticated;

create or replace function public.moment_users_are_blocked(
  p_first_user_id uuid,
  p_second_user_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.blocked_users as blocked
    where (
      blocked.blocker_id = p_first_user_id::text
      and blocked.blocked_id = p_second_user_id::text
    ) or (
      blocked.blocker_id = p_second_user_id::text
      and blocked.blocked_id = p_first_user_id::text
    )
  );
$$;

revoke all on function public.moment_users_are_blocked(uuid, uuid)
  from public, anon, authenticated;

create or replace function public.can_view_moment(p_moment_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
    and exists (
      select 1
      from public.moments as moment
      where moment.id = p_moment_id
        and moment.expires_at > now()
        and (
          (
            moment.author_id = auth.uid()
            and public.moment_user_can_manage_own(auth.uid())
          )
          or (
            public.moment_user_is_eligible(auth.uid())
            and public.moment_user_is_eligible(moment.author_id)
            and not public.moment_users_are_blocked(
              auth.uid(),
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
                      match.user_one_id = auth.uid()
                      and match.user_two_id = moment.author_id
                    )
                    or (
                      match.user_two_id = auth.uid()
                      and match.user_one_id = moment.author_id
                    )
                  )
              )
              when 'chosen' then exists (
                select 1
                from public.moment_audience_members as audience_member
                where audience_member.moment_id = moment.id
                  and audience_member.user_id = auth.uid()
                  and audience_member.member_type = 'include'
              )
              when 'hide_from' then not exists (
                select 1
                from public.moment_audience_members as audience_member
                where audience_member.moment_id = moment.id
                  and audience_member.user_id = auth.uid()
                  and audience_member.member_type = 'exclude'
              )
              else false
            end
          )
        )
    );
$$;

revoke all on function public.can_view_moment(uuid)
  from public, anon, authenticated;

create or replace function public.can_view_moments_from(p_author_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.moments as moment
    where moment.author_id = p_author_id
      and public.can_view_moment(moment.id)
  );
$$;

revoke all on function public.can_view_moments_from(uuid)
  from public, anon, authenticated;

create or replace function public.can_access_moment_object(p_object_name text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.moments as moment
    where moment.storage_path = p_object_name
      and public.can_view_moment(moment.id)
  );
$$;

revoke all on function public.can_access_moment_object(text)
  from public, anon, authenticated;
grant execute on function public.can_access_moment_object(text)
  to authenticated;

drop policy if exists "Matched users can view active Moment media"
  on storage.objects;
create policy "Eligible users can view authorized Moment media"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'moments'
    and public.can_access_moment_object(name)
  );

create or replace function public.validate_moment_audience(
  p_audience text,
  p_user_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_user_ids uuid[] := coalesce(p_user_ids, '{}'::uuid[]);
  v_unique_user_ids uuid[];
begin
  if v_user_id is null or not public.moment_user_is_eligible(v_user_id) then
    raise exception 'An active VEYRA account is required to manage a Moment.'
      using errcode = '42501';
  end if;

  if p_audience is null
    or p_audience not in ('everyone', 'matches', 'chosen', 'hide_from')
  then
    raise exception 'Choose a valid Moment audience.'
      using errcode = '22023';
  end if;
  if cardinality(v_user_ids) > 100 then
    raise exception 'Choose no more than 100 people for a Moment audience.'
      using errcode = '22023';
  end if;
  if exists (
    select 1
    from unnest(v_user_ids) as selected(user_id)
    where selected.user_id is null
  ) then
    raise exception 'The selected Moment audience is invalid.'
      using errcode = '22023';
  end if;

  select coalesce(
    array_agg(distinct selected.user_id order by selected.user_id),
    '{}'::uuid[]
  )
  into v_unique_user_ids
  from unnest(v_user_ids) as selected(user_id);

  if cardinality(v_user_ids) <> cardinality(v_unique_user_ids) then
    raise exception 'The selected Moment audience contains duplicate people.'
      using errcode = '22023';
  end if;
  if p_audience in ('everyone', 'matches')
    and cardinality(v_unique_user_ids) > 0
  then
    raise exception 'This Moment audience does not accept a people list.'
      using errcode = '22023';
  end if;
  if p_audience = 'chosen' and cardinality(v_unique_user_ids) = 0 then
    raise exception 'Choose at least one person for People I Choose.'
      using errcode = '22023';
  end if;
  if exists (
    select 1
    from unnest(v_unique_user_ids) as selected(user_id)
    where selected.user_id = v_user_id
      or not public.moment_user_is_eligible(selected.user_id)
      or public.moment_users_are_blocked(v_user_id, selected.user_id)
  ) then
    raise exception 'One or more selected people are not eligible.'
      using errcode = '22023';
  end if;
end;
$$;

revoke all on function public.validate_moment_audience(text, uuid[])
  from public, anon, authenticated;

drop function if exists public.create_moment(text, text, text, text);
create or replace function public.create_moment(
  p_storage_path text,
  p_media_type text,
  p_mime_type text,
  p_caption text default '',
  p_audience text default 'matches',
  p_audience_user_ids uuid[] default '{}'::uuid[]
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_extension text;
  v_id uuid;
  v_member_type text;
  v_user_ids uuid[] := coalesce(p_audience_user_ids, '{}'::uuid[]);
begin
  perform public.validate_moment_audience(p_audience, v_user_ids);

  if p_storage_path is null or p_storage_path !~
    ('^' || v_user_id::text ||
      '/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|jpeg|png|webp|heic|heif|mp4|mov|webm|3gp)$')
  then
    raise exception 'The uploaded Moment media path is invalid.'
      using errcode = '22023';
  end if;
  if p_media_type is null
    or p_media_type not in ('image', 'video')
    or p_mime_type is null
  then
    raise exception 'The Moment media type is not supported.'
      using errcode = '22023';
  end if;
  if char_length(coalesce(p_caption, '')) > 500 then
    raise exception 'Moment captions must be 500 characters or fewer.'
      using errcode = '22023';
  end if;

  v_extension := lower(substring(p_storage_path from '\.([^.]+)$'));
  if not (
    (p_media_type = 'image' and (
      (v_extension in ('jpg', 'jpeg') and p_mime_type = 'image/jpeg')
      or (v_extension = 'png' and p_mime_type = 'image/png')
      or (v_extension = 'webp' and p_mime_type = 'image/webp')
      or (v_extension = 'heic' and p_mime_type = 'image/heic')
      or (v_extension = 'heif' and p_mime_type = 'image/heif')
    ))
    or
    (p_media_type = 'video' and (
      (v_extension = 'mp4' and p_mime_type = 'video/mp4')
      or (v_extension = 'mov' and p_mime_type = 'video/quicktime')
      or (v_extension = 'webm' and p_mime_type = 'video/webm')
      or (v_extension = '3gp' and p_mime_type = 'video/3gpp')
    ))
  ) then
    raise exception 'The Moment media type is not supported.'
      using errcode = '22023';
  end if;
  if not exists (
    select 1
    from storage.objects
    where bucket_id = 'moments'
      and name = p_storage_path
  ) then
    raise exception 'The uploaded Moment media could not be found.'
      using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext(v_user_id::text));
  if (
    select count(*)
    from public.moments
    where author_id = v_user_id
      and expires_at > now()
  ) >= 20 then
    raise exception 'You can share up to 20 Moments in a 24-hour period.'
      using errcode = '22023';
  end if;

  insert into public.moments (
    author_id,
    storage_path,
    media_type,
    mime_type,
    caption,
    audience
  )
  values (
    v_user_id,
    p_storage_path,
    p_media_type,
    p_mime_type,
    btrim(coalesce(p_caption, '')),
    p_audience
  )
  returning id into v_id;

  if p_audience in ('chosen', 'hide_from') then
    v_member_type := case
      when p_audience = 'chosen' then 'include'
      else 'exclude'
    end;
    insert into public.moment_audience_members (
      moment_id,
      user_id,
      member_type
    )
    select v_id, selected.user_id, v_member_type
    from unnest(v_user_ids) as selected(user_id);
  end if;

  return v_id;
end;
$$;

revoke all on function public.create_moment(
  text, text, text, text, text, uuid[]
) from public, anon, authenticated;
grant execute on function public.create_moment(
  text, text, text, text, text, uuid[]
) to authenticated;

create or replace function public.set_moment_audience(
  p_moment_id uuid,
  p_audience text,
  p_audience_user_ids uuid[] default '{}'::uuid[]
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_member_type text;
  v_user_ids uuid[] := coalesce(p_audience_user_ids, '{}'::uuid[]);
begin
  perform public.validate_moment_audience(p_audience, v_user_ids);

  perform 1
  from public.moments as moment
  where moment.id = p_moment_id
    and moment.author_id = v_user_id
    and moment.expires_at > now()
  for update;
  if not found then
    raise exception 'This Moment is no longer available to update.'
      using errcode = 'P0002';
  end if;

  update public.moments
  set audience = p_audience
  where id = p_moment_id
    and author_id = v_user_id;

  delete from public.moment_audience_members
  where moment_id = p_moment_id;

  if p_audience in ('chosen', 'hide_from') then
    v_member_type := case
      when p_audience = 'chosen' then 'include'
      else 'exclude'
    end;
    insert into public.moment_audience_members (
      moment_id,
      user_id,
      member_type
    )
    select p_moment_id, selected.user_id, v_member_type
    from unnest(v_user_ids) as selected(user_id);
  end if;
end;
$$;

revoke all on function public.set_moment_audience(uuid, text, uuid[])
  from public, anon, authenticated;
grant execute on function public.set_moment_audience(uuid, text, uuid[])
  to authenticated;

create or replace function public.search_moment_audience_members(
  p_query text,
  p_limit integer default 30
)
returns table (user_id uuid, display_name text)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_query text := btrim(coalesce(p_query, ''));
begin
  if auth.uid() is null or not public.moment_user_is_eligible(auth.uid()) then
    raise exception 'An active VEYRA account is required to search members.'
      using errcode = '42501';
  end if;
  if char_length(v_query) < 2 or char_length(v_query) > 100
    or p_limit is null or p_limit < 1 or p_limit > 50
  then
    raise exception 'Enter a valid search and result limit.'
      using errcode = '22023';
  end if;

  return query
  select
    auth_user.id,
    coalesce(
      nullif(btrim(dating_profile.profile->'profile'->>'nickname'), ''),
      'VEYRA member'
    )
  from auth.users as auth_user
  join public.dating_profiles as dating_profile
    on dating_profile.user_id = auth_user.id
  where auth_user.id <> auth.uid()
    and public.moment_user_is_eligible(auth_user.id)
    and not public.moment_users_are_blocked(auth.uid(), auth_user.id)
    and position(
      lower(v_query) in lower(coalesce(
        nullif(btrim(dating_profile.profile->'profile'->>'nickname'), ''),
        'VEYRA member'
      ))
    ) > 0
  order by lower(
    coalesce(
      nullif(btrim(dating_profile.profile->'profile'->>'nickname'), ''),
      'VEYRA member'
    )
  ), auth_user.id
  limit p_limit;
end;
$$;

revoke all on function public.search_moment_audience_members(text, integer)
  from public, anon, authenticated;
grant execute on function public.search_moment_audience_members(text, integer)
  to authenticated;

create or replace function public.get_moments_feed()
returns table (
  author_id uuid,
  author_name text,
  avatar_path text,
  moment_count integer,
  latest_moment_at timestamptz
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
    max(moment.created_at)
  from public.moments as moment
  left join public.dating_profiles as profile
    on profile.user_id = moment.author_id
  where moment.expires_at > now()
    and public.can_view_moment(moment.id)
  group by moment.author_id, profile.profile
  order by max(moment.created_at) desc;
$$;

revoke all on function public.get_moments_feed()
  from public, anon, authenticated;
grant execute on function public.get_moments_feed()
  to authenticated;

drop function if exists public.get_moments_for_author(uuid);
create function public.get_moments_for_author(p_author_id uuid)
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
  order by moment.created_at asc;
$$;

revoke all on function public.get_moments_for_author(uuid)
  from public, anon, authenticated;
grant execute on function public.get_moments_for_author(uuid)
  to authenticated;

create or replace function public.get_moment_storage_path_for_delete(
  p_moment_id uuid
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_storage_path text;
begin
  select moment.storage_path
  into v_storage_path
  from public.moments as moment
  where moment.id = p_moment_id
    and moment.author_id = auth.uid();

  if v_storage_path is null then
    raise exception 'This Moment is no longer available to delete.'
      using errcode = 'P0002';
  end if;
  return v_storage_path;
end;
$$;

revoke all on function public.get_moment_storage_path_for_delete(uuid)
  from public, anon, authenticated;
grant execute on function public.get_moment_storage_path_for_delete(uuid)
  to authenticated;

create or replace function public.delete_moment_record(
  p_moment_id uuid,
  p_storage_path text
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  delete from public.moments
  where id = p_moment_id
    and author_id = auth.uid()
    and storage_path = p_storage_path;
  return found;
end;
$$;

revoke all on function public.delete_moment_record(uuid, text)
  from public, anon, authenticated;
grant execute on function public.delete_moment_record(uuid, text)
  to authenticated;
