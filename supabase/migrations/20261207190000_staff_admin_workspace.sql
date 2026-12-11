create or replace function public.get_staff_management_data(
  p_page integer default 1,
  p_page_size integer default 25,
  p_search text default null,
  p_status text default 'all'
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if (select auth.uid()) is null
    or not public.staff_has_permission('staff.manage')
  then
    raise exception 'Staff management access is required.'
      using errcode = '42501';
  end if;

  if p_page is null or p_page < 1
    or p_page_size is null or p_page_size < 1 or p_page_size > 100
    or p_search is not null and char_length(btrim(p_search)) > 100
    or p_status not in ('all', 'invited', 'active', 'suspended', 'disabled')
  then
    raise exception 'Choose valid staff filters and pagination values.'
      using errcode = '22023';
  end if;

  with staff_rows as materialized (
    select
      member.id,
      member.user_id,
      member.full_name,
      member.email,
      member.status,
      member.created_at,
      member.invited_at,
      member.activated_at,
      coalesce(
        jsonb_agg(
          jsonb_build_object('code', role.code, 'name', role.name)
          order by role.name
        ) filter (where role.code is not null),
        '[]'::jsonb
      ) as roles
    from public.staff_members as member
    left join public.staff_role_assignments as assignment
      on assignment.staff_member_id = member.id
      and assignment.revoked_at is null
    left join public.staff_roles as role
      on role.code = assignment.role_code
    where p_status = 'all' or member.status = p_status
    group by member.id
  ),
  filtered as materialized (
    select staff.*
    from staff_rows as staff
    where p_search is null
      or strpos(lower(staff.full_name), lower(btrim(p_search))) > 0
      or strpos(lower(staff.email), lower(btrim(p_search))) > 0
  ),
  page_rows as (
    select staff.*
    from filtered as staff
    order by staff.created_at desc, staff.id
    offset (p_page - 1) * p_page_size
    limit p_page_size
  )
  select jsonb_build_object(
    'page', p_page,
    'page_size', p_page_size,
    'total', (select count(*) from filtered),
    'staff', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', staff.id,
          'user_id', staff.user_id,
          'full_name', staff.full_name,
          'email', staff.email,
          'status', staff.status,
          'created_at', staff.created_at,
          'invited_at', staff.invited_at,
          'activated_at', staff.activated_at,
          'roles', staff.roles
        )
        order by staff.created_at desc, staff.id
      )
      from page_rows as staff
    ), '[]'::jsonb)
  )
  into v_result;

  return v_result;
end;
$$;

create or replace function public.get_staff_role_catalog()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if (select auth.uid()) is null
    or not public.staff_has_permission('roles.manage')
  then
    raise exception 'Role management access is required.'
      using errcode = '42501';
  end if;

  select jsonb_build_object(
    'roles', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'code', role.code,
          'name', role.name,
          'description', role.description,
          'permissions', coalesce((
            select jsonb_agg(
              jsonb_build_object(
                'code', permission.code,
                'description', permission.description
              )
              order by permission.code
            )
            from public.staff_role_permissions as role_permission
            join public.staff_permissions as permission
              on permission.code = role_permission.permission_code
            where role_permission.role_code = role.code
          ), '[]'::jsonb),
          'assigned_staff_count', (
            select count(*)
            from public.staff_role_assignments as assignment
            where assignment.role_code = role.code
              and assignment.revoked_at is null
          )
        )
        order by role.name
      )
      from public.staff_roles as role
    ), '[]'::jsonb),
    'permissions', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'code', permission.code,
          'description', permission.description
        )
        order by permission.code
      )
      from public.staff_permissions as permission
    ), '[]'::jsonb)
  )
  into v_result;

  return v_result;
end;
$$;

create or replace function public.get_staff_system_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if (select auth.uid()) is null
    or not public.staff_has_permission('system.manage')
  then
    raise exception 'System overview access is required.'
      using errcode = '42501';
  end if;

  select jsonb_build_object(
    'staff', jsonb_build_object(
      'active', count(*) filter (where member.status = 'active'),
      'invited', count(*) filter (where member.status = 'invited'),
      'suspended', count(*) filter (where member.status = 'suspended'),
      'disabled', count(*) filter (where member.status = 'disabled')
    ),
    'role_count', (select count(*) from public.staff_roles),
    'permission_count', (select count(*) from public.staff_permissions),
    'latest_audit_event_at', (
      select max(event.created_at) from public.staff_audit_logs as event
    ),
    'invitation_limit_per_hour', 5
  )
  into v_result
  from public.staff_members as member;

  return v_result;
