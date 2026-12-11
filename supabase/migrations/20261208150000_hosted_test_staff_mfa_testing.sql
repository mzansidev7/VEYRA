-- Only the signed issuer of the isolated testing project may use AAL1.
create or replace function public.staff_has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (
    coalesce((select auth.jwt() ->> 'aal') = 'aal2', false)
    or coalesce(
      (select auth.jwt() ->> 'iss') in (
        'http://127.0.0.1:54321/auth/v1',
        'http://localhost:54321/auth/v1',
        'http://[::1]:54321/auth/v1',
        'https://psciqgbthnidsdemkebc.supabase.co/auth/v1'
      ),
      false
    )
  )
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
  select (
    coalesce((select auth.jwt() ->> 'aal') = 'aal2', false)
    or coalesce(
      (select auth.jwt() ->> 'iss') in (
        'http://127.0.0.1:54321/auth/v1',
        'http://localhost:54321/auth/v1',
        'http://[::1]:54321/auth/v1',
        'https://psciqgbthnidsdemkebc.supabase.co/auth/v1'
      ),
      false
    )
  )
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
