create table if not exists public.staff_auth_sessions (
  id uuid primary key default gen_random_uuid(),
  staff_member_id uuid not null references public.staff_members(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  auth_session_id uuid not null unique,
  client_type text not null check (client_type in ('mobile_app', 'support_portal')),
  device_label text not null check (char_length(device_label) between 1 and 160),
  first_seen_at timestamptz not null,
  last_seen_at timestamptz not null default now(),
  signed_out_at timestamptz,
  revoked_at timestamptz
);

create index if not exists staff_auth_sessions_user_last_seen_idx
  on public.staff_auth_sessions (user_id, last_seen_at desc);

alter table public.staff_auth_sessions enable row level security;
revoke all on public.staff_auth_sessions from public, anon, authenticated;
grant all on public.staff_auth_sessions to service_role;

create or replace function public.staff_has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select auth.jwt() ->> 'aal') = 'aal2', false)
    and exists (
      select 1
      from public.staff_members as member
      join public.staff_role_assignments as assignment
        on assignment.staff_member_id = member.id
        and assignment.revoked_at is null
      join public.staff_role_permissions as role_permission
        on role_permission.role_code = assignment.role_code
      where member.user_id = (select auth.uid())
        and member.status = 'active'
        and role_permission.permission_code = p_permission
    );
$$;

create or replace function public.staff_has_role(p_role text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select auth.jwt() ->> 'aal') = 'aal2', false)
    and exists (
      select 1
      from public.staff_members as member
      join public.staff_role_assignments as assignment
        on assignment.staff_member_id = member.id
        and assignment.revoked_at is null
      where member.user_id = (select auth.uid())
        and member.status = 'active'
        and assignment.role_code = p_role
    );
$$;

create or replace function public.get_my_staff_security_status()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.staff_members as member
    where member.user_id = (select auth.uid())
      and member.status = 'active'
  );
$$;

create or replace function public.get_my_app_route()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when (select auth.uid()) is null then 'restricted'
    when exists (
      select 1
      from public.staff_members as member
      where member.user_id = (select auth.uid())
    ) then case
      when exists (
        select 1
        from public.staff_members as member
        join public.staff_role_assignments as assignment
          on assignment.staff_member_id = member.id
          and assignment.revoked_at is null
        join public.staff_role_permissions as role_permission
          on role_permission.role_code = assignment.role_code
          and role_permission.permission_code = 'dashboard.view'
        where member.user_id = (select auth.uid())
          and member.status = 'active'
      ) then 'staff'
      else 'restricted'
    end
    else 'member'
  end;
$$;

create or replace function public.record_my_staff_auth_session(
  p_client_type text,
  p_device_label text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  current_staff_id uuid;
  current_session_id uuid;
  session_issued_at bigint;
  inserted_session_id uuid;
  v_now timestamptz := now();
begin
  if current_user_id is null
    or coalesce((select auth.jwt() ->> 'aal') = 'aal2', false) is not true
  then
    raise exception 'Staff multi-factor authentication is required.'
      using errcode = '42501';
  end if;

  if p_client_type not in ('mobile_app', 'support_portal')
    or p_device_label is null
    or char_length(btrim(p_device_label)) < 1
    or char_length(p_device_label) > 160
    or p_device_label ~ '[[:cntrl:]]'
  then
    raise exception 'A valid device description is required.'
      using errcode = '22023';
  end if;

  select member.id
  into current_staff_id
  from public.staff_members as member
  where member.user_id = current_user_id
    and member.status = 'active';
  if current_staff_id is null then
    raise exception 'Active staff membership is required.'
      using errcode = '42501';
  end if;

  current_session_id := nullif(
    (select auth.jwt()) ->> 'session_id',
    ''
  )::uuid;
  session_issued_at := nullif(
    (select auth.jwt()) ->> 'iat',
    ''
  )::bigint;
  if current_session_id is null or session_issued_at is null then
    raise exception 'A valid authentication session is required.'
      using errcode = '42501';
  end if;

  insert into public.staff_auth_sessions (
    staff_member_id,
    user_id,
    auth_session_id,
    client_type,
    device_label,
    first_seen_at,
    last_seen_at
  )
  values (
    current_staff_id,
    current_user_id,
    current_session_id,
    p_client_type,
    btrim(p_device_label),
    to_timestamp(session_issued_at),
    v_now
  )
  on conflict (auth_session_id) do nothing
  returning id into inserted_session_id;

  if inserted_session_id is null then
    update public.staff_auth_sessions
    set last_seen_at = v_now
    where auth_session_id = current_session_id
      and user_id = current_user_id
      and signed_out_at is null
      and revoked_at is null;
    if not found then
      raise exception 'The authentication session is no longer active.'
        using errcode = '42501';
    end if;
  else
    insert into public.staff_audit_logs (
      actor_staff_member_id,
      actor_user_id,
      auth_session_id,
      action,
      created_at
    )
    values (
      current_staff_id,
      current_user_id,
      current_session_id,
      'staff.login.succeeded',
      to_timestamp(session_issued_at)
    )
    on conflict do nothing;
  end if;
end;
$$;

create or replace function public.get_my_staff_auth_sessions()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  current_session_id uuid := nullif(
    (select auth.jwt()) ->> 'session_id',
    ''
  )::uuid;
begin
  if not public.staff_has_permission('dashboard.view') then
    raise exception 'Active staff access with multi-factor authentication is required.'
      using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'session_id', session.auth_session_id,
        'client_type', session.client_type,
        'device_label', session.device_label,
        'first_seen_at', session.first_seen_at,
        'last_seen_at', session.last_seen_at,
        'is_current', session.auth_session_id = current_session_id,
        'is_revoked', session.revoked_at is not null,
        'is_signed_out', session.signed_out_at is not null
      )
      order by session.last_seen_at desc
    )
    from public.staff_auth_sessions as session
    where session.user_id = (select auth.uid())
      and session.last_seen_at >= now() - interval '30 days'
  ), '[]'::jsonb);