end;
$$;

create or replace function public.manage_staff_member_status(
  p_staff_member_id uuid,
  p_action text,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_user_id uuid := (select auth.uid());
  v_actor_staff_id uuid;
  v_target_user_id uuid;
  v_target_status text;
  v_target_is_super_admin boolean;
  v_super_admin_count bigint;
  v_new_status text;
begin
  if v_actor_user_id is null
    or not public.staff_has_permission('staff.manage')
  then
    raise exception 'Staff management access is required.'
      using errcode = '42501';
  end if;
  if p_action not in ('suspend', 'reactivate')
    or p_reason is null
    or char_length(btrim(p_reason)) < 3
    or char_length(btrim(p_reason)) > 500
  then
    raise exception 'Choose a valid action and provide a reason of 3 to 500 characters.'
      using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('veyra-staff-admin', 0));

  select member.id
  into v_actor_staff_id
  from public.staff_members as member
  where member.user_id = v_actor_user_id
    and member.status = 'active';
  if v_actor_staff_id is null then
    raise exception 'Active staff membership is required.'
      using errcode = '42501';
  end if;

  select
    member.user_id,
    member.status,
    exists (
      select 1
      from public.staff_role_assignments as assignment
      where assignment.staff_member_id = member.id
        and assignment.role_code = 'super_admin'
        and assignment.revoked_at is null
    )
  into v_target_user_id, v_target_status, v_target_is_super_admin
  from public.staff_members as member
  where member.id = p_staff_member_id
  for update;
  if not found then
    raise exception 'Staff member was not found.'
      using errcode = 'P0002';
  end if;
  if v_target_status not in ('active', 'suspended') then
    raise exception 'Only active or suspended staff can change status.'
      using errcode = '22023';
  end if;
  if p_action = 'suspend' and v_target_user_id = v_actor_user_id then
    raise exception 'You cannot suspend your own staff account.'
      using errcode = '42501';
  end if;
  if v_target_is_super_admin
    and not public.staff_has_role('super_admin')
  then
    raise exception 'Only a Super Admin can change another Super Admin account.'
      using errcode = '42501';
  end if;

  if p_action = 'suspend' then
    if v_target_status <> 'active' then
      raise exception 'Only active staff can be suspended.'
        using errcode = '22023';
    end if;
    if v_target_is_super_admin then
      select count(*)
      into v_super_admin_count
      from public.staff_members as member
      join public.staff_role_assignments as assignment
        on assignment.staff_member_id = member.id
        and assignment.role_code = 'super_admin'
        and assignment.revoked_at is null
      where member.status = 'active';
      if v_super_admin_count <= 1 then
        raise exception 'The last active Super Admin cannot be suspended.'
          using errcode = '23514';
      end if;
    end if;
    v_new_status := 'suspended';
  else
    if v_target_status <> 'suspended' then
      raise exception 'Only suspended staff can be reactivated.'
        using errcode = '22023';
    end if;
    v_new_status := 'active';
  end if;

  update public.staff_members
  set status = v_new_status,
      updated_at = now()
  where id = p_staff_member_id;

  insert into public.staff_audit_logs (
    actor_staff_member_id,
    actor_user_id,
    target_user_id,
    action,
    details
  )
  values (
    v_actor_staff_id,
    v_actor_user_id,
    v_target_user_id,
    case p_action
      when 'suspend' then 'staff.suspended'
      else 'staff.reactivated'
    end,
    jsonb_build_object('reason', btrim(p_reason))
  );
end;
$$;

