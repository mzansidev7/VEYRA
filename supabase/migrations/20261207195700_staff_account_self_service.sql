alter table public.staff_members
  add column if not exists profile_photo_path text;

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
    ), '[]'::jsonb)
  )
  from public.staff_members as member
  where member.user_id = (select auth.uid())
    and member.status = 'active'
    and public.staff_has_permission('dashboard.view')
  limit 1;
$$;

create or replace function public.update_my_staff_profile(
  p_full_name text,
  p_profile_photo_path text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_staff_id uuid;
  v_previous_name text;
  v_previous_photo_path text;
  v_changed_fields text[] := array[]::text[];
begin
  if v_user_id is null then
    raise exception 'Authentication is required.'
      using errcode = '42501';
  end if;

  if p_full_name is null
    or char_length(btrim(p_full_name)) < 1
    or char_length(btrim(p_full_name)) > 120
    or p_full_name ~ '[[:cntrl:]]'
  then
    raise exception 'Enter a valid name of 1 to 120 characters.'
      using errcode = '22023';
  end if;

  select member.id, member.full_name, member.profile_photo_path
  into v_staff_id, v_previous_name, v_previous_photo_path
  from public.staff_members as member
  where member.user_id = v_user_id
    and member.status = 'active'
    and public.staff_has_permission('dashboard.view')
  for update;
  if not found then
    raise exception 'Active staff access is required.'
      using errcode = '42501';
  end if;

  if p_profile_photo_path is not null then
    if char_length(p_profile_photo_path) > 512
      or left(p_profile_photo_path, char_length(v_user_id::text) + 1)
        <> (v_user_id::text || '/')
      or strpos(p_profile_photo_path, '..') > 0
      or not exists (
        select 1
        from storage.objects as stored
        where stored.bucket_id = 'profile-photos'
          and stored.name = p_profile_photo_path
      )
    then
      raise exception 'The selected profile photo is not available.'
        using errcode = '22023';
    end if;
  end if;

  if v_previous_name is distinct from btrim(p_full_name) then
    v_changed_fields := array_append(v_changed_fields, 'full_name');
  end if;
  if v_previous_photo_path is distinct from p_profile_photo_path then
    v_changed_fields := array_append(v_changed_fields, 'profile_photo_path');
  end if;

  update public.staff_members
  set full_name = btrim(p_full_name),
      profile_photo_path = p_profile_photo_path,
      updated_at = now()
  where id = v_staff_id;

  if cardinality(v_changed_fields) > 0 then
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
      'staff.profile.updated',
      jsonb_build_object('changed_fields', to_jsonb(v_changed_fields))
    );
  end if;
end;
$$;

revoke all on function public.get_my_staff_profile()
  from public, anon;
revoke all on function public.update_my_staff_profile(text, text)
  from public, anon;

grant execute on function public.get_my_staff_profile()
  to authenticated;
grant execute on function public.update_my_staff_profile(text, text)
  to authenticated;
