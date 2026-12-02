create table if not exists public.moment_retention_settings (
  singleton boolean primary key default true check (singleton),
  media_grace_period interval not null default interval '30 days'
    check (
      media_grace_period >= interval '1 day'
      and media_grace_period <= interval '365 days'
    ),
  updated_at timestamptz not null default now()
);

insert into public.moment_retention_settings (singleton)
values (true)
on conflict (singleton) do nothing;

alter table public.moment_retention_settings enable row level security;
revoke all on public.moment_retention_settings
  from public, anon, authenticated;
grant all on public.moment_retention_settings to service_role;

create table if not exists public.moment_media_purge_queue (
  id uuid primary key default gen_random_uuid(),
  moment_id uuid not null,
  storage_path text not null unique,
  queued_at timestamptz not null default now()
);

create index if not exists moment_media_purge_queue_queued_idx
  on public.moment_media_purge_queue (queued_at, id);

create index if not exists moment_retention_holds_moment_fk_idx
  on public.moment_retention_holds (moment_id);

alter table public.moment_media_purge_queue enable row level security;
revoke all on public.moment_media_purge_queue
  from public, anon, authenticated;
grant all on public.moment_media_purge_queue to service_role;

delete from public.moment_retention_holds as hold
where hold.released_at is not null
  and not exists (
    select 1
    from public.moments as moment
    where moment.id = hold.moment_id
  );

do $constraint$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.moment_retention_holds'::regclass
      and conname = 'moment_retention_holds_moment_fk'
  ) then
    alter table public.moment_retention_holds
      add constraint moment_retention_holds_moment_fk
      foreign key (moment_id)
      references public.moments (id)
      on delete restrict
      not valid;
  end if;
end
$constraint$;

