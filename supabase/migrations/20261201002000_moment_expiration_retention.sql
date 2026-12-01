alter table public.moments
  add column if not exists deleted_at timestamptz;

create table if not exists public.moment_retention_holds (
  id uuid primary key default gen_random_uuid(),
  moment_id uuid not null,
  hold_type text not null check (hold_type in ('safety', 'legal')),
  report_id uuid references public.user_reports (id) on delete restrict,
  reason text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  released_by uuid references auth.users (id) on delete set null,
  released_at timestamptz,
  constraint moment_retention_holds_source_check check (
    (hold_type = 'safety' and report_id is not null and reason is null)
    or (
      hold_type = 'legal'
      and report_id is null
      and char_length(btrim(coalesce(reason, ''))) between 1 and 2000
    )
  ),
  constraint moment_retention_holds_release_check check (
    released_at is not null or released_by is null
  )
);

create index if not exists moment_retention_holds_active_moment_idx
  on public.moment_retention_holds (moment_id)
  where released_at is null;
create unique index if not exists moment_retention_holds_active_safety_uidx
  on public.moment_retention_holds (moment_id, report_id)
  where hold_type = 'safety' and released_at is null;

alter table public.moment_retention_holds enable row level security;
revoke all on public.moment_retention_holds from public, anon, authenticated;
grant all on public.moment_retention_holds to service_role;

create or replace function public.account_has_active_moment_retention_holds(
  p_user_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.moments as moment
    join public.moment_retention_holds as hold
      on hold.moment_id = moment.id
    where moment.author_id = p_user_id
      and hold.released_at is null
  );
$$;

revoke all on function public.account_has_active_moment_retention_holds(uuid)
  from public, anon, authenticated;
grant execute on function public.account_has_active_moment_retention_holds(uuid)
  to service_role;

create or replace function public.prevent_held_moment_deletion()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if exists (
    select 1
    from public.moment_retention_holds as hold
    where hold.moment_id = old.id
      and hold.released_at is null
  ) then
    raise exception 'This Moment is preserved under an active retention hold.'
      using errcode = '55000';
  end if;
  return old;
end;
$$;

revoke all on function public.prevent_held_moment_deletion()
  from public, anon, authenticated;

drop trigger if exists moments_prevent_held_deletion on public.moments;
create trigger moments_prevent_held_deletion
  before delete on public.moments
  for each row
  execute function public.prevent_held_moment_deletion();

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
        and moment.deleted_at is null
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

create or replace function public.sync_moment_safety_retention_holds()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.content_type <> 'member' then
    return new;
  end if;

  if new.status in ('pending', 'in_review') then
    insert into public.moment_retention_holds (
      moment_id,
      hold_type,
      report_id,
      created_by
    )
    select
      moment.id,
      'safety',
      new.id,
      new.reporter_id
    from public.moments as moment
    where moment.author_id = new.reported_user_id
    on conflict (moment_id, report_id)
      where hold_type = 'safety' and released_at is null
      do nothing;
  else
    update public.moment_retention_holds
    set released_at = now(),
        released_by = coalesce(auth.uid(), new.reporter_id)
    where report_id = new.id
      and hold_type = 'safety'
      and released_at is null;
  end if;

  return new;
end;
$$;

revoke all on function public.sync_moment_safety_retention_holds()
  from public, anon, authenticated;

drop trigger if exists user_reports_sync_moment_retention_holds
  on public.user_reports;
create trigger user_reports_sync_moment_retention_holds
  after insert or update of status on public.user_reports
  for each row
  execute function public.sync_moment_safety_retention_holds();

create or replace function public.hold_new_moments_for_active_reports()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.moment_retention_holds (
    moment_id,
    hold_type,
    report_id,
    created_by
  )
  select
    new.id,
    'safety',
    report.id,
    report.reporter_id
  from public.user_reports as report
  where report.reported_user_id = new.author_id
    and report.content_type = 'member'
    and report.status in ('pending', 'in_review')
  on conflict (moment_id, report_id)
    where hold_type = 'safety' and released_at is null
    do nothing;
  return new;
end;
$$;

revoke all on function public.hold_new_moments_for_active_reports()
  from public, anon, authenticated;

drop trigger if exists moments_hold_for_active_reports on public.moments;
create trigger moments_hold_for_active_reports
  after insert on public.moments
  for each row
  execute function public.hold_new_moments_for_active_reports();

insert into public.moment_retention_holds (
  moment_id,
  hold_type,
  report_id,
  created_by
)
select moment.id, 'safety', report.id, report.reporter_id
from public.moments as moment
join public.user_reports as report
  on report.reported_user_id = moment.author_id
where report.content_type = 'member'
  and report.status in ('pending', 'in_review')
on conflict (moment_id, report_id)
  where hold_type = 'safety' and released_at is null
  do nothing;