create or replace function public.manage_staff_role_assignment(
  p_staff_member_id uuid,
  p_role_code text,
  p_action text,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_user_id uuid := (select auth.uid());
  v_actor_staff_id uuid;
  v_target_user_id uuid;
  v_target_status text;
  v_existing_assignment_id uuid;
  v_target_is_super_admin boolean;
  v_super_admin_count bigint;
begin
  if v_actor_user_id is null
    or not public.staff_has_permission('roles.manage')
  then
    raise exception 'Role management access is required.'
      using errcode = '42501';
  end if;
  if p_action not in ('grant', 'revoke')
    or p_role_code is null
    or p_reason is null
    or char_length(btrim(p_reason)) < 3
    or char_length(btrim(p_reason)) > 500
  then
    raise exception 'Choose a valid role action and provide a reason of 3 to 500 characters.'
      using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('veyra-staff-admin', 0));

  select member.id
  into v_actor_staff_id
  from public.staff_members as member
  where member.user_id = v_actor_user_id
    and member.status = 'active';
  if v_actor_staff_id is null then
    raise exception 'Active staff membership is required.'
      using errcode = '42501';
  end if;

  select member.user_id, member.status
  into v_target_user_id, v_target_status
  from public.staff_members as member
  where member.id = p_staff_member_id
  for update;
  if not found then
    raise exception 'Staff member was not found.'
      using errcode = 'P0002';
  end if;
  if v_target_status not in ('active', 'invited', 'suspended') then
    raise exception 'Roles can only be changed for invited, active, or suspended staff.'
      using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.staff_roles as role where role.code = p_role_code
  ) then
    raise exception 'The selected role is unavailable.'
      using errcode = '22023';
  end if;

  select assignment.id
  into v_existing_assignment_id
  from public.staff_role_assignments as assignment
  where assignment.staff_member_id = p_staff_member_id
    and assignment.role_code = p_role_code
    and assignment.revoked_at is null
  for update;

  v_target_is_super_admin :=
    p_role_code = 'super_admin'
    or exists (
      select 1
      from public.staff_role_assignments as assignment
      where assignment.staff_member_id = p_staff_member_id
        and assignment.role_code = 'super_admin'
        and assignment.revoked_at is null
    );
  if v_target_is_super_admin
    and not public.staff_has_role('super_admin')
  then
    raise exception 'Only a Super Admin can assign or revoke the Super Admin role.'
      using errcode = '42501';
  end if;

  if p_action = 'grant' then
    if v_existing_assignment_id is not null then
      raise exception 'This staff member already has that role.'
        using errcode = '23505';
    end if;
    insert into public.staff_role_assignments (
      staff_member_id,
      role_code,
      assigned_by
    )
    values (p_staff_member_id, p_role_code, v_actor_user_id);
  else
    if v_existing_assignment_id is null then
      raise exception 'This staff member does not have that active role.'
        using errcode = 'P0002';
    end if;
    if p_role_code = 'super_admin' then
      select count(*)
      into v_super_admin_count
      from public.staff_members as member
      join public.staff_role_assignments as assignment
        on assignment.staff_member_id = member.id
        and assignment.role_code = 'super_admin'
        and assignment.revoked_at is null
      where member.status = 'active';
      if v_super_admin_count <= 1 then
        raise exception 'The last active Super Admin role cannot be revoked.'
          using errcode = '23514';
      end if;
    end if;
    update public.staff_role_assignments
    set revoked_by = v_actor_user_id,
        revoked_at = now()
    where id = v_existing_assignment_id;
  end if;

  insert into public.staff_audit_logs (
    actor_staff_member_id,
    actor_user_id,
    target_user_id,
    action,
    details
  )
  values (
    v_actor_staff_id,
    v_actor_user_id,
    v_target_user_id,
    case p_action
      when 'grant' then 'staff.role.assigned'
      else 'staff.role.revoked'
    end,
    jsonb_build_object(
      'role_code', p_role_code,
      'reason', btrim(p_reason)
    )
  );
end;
$$;

revoke all on function public.get_staff_management_data(integer, integer, text, text)
  from public, anon;
revoke all on function public.get_staff_role_catalog()
  from public, anon;
revoke all on function public.get_staff_system_overview()
  from public, anon;
revoke all on function public.manage_staff_member_status(uuid, text, text)
  from public, anon;
revoke all on function public.manage_staff_role_assignment(uuid, text, text, text)
  from public, anon;

grant execute on function public.get_staff_management_data(integer, integer, text, text)
  to authenticated;
grant execute on function public.get_staff_role_catalog()
  to authenticated;
grant execute on function public.get_staff_system_overview()
  to authenticated;
grant execute on function public.manage_staff_member_status(uuid, text, text)
  to authenticated;
grant execute on function public.manage_staff_role_assignment(uuid, text, text, text)
  to authenticated;