drop function if exists public.delete_moment_record(uuid, text);
create function public.delete_moment_record(
  p_moment_id uuid,
  p_storage_path text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_moment public.moments%rowtype;
  v_retained boolean;
  v_purge_id uuid;
begin
  select moment.*
  into v_moment
  from public.moments as moment
  where moment.id = p_moment_id
    and moment.author_id = auth.uid()
    and moment.storage_path is not distinct from p_storage_path
  for update;
  if not found then
    raise exception 'This Moment is no longer available to delete.'
      using errcode = 'P0002';
  end if;

  select exists (
    select 1
    from public.moment_retention_holds as hold
    where hold.moment_id = p_moment_id
      and hold.released_at is null
  )
  into v_retained;

  if v_retained then
    update public.moments
    set deleted_at = coalesce(deleted_at, now())
    where id = p_moment_id;
  else
    delete from public.moment_retention_holds as hold
    where hold.moment_id = p_moment_id
      and hold.released_at is not null;

    if v_moment.storage_path is not null then
      insert into public.moment_media_purge_queue (
        moment_id,
        storage_path
      )
      values (p_moment_id, v_moment.storage_path)
      returning id into v_purge_id;
    end if;

    delete from public.moments
    where id = p_moment_id
      and author_id = auth.uid();
    if not found then
      raise exception 'This Moment could not be deleted.'
        using errcode = 'P0002';
    end if;
  end if;

  return jsonb_build_object(
    'deleted', true,
    'retained', v_retained,
    'purge_id', v_purge_id
  );
end;
$$;

revoke all on function public.delete_moment_record(uuid, text)
  from public, anon, authenticated;
grant execute on function public.delete_moment_record(uuid, text)
  to authenticated;

create or replace function public.queue_expired_moment_media_purges()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_queued_count integer;
  v_moment record;
  v_purge_id uuid;
begin
  for v_moment in
    select moment.id, moment.storage_path
    from public.moments as moment
    cross join public.moment_retention_settings as setting
    where moment.storage_path is not null
      and (
        (
          moment.deleted_at is not null
          and moment.deleted_at <= now() - setting.media_grace_period
        )
        or (
          moment.deleted_at is null
          and moment.expires_at <= now() - setting.media_grace_period
        )
      )
      and not exists (
        select 1
        from public.moment_retention_holds as hold
        where hold.moment_id = moment.id
          and hold.released_at is null
      )
    order by moment.expires_at
    limit 500
    for update of moment skip locked
  loop
    if exists (
      select 1
      from public.moment_retention_holds as hold
      where hold.moment_id = v_moment.id
        and hold.released_at is null
    ) then
      continue;
    end if;

    insert into public.moment_media_purge_queue (
      moment_id,
      storage_path
    )
    values (v_moment.id, v_moment.storage_path)
    on conflict (storage_path) do update
      set moment_id = excluded.moment_id
    returning id into v_purge_id;

    delete from public.moment_retention_holds as hold
    where hold.moment_id = v_moment.id
      and hold.released_at is not null;

    delete from public.moments as moment
    where moment.id = v_moment.id;
    if found then
      v_queued_count := coalesce(v_queued_count, 0) + 1;
    end if;
  end loop;

  return coalesce(v_queued_count, 0);
end;
$$;

revoke all on function public.queue_expired_moment_media_purges()
  from public, anon, authenticated;
grant execute on function public.queue_expired_moment_media_purges()
  to service_role;

create or replace function public.get_pending_moment_media_purges()
returns table (id uuid, storage_path text)
language sql
security definer
set search_path = public, pg_temp
as $$
  select queue.id, queue.storage_path
  from public.moment_media_purge_queue as queue
  order by queue.queued_at, queue.id
  limit 500;
$$;

revoke all on function public.get_pending_moment_media_purges()
  from public, anon, authenticated;
grant execute on function public.get_pending_moment_media_purges()
  to service_role;

create or replace function public.get_expired_moment_paths()
returns table (storage_path text)
language sql
security definer
set search_path = public, pg_temp
as $$
  select null::text
  where false;
$$;

revoke all on function public.get_expired_moment_paths()
  from public, anon, authenticated;
grant execute on function public.get_expired_moment_paths()
  to service_role;

create or replace function public.complete_moment_media_purges(
  p_purge_ids uuid[]
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_completed_count integer;
begin
  if p_purge_ids is null or cardinality(p_purge_ids) > 500 then
    raise exception 'Choose a valid Moment media purge batch.'
      using errcode = '22023';
  end if;

  delete from public.moment_media_purge_queue as queue
  where queue.id = any(p_purge_ids);
  get diagnostics v_completed_count = row_count;
  return v_completed_count;
end;
$$;

revoke all on function public.complete_moment_media_purges(uuid[])
  from public, anon, authenticated;
grant execute on function public.complete_moment_media_purges(uuid[])
  to service_role;

create or replace function public.delete_expired_moments(p_storage_paths text[])
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  return public.queue_expired_moment_media_purges();
end;
$$;

revoke all on function public.delete_expired_moments(text[])
  from public, anon, authenticated;
grant execute on function public.delete_expired_moments(text[])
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
  delete from public.moment_retention_holds as hold
  using public.moments as moment,
    public.moment_retention_settings as setting
  where hold.moment_id = moment.id
    and hold.released_at is not null
    and moment.media_type = 'text'
    and moment.storage_path is null
    and (
      (
        moment.deleted_at is not null
        and moment.deleted_at <= now() - setting.media_grace_period
      )
      or (
        moment.deleted_at is null
        and moment.expires_at <= now() - setting.media_grace_period
      )
    )
    and not exists (
      select 1
      from public.moment_retention_holds as active_hold
      where active_hold.moment_id = moment.id
        and active_hold.released_at is null
    );

  delete from public.moments as moment
  using public.moment_retention_settings as setting
  where moment.media_type = 'text'
    and moment.storage_path is null
    and (
      (
        moment.deleted_at is not null
        and moment.deleted_at <= now() - setting.media_grace_period
      )
      or (
        moment.deleted_at is null
        and moment.expires_at <= now() - setting.media_grace_period
      )
    )
    and not exists (
      select 1
      from public.moment_retention_holds as hold
      where hold.moment_id = moment.id
        and hold.released_at is null
    );
  get diagnostics v_deleted_count = row_count;
  return v_deleted_count;
end;
$$;

revoke all on function public.delete_expired_text_moments()
  from public, anon, authenticated;
grant execute on function public.delete_expired_text_moments()
  to service_role;