end;
$$;

create or replace function public.get_my_staff_security_history(
  p_limit integer default 30
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.staff_has_permission('dashboard.view') then
    raise exception 'Active staff access with multi-factor authentication is required.'
      using errcode = '42501';
  end if;

  if p_limit is null or p_limit < 1 or p_limit > 50 then
    raise exception 'The security history limit must be between 1 and 50.'
      using errcode = '22023';
  end if;

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'action', event.action,
        'created_at', event.created_at
      )
      order by event.created_at desc
    )
    from (
      select audit.action, audit.created_at
      from public.staff_audit_logs as audit
      where audit.actor_user_id = (select auth.uid())
        and audit.action in (
          'staff.login.succeeded',
          'staff.logout',
          'staff.password.changed',
          'staff.mfa.enrolled',
          'staff.mfa.challenge.succeeded',
          'staff.sessions.signed_out_others'
        )
      order by audit.created_at desc
      limit p_limit
    ) as event
  ), '[]'::jsonb);
end;
$$;

create or replace function public.record_my_staff_security_event(p_action text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  current_staff_id uuid;
  current_session_id uuid;
begin
  if current_user_id is null
    or not public.staff_has_permission('dashboard.view')
  then
    raise exception 'Active staff access with multi-factor authentication is required.'
      using errcode = '42501';
  end if;

  if p_action not in (
    'staff.mfa.enrolled',
    'staff.mfa.challenge.succeeded',
    'staff.sessions.signed_out_others'
  ) then
    raise exception 'Unsupported staff security event.'
      using errcode = '22023';
  end if;

  select member.id
  into current_staff_id
  from public.staff_members as member
  where member.user_id = current_user_id
    and member.status = 'active';

  current_session_id := nullif(
    (select auth.jwt()) ->> 'session_id',
    ''
  )::uuid;
  if current_session_id is null then
    raise exception 'A valid authentication session is required.'
      using errcode = '42501';
  end if;

  if p_action = 'staff.sessions.signed_out_others' then
    update public.staff_auth_sessions
    set revoked_at = now()
    where user_id = current_user_id
      and auth_session_id <> current_session_id
      and revoked_at is null
      and signed_out_at is null;
  end if;

  insert into public.staff_audit_logs (
    actor_staff_member_id,
    actor_user_id,
    auth_session_id,
    action
  )
  values (
    current_staff_id,
    current_user_id,
    current_session_id,
    p_action
  );
end;
$$;

create or replace function public.record_staff_auth_event(p_action text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_staff_id uuid;
  current_session_id uuid;
  session_issued_at bigint;
begin
  if p_action not in (
    'staff.login.succeeded',
    'staff.logout'
  ) then
    raise exception 'Unsupported staff authentication event.';
  end if;

  if not public.staff_has_permission('dashboard.view') then
    raise exception 'Active staff access with multi-factor authentication is required.'
      using errcode = '42501';
  end if;

  select member.id
  into current_staff_id
  from public.staff_members as member
  where member.user_id = (select auth.uid())
    and member.status = 'active';
  if current_staff_id is null then
    raise exception 'Active staff membership is required.';
  end if;

  current_session_id := nullif(
    (select auth.jwt()) ->> 'session_id',
    ''
  )::uuid;
  session_issued_at := nullif(
    (select auth.jwt()) ->> 'iat',
    ''
  )::bigint;
  if current_session_id is null then
    raise exception 'A valid authentication session is required.';
  end if;
  if p_action = 'staff.login.succeeded'
    and (
      session_issued_at is null
      or abs(extract(epoch from now())::bigint - session_issued_at) > 300
    )
  then
    raise exception 'The authentication session is not recent enough.';
  end if;

  insert into public.staff_audit_logs (
    actor_staff_member_id,
    actor_user_id,
    auth_session_id,
    action
  )
  values (
    current_staff_id,
    (select auth.uid()),
    current_session_id,
    p_action
  )
  on conflict do nothing;

  if p_action = 'staff.logout' then
    update public.staff_auth_sessions
    set signed_out_at = now()
    where auth_session_id = current_session_id
      and user_id = (select auth.uid())
      and signed_out_at is null;
  end if;
end;
$$;

revoke all on function public.staff_has_permission(text) from public, anon;
revoke all on function public.staff_has_role(text) from public, anon;
revoke all on function public.get_my_staff_security_status() from public, anon;
revoke all on function public.get_my_app_route() from public, anon;
revoke all on function public.record_my_staff_auth_session(text, text) from public, anon;
revoke all on function public.get_my_staff_auth_sessions() from public, anon;
revoke all on function public.get_my_staff_security_history(integer) from public, anon;
revoke all on function public.record_my_staff_security_event(text) from public, anon;
revoke all on function public.record_staff_auth_event(text) from public, anon;

grant execute on function public.staff_has_permission(text) to authenticated;
grant execute on function public.staff_has_role(text) to authenticated;
grant execute on function public.get_my_staff_security_status() to authenticated;
grant execute on function public.get_my_app_route() to authenticated;
grant execute on function public.record_my_staff_auth_session(text, text) to authenticated;
grant execute on function public.get_my_staff_auth_sessions() to authenticated;
grant execute on function public.get_my_staff_security_history(integer) to authenticated;
grant execute on function public.record_my_staff_security_event(text) to authenticated;
grant execute on function public.record_staff_auth_event(text) to authenticated;
