create or replace function public.bootstrap_first_local_staff_admin()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_email text;
  v_full_name text;
  v_staff_id uuid;
begin
  if v_user_id is null
    or coalesce((select auth.jwt() ->> 'role'), '') <> 'authenticated'
    or coalesce((select auth.jwt() ->> 'iss'), '') not in (
      'http://127.0.0.1:54321/auth/v1',
      'http://localhost:54321/auth/v1',
      'http://[::1]:54321/auth/v1'
    )
  then
    raise exception 'The local staff test bootstrap is only available on local Supabase.'
      using errcode = '42501';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('veyra-local-first-staff-admin', 0)
  );

  if exists (select 1 from public.staff_members) then
    raise exception 'The local staff bootstrap has already been used.'
      using errcode = '42501';
  end if;

  select
    auth_user.email,
    coalesce(
      nullif(btrim(auth_user.raw_user_meta_data ->> 'full_name'), ''),
      split_part(auth_user.email, '@', 1)
    )
  into v_email, v_full_name
  from auth.users as auth_user
  where auth_user.id = v_user_id
    and auth_user.email_confirmed_at is not null;

  if v_email is null
    or v_full_name is null
    or char_length(v_full_name) not between 1 and 120
    or v_full_name ~ '[[:cntrl:]]'
  then
    raise exception 'A confirmed local account with a valid name is required.'
      using errcode = '42501';
  end if;

  insert into public.staff_members (
    user_id,
    full_name,
    email,
    status,
    activated_at
  )
  values (
    v_user_id,
    v_full_name,
    v_email,
    'active',
    now()
  )
  returning id into v_staff_id;

  insert into public.staff_role_assignments (
    staff_member_id,
    role_code,
    assigned_by
  )
  values (
    v_staff_id,
    'super_admin',
    v_user_id
  );

  insert into public.staff_audit_logs (
    actor_staff_member_id,
    actor_user_id,
    target_user_id,
    action,
    details
  )
  values (
    v_staff_id,
    v_user_id,
    v_user_id,
    'staff.local_test_admin_bootstrapped',
    jsonb_build_object('role_code', 'super_admin')
  );
end;
$$;

revoke all on function public.bootstrap_first_local_staff_admin()
  from public, anon;
grant execute on function public.bootstrap_first_local_staff_admin()
  to authenticated;
