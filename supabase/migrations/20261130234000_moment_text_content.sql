alter table public.moments
  alter column storage_path drop not null,
  alter column mime_type drop not null;

alter table public.moments
  drop constraint if exists moments_media_type_check,
  drop constraint if exists moments_media_content_check,
  add constraint moments_media_type_check
    check (media_type in ('image', 'video', 'text')),
  add constraint moments_media_content_check
    check (
      (
        media_type = 'text'
        and storage_path is null
        and mime_type is null
        and char_length(btrim(caption)) > 0
      )
      or (
        media_type in ('image', 'video')
        and storage_path is not null
        and mime_type is not null
      )
    );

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

  if p_media_type is null
    or p_media_type not in ('image', 'video', 'text')
  then
    raise exception 'The Moment content type is not supported.'
      using errcode = '22023';
  end if;
  if char_length(coalesce(p_caption, '')) > 500 then
    raise exception 'Moment text and captions must be 500 characters or fewer.'
      using errcode = '22023';
  end if;

  if p_media_type = 'text' then
    if p_storage_path is not null or p_mime_type is not null then
      raise exception 'Text Moments cannot include uploaded media.'
        using errcode = '22023';
    end if;
    if nullif(btrim(coalesce(p_caption, '')), '') is null then
      raise exception 'Write some text before sharing your Moment.'
        using errcode = '22023';
    end if;
  else
    if p_storage_path is null or p_storage_path !~
      ('^' || v_user_id::text ||
        '/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|jpeg|png|webp|heic|heif|mp4|mov|webm|3gp)$')
    then
      raise exception 'The uploaded Moment media path is invalid.'
        using errcode = '22023';
    end if;
    if p_mime_type is null then
      raise exception 'The Moment media type is not supported.'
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

create or replace function public.get_moment_for_delete(
  p_moment_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_result jsonb;
begin
  select jsonb_build_object('storage_path', moment.storage_path)
  into v_result
  from public.moments as moment
  where moment.id = p_moment_id
    and moment.author_id = auth.uid();

  if not found then
    raise exception 'This Moment is no longer available to delete.'
      using errcode = 'P0002';
  end if;
  return v_result;
end;
$$;

revoke all on function public.get_moment_for_delete(uuid)
  from public, anon, authenticated;
grant execute on function public.get_moment_for_delete(uuid)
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
    and storage_path is not distinct from p_storage_path;
  return found;
end;
$$;

revoke all on function public.delete_moment_record(uuid, text)
  from public, anon, authenticated;
grant execute on function public.delete_moment_record(uuid, text)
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
    and moment.storage_path is not null
  order by moment.expires_at
  limit 500;
$$;

revoke all on function public.get_expired_moment_paths()
  from public, anon, authenticated;
grant execute on function public.get_expired_moment_paths()
  to service_role;

create or replace function public.delete_expired_text_moments()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_deleted_count integer;
begin
  delete from public.moments
  where media_type = 'text'
    and storage_path is null
    and expires_at <= now();
  get diagnostics v_deleted_count = row_count;
  return v_deleted_count;
end;
$$;

revoke all on function public.delete_expired_text_moments()
  from public, anon, authenticated;
grant execute on function public.delete_expired_text_moments()
  to service_role;