create or replace function public.hold_moment_for_legal_retention(
  p_moment_id uuid,
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_hold_id uuid;
begin
  if v_user_id is null
    or not public.staff_has_permission('moderation.manage')
  then
    raise exception 'Moderation management permission is required.'
      using errcode = '42501';
  end if;
  if p_moment_id is null
    or char_length(btrim(coalesce(p_reason, ''))) not between 1 and 2000
  then
    raise exception 'Provide a valid Moment and legal retention reason.'
      using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.moments where id = p_moment_id
  ) then
    raise exception 'This Moment is no longer available for retention.'
      using errcode = 'P0002';
  end if;

  insert into public.moment_retention_holds (
    moment_id,
    hold_type,
    reason,
    created_by
  )
  values (
    p_moment_id,
    'legal',
    btrim(p_reason),
    v_user_id
  )
  returning id into v_hold_id;
  return v_hold_id;
end;
$$;

revoke all on function public.hold_moment_for_legal_retention(uuid, text)
  from public, anon, authenticated;
grant execute on function public.hold_moment_for_legal_retention(uuid, text)
  to authenticated;

create or replace function public.release_moment_legal_retention(
  p_hold_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null
    or not public.staff_has_permission('moderation.manage')
  then
    raise exception 'Moderation management permission is required.'
      using errcode = '42501';
  end if;

  update public.moment_retention_holds
  set released_at = now(),
      released_by = v_user_id
  where id = p_hold_id
    and hold_type = 'legal'
    and released_at is null;
  if not found then
    raise exception 'This active legal retention hold was not found.'
      using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.release_moment_legal_retention(uuid)
  from public, anon, authenticated;
grant execute on function public.release_moment_legal_retention(uuid)
  to authenticated;

create or replace function public.get_moment_for_delete(p_moment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_result jsonb;
begin
  select jsonb_build_object(
    'storage_path', moment.storage_path,
    'retained', exists (
      select 1
      from public.moment_retention_holds as hold
      where hold.moment_id = moment.id
        and hold.released_at is null
    )
  )
  into v_result
  from public.moments as moment
  where moment.id = p_moment_id
    and moment.author_id = auth.uid()
    and moment.deleted_at is null
  for update;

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
  if exists (
    select 1
    from public.moment_retention_holds as hold
    where hold.moment_id = p_moment_id
      and hold.released_at is null
  ) then
    update public.moments
    set deleted_at = coalesce(deleted_at, now())
    where id = p_moment_id
      and author_id = auth.uid()
      and storage_path is not distinct from p_storage_path;
    return found;
  end if;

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
    and not exists (
      select 1
      from public.moment_retention_holds as hold
      where hold.moment_id = moment.id
        and hold.released_at is null
    )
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
  delete from public.moments as moment
  where moment.storage_path = any(coalesce(p_storage_paths, array[]::text[]))
    and moment.expires_at <= now()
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
  delete from public.moments as moment
  where moment.media_type = 'text'
    and moment.storage_path is null
    and moment.expires_at <= now()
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

create extension if not exists pg_cron with schema pg_catalog;
create schema if not exists extensions;
create extension if not exists pg_net with schema extensions;

create or replace function public.schedule_moment_expiration_cleanup()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
  v_job_id bigint;
  v_job_command text;
begin
  if to_regclass('vault.decrypted_secrets') is null then
    raise exception 'Supabase Vault must be enabled before scheduling Moment cleanup.'
      using errcode = '55000';
  end if;

  execute
    'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1'
    into v_url
    using 'moments_cleanup_url';
  execute
    'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1'
    into v_secret
    using 'moments_cleanup_secret';
  if nullif(v_url, '') is null or nullif(v_secret, '') is null then
    raise exception 'Add moments_cleanup_url and moments_cleanup_secret to Supabase Vault.'
      using errcode = '55000';
  end if;

  v_job_command := $job$
    select net.http_post(
      url := (
        select decrypted_secret
        from vault.decrypted_secrets
        where name = 'moments_cleanup_url'
        limit 1
      ),
      body := '{}'::jsonb,
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-moment-cleanup-secret', (
          select decrypted_secret
          from vault.decrypted_secrets
          where name = 'moments_cleanup_secret'
          limit 1
        )
      ),
      timeout_milliseconds := 30000
    );
  $job$;

  select jobid into v_job_id
  from cron.job
  where jobname = 'veyra-moment-expiration-cleanup';
  if v_job_id is not null then
    perform cron.unschedule(v_job_id);
  end if;

  perform cron.schedule(
    'veyra-moment-expiration-cleanup',
    '*/15 * * * *',
    v_job_command
  );
  return true;
end;
$$;

revoke all on function public.schedule_moment_expiration_cleanup()
  from public, anon, authenticated;
grant execute on function public.schedule_moment_expiration_cleanup()
  to service_role;

do $schedule$
declare
  v_url text;
  v_secret text;
begin
  if to_regclass('vault.decrypted_secrets') is null then
    raise notice 'Moment cleanup is not scheduled: configure Supabase Vault and call public.schedule_moment_expiration_cleanup().';
    return;
  end if;

  execute
    'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1'
    into v_url
    using 'moments_cleanup_url';
  execute
    'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1'
    into v_secret
    using 'moments_cleanup_secret';
  if nullif(v_url, '') is null or nullif(v_secret, '') is null then
    raise notice 'Moment cleanup is not scheduled: configure moments_cleanup_url and moments_cleanup_secret in Supabase Vault, then call public.schedule_moment_expiration_cleanup().';
    return;
  end if;

  perform public.schedule_moment_expiration_cleanup();
end
$schedule$;
