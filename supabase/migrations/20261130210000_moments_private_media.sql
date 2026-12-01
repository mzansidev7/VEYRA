insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'moments',
  'moments',
  false,
  26214400,
  array[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/heic',
    'image/heif',
    'video/mp4',
    'video/quicktime',
    'video/webm',
    'video/3gpp'
  ]
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.moments (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users (id) on delete cascade,
  storage_path text not null unique,
  media_type text not null check (media_type in ('image', 'video')),
  mime_type text not null,
  caption text not null default '' check (char_length(caption) <= 500),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  check (expires_at = created_at + interval '24 hours')
);

create index if not exists moments_author_expiration_idx
  on public.moments (author_id, expires_at, created_at desc);
create index if not exists moments_expiration_idx
  on public.moments (expires_at);

alter table public.moments enable row level security;
revoke all on public.moments from public, anon, authenticated;
grant all on public.moments to service_role;

create or replace function public.can_view_moments_from(p_author_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
    and p_author_id is not null
    and (
      p_author_id = auth.uid()
      or exists (
        select 1
        from public.matches as match
        where match.status = 'active'
          and (
            (match.user_one_id = auth.uid()
              and match.user_two_id = p_author_id)
            or
            (match.user_two_id = auth.uid()
              and match.user_one_id = p_author_id)
          )
      )
    )
    and (
      p_author_id = auth.uid()
      or not exists (
        select 1
        from public.blocked_users as blocked
        where (blocked.blocker_id = auth.uid()::text
          and blocked.blocked_id = p_author_id::text)
           or (blocked.blocker_id = p_author_id::text
          and blocked.blocked_id = auth.uid()::text)
      )
    );
$$;

revoke all on function public.can_view_moments_from(uuid)
  from public, anon, authenticated;
grant execute on function public.can_view_moments_from(uuid)
  to authenticated;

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
      and moment.expires_at > now()
      and public.can_view_moments_from(moment.author_id)
  );
$$;

revoke all on function public.can_access_moment_object(text)
  from public, anon, authenticated;
grant execute on function public.can_access_moment_object(text)
  to authenticated;

create or replace function public.can_delete_unregistered_moment_object(
  p_object_name text
)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
    and (storage.foldername(p_object_name))[1] = auth.uid()::text
    and not exists (
      select 1
      from public.moments as moment
      where moment.storage_path = p_object_name
    );
$$;

revoke all on function public.can_delete_unregistered_moment_object(text)
  from public, anon, authenticated;
grant execute on function public.can_delete_unregistered_moment_object(text)
  to authenticated;

drop policy if exists "Matched users can view active Moment media"
  on storage.objects;
create policy "Matched users can view active Moment media"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'moments'
    and public.can_access_moment_object(name)
  );

drop policy if exists "Users can upload their own Moment media"
  on storage.objects;
create policy "Users can upload their own Moment media"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'moments'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Users can remove unpublished Moment media"
  on storage.objects;
create policy "Users can remove unpublished Moment media"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'moments'
    and public.can_delete_unregistered_moment_object(name)
  );

create or replace function public.create_moment(
  p_storage_path text,
  p_media_type text,
  p_mime_type text,
  p_caption text default ''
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
begin
  if v_user_id is null then
    raise exception 'Sign in to share a Moment.';
  end if;
  if p_storage_path is null or p_storage_path !~
    ('^' || v_user_id::text ||
      '/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|jpeg|png|webp|heic|heif|mp4|mov|webm|3gp)$')
  then
    raise exception 'The uploaded Moment media path is invalid.';
  end if;
  if p_media_type is null
    or p_media_type not in ('image', 'video')
    or p_mime_type is null
  then
    raise exception 'The Moment media type is not supported.';
  end if;
  if char_length(coalesce(p_caption, '')) > 500 then
    raise exception 'Moment captions must be 500 characters or fewer.';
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
    raise exception 'The Moment media type is not supported.';
  end if;
  if not exists (
    select 1
    from storage.objects
    where bucket_id = 'moments'
      and name = p_storage_path
  ) then
    raise exception 'The uploaded Moment media could not be found.';
  end if;

  perform pg_advisory_xact_lock(hashtext(v_user_id::text));
  if (
    select count(*)
    from public.moments
    where author_id = v_user_id
      and expires_at > now()
  ) >= 20 then
    raise exception 'You can share up to 20 Moments in a 24-hour period.';
  end if;

  insert into public.moments (
    author_id,
    storage_path,
    media_type,
    mime_type,
    caption
  )
  values (
    v_user_id,
    p_storage_path,
    p_media_type,
    p_mime_type,
    btrim(coalesce(p_caption, ''))
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.create_moment(text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.create_moment(text, text, text, text)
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
      case when moment.author_id = auth.uid() then 'You' else 'A match' end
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
    and public.can_view_moments_from(moment.author_id)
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
  expires_at timestamptz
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
      case when moment.author_id = auth.uid() then 'You' else 'A match' end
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
    moment.expires_at
  from public.moments as moment
  left join public.dating_profiles as profile
    on profile.user_id = moment.author_id
  where moment.author_id = p_author_id
    and moment.expires_at > now()
    and public.can_view_moments_from(moment.author_id)
  order by moment.created_at asc;
$$;

revoke all on function public.get_moments_for_author(uuid)
  from public, anon, authenticated;
grant execute on function public.get_moments_for_author(uuid)
  to authenticated;

create or replace function public.get_expired_moment_paths()
returns table (storage_path text)
language sql
security definer
set search_path = public, pg_temp
as $$
  select moment.storage_path
  from public.moments as moment
  where moment.expires_at <= now()
  order by moment.expires_at
  limit 500;
$$;

revoke all on function public.get_expired_moment_paths()
  from public, anon, authenticated;
grant execute on function public.get_expired_moment_paths()
  to service_role;

create or replace function public.delete_expired_moments(p_storage_paths text[])
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_deleted_count integer;
begin
  delete from public.moments
  where storage_path = any(coalesce(p_storage_paths, array[]::text[]))
    and expires_at <= now();
  get diagnostics v_deleted_count = row_count;
  return v_deleted_count;
end;
$$;

revoke all on function public.delete_expired_moments(text[])
  from public, anon, authenticated;
grant execute on function public.delete_expired_moments(text[])
  to service_role;
