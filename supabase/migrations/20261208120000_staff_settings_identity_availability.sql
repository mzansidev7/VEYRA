alter table public.staff_members
  add column if not exists department text not null default 'General',
  add column if not exists availability text not null default 'available'
    check (availability in ('available', 'busy', 'away', 'offline')),
  add column if not exists availability_updated_at timestamptz;

alter table public.staff_auth_sessions
  alter column first_seen_at type timestamptz
    using first_seen_at::text::timestamptz,
  alter column last_seen_at type timestamptz
    using last_seen_at::text::timestamptz,
  alter column signed_out_at type timestamptz
    using signed_out_at::text::timestamptz,
  alter column revoked_at type timestamptz
    using revoked_at::text::timestamptz;

create or replace function public.get_my_staff_profile()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'staff_id', member.id,
    'user_id', member.user_id,
    'full_name', member.full_name,
    'email', member.email,
    'status', member.status,
    'department', member.department,
    'availability', member.availability,
    'availability_updated_at', member.availability_updated_at,
    'last_login_at', (
      select auth_user.last_sign_in_at
      from auth.users as auth_user
      where auth_user.id = member.user_id
    ),
    'profile_photo_path', member.profile_photo_path,
    'roles', coalesce((
      select jsonb_agg(
        jsonb_build_object('code', role.code, 'name', role.name)
        order by role.name
      )
      from public.staff_role_assignments as assignment
      join public.staff_roles as role
        on role.code = assignment.role_code
      where assignment.staff_member_id = member.id
        and assignment.revoked_at is null
    ), '[]'::jsonb),
    'permissions', coalesce((
      select jsonb_agg(
        jsonb_build_object('code', permission.code, 'description', permission.description)
        order by permission.code
      )
      from public.staff_role_assignments as assignment
      join public.staff_role_permissions as role_permission
        on role_permission.role_code = assignment.role_code
      join public.staff_permissions as permission
        on permission.code = role_permission.permission_code
      where assignment.staff_member_id = member.id
        and assignment.revoked_at is null
    ), '[]'::jsonb)
  )
  from public.staff_members as member
  where member.user_id = (select auth.uid())
    and member.status = 'active'
    and public.staff_has_permission('dashboard.view')
  limit 1;
$$;

create or replace function public.update_my_staff_availability(
  p_availability text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_staff_id uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication is required.'
      using errcode = '42501';
  end if;
  if p_availability not in ('available', 'busy', 'away', 'offline') then
    raise exception 'Choose a valid staff availability.'
      using errcode = '22023';
  end if;
  select member.id
  into v_staff_id
  from public.staff_members as member
  where member.user_id = v_user_id
    and member.status = 'active'
    and public.staff_has_permission('dashboard.view')
  for update;
  if not found then
    raise exception 'Active staff access is required.'
      using errcode = '42501';
  end if;

  update public.staff_members
  set availability = p_availability,
      availability_updated_at = now(),
      updated_at = now()
  where id = v_staff_id;

  insert into public.staff_audit_logs (
    actor_staff_member_id,
    actor_user_id,
    action,
    details
  )
  values (
    v_staff_id,
    v_user_id,
    'staff.availability.updated',
    jsonb_build_object('availability', p_availability)
  );
end;
$$;

revoke all on function public.get_my_staff_profile() from public, anon;
revoke all on function public.update_my_staff_availability(text) from public, anon;
grant execute on function public.get_my_staff_profile() to authenticated;
grant execute on function public.update_my_staff_availability(text) to authenticated;
