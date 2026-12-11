begin;

create function pg_temp.assert_true(p_condition boolean, p_message text)
returns void
language plpgsql
as $$
begin
  if p_condition is distinct from true then
    raise exception 'Integration assertion failed: %', p_message;
  end if;
  raise notice 'PASS: %', p_message;
end;
$$;

create function pg_temp.assert_notification_preferences_rejected(
  p_preferences jsonb,
  p_expected_sqlstate text,
  p_expected_message text,
  p_label text
)
returns void
language plpgsql
as $$
declare
  v_error text;
  v_sqlstate text;
begin
  begin
    perform public.save_my_staff_notification_preferences(p_preferences);
    raise exception 'Expected notification preference validation to fail.'
      using errcode = 'P0001';
  exception when others then
    get stacked diagnostics v_error = message_text,
      v_sqlstate = returned_sqlstate;
  end;

  perform pg_temp.assert_true(
    v_sqlstate = p_expected_sqlstate
      and v_error = p_expected_message,
    p_label
  );
end;
$$;

insert into auth.users (
  id,
  aud,
  role,
  email,
  encrypted_password,
  email_confirmed_at,
  raw_app_meta_data,
  raw_user_meta_data,
  is_sso_user,
  is_anonymous,
  created_at,
  updated_at
)
values
  (
    '00000000-0000-4000-8000-000000000051',
    'authenticated',
    'authenticated',
    'mfa-test-active@local.test',
    '',
    now(),
    '{}'::jsonb,
    '{}'::jsonb,
    false,
    false,
    now(),
    now()
  ),
  (
    '00000000-0000-4000-8000-000000000052',
    'authenticated',
    'authenticated',
    'mfa-test-suspended@local.test',
    '',
    now(),
    '{}'::jsonb,
    '{}'::jsonb,
    false,
    false,
    now(),
    now()
  ),
  (
    '00000000-0000-4000-8000-000000000053',
    'authenticated',
    'authenticated',
    'mfa-test-invited@local.test',
    '',
    now(),
    '{}'::jsonb,
    '{}'::jsonb,
    false,
    false,
    now(),
    now()
  );

insert into public.staff_members (user_id, full_name, email, status, activated_at)
values
  (
    '00000000-0000-4000-8000-000000000051',
    'MFA Test Active',
    'mfa-test-active@local.test',
    'active',
    now()
  ),
  (
    '00000000-0000-4000-8000-000000000052',
    'MFA Test Suspended',
    'mfa-test-suspended@local.test',
    'suspended',
    null
  ),
  (
    '00000000-0000-4000-8000-000000000053',
    'MFA Test Invited',
    'mfa-test-invited@local.test',
    'invited',
    null
  );

insert into public.staff_role_assignments (staff_member_id, role_code, assigned_by)
select member.id, 'super_admin', member.user_id
from public.staff_members as member
where member.user_id in (
  '00000000-0000-4000-8000-000000000051',
  '00000000-0000-4000-8000-000000000052',
  '00000000-0000-4000-8000-000000000053'
);

select set_config(
  'request.jwt.claim.sub',
  '00000000-0000-4000-8000-000000000051',
  true
);
select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-000000000051","role":"authenticated","iss":"https://psciqgbthnidsdemkebc.supabase.co/auth/v1","aal":"aal1"}',
  true
);
select pg_temp.assert_true(
  public.staff_has_permission('dashboard.view'),
  'AAL1 is accepted for active staff from the configured testing issuer'
);
select pg_temp.assert_true(
  public.staff_has_role('super_admin'),
  'testing issuer bypass retains assigned-role checks'
);

do $notification_preference_tests$
declare
  v_valid_preferences jsonb := jsonb_build_object(
    'new_support_tickets', jsonb_build_object(
      'in_app', true, 'email', false, 'push', true
    ),
    'ticket_assignments', jsonb_build_object(
      'in_app', true, 'email', false, 'push', true
    ),
    'escalations', jsonb_build_object(
      'in_app', true, 'email', false, 'push', true
    ),
    'user_reports', jsonb_build_object(
      'in_app', true, 'email', false, 'push', true
    ),
    'system_announcements', jsonb_build_object(
      'in_app', true, 'email', false, 'push', true
    )
  );
  v_returned_preferences jsonb;
  v_saved_preferences jsonb;
begin
  v_returned_preferences :=
    public.save_my_staff_notification_preferences(v_valid_preferences);
  select preferences
  into v_saved_preferences
  from public.staff_notification_preferences
  where user_id = '00000000-0000-4000-8000-000000000051';

  perform pg_temp.assert_true(
    v_returned_preferences = v_valid_preferences
      and v_saved_preferences = v_valid_preferences,
    'valid staff notification preferences are saved and returned unchanged'
  );

  perform pg_temp.assert_notification_preferences_rejected(
    null::jsonb,
    '22023',
    'Notification preferences must include all five categories.',
    'SQL NULL preferences are rejected'
  );
  perform pg_temp.assert_notification_preferences_rejected(
    '[]'::jsonb,
    '22023',
    'Notification preferences must include all five categories.',
    'non-object top-level preferences are rejected before key counting'
  );
  perform pg_temp.assert_notification_preferences_rejected(
    v_valid_preferences - 'system_announcements',
    '22023',
    'Notification preferences must include all five categories.',
    'missing top-level preference categories are rejected'
  );
  perform pg_temp.assert_notification_preferences_rejected(
    (v_valid_preferences - 'system_announcements')
      || jsonb_build_object(
        'unexpected_category',
        v_valid_preferences->'system_announcements'
      ),
    '22023',
    'Notification preference data is invalid.',
    'extra top-level preference categories are rejected'
  );
  perform pg_temp.assert_notification_preferences_rejected(
    jsonb_set(
      v_valid_preferences,
      '{ticket_assignments}',
      (v_valid_preferences->'ticket_assignments') - 'push'
    ),
    '22023',
    'Notification preference data is invalid.',
    'missing notification channels are rejected'
  );
  perform pg_temp.assert_notification_preferences_rejected(
    jsonb_set(
      v_valid_preferences,
      '{ticket_assignments}',
      (v_valid_preferences->'ticket_assignments')
        || jsonb_build_object('sms', true)
    ),
    '22023',
    'Notification preference data is invalid.',
    'extra notification channels are rejected'
  );
  perform pg_temp.assert_notification_preferences_rejected(
    jsonb_set(v_valid_preferences, '{escalations}', '[]'::jsonb),
    '22023',
    'Notification preference data is invalid.',
    'non-object category preferences are rejected before key counting'
  );
  perform pg_temp.assert_notification_preferences_rejected(
    jsonb_set(v_valid_preferences, '{escalations,email}', '"yes"'::jsonb),
    '22023',
    'Notification preference data is invalid.',
    'non-boolean notification channel values are rejected'
  );

  perform pg_temp.assert_true(
    has_function_privilege(
      'authenticated',
      'public.save_my_staff_notification_preferences(jsonb)',
      'EXECUTE'
    )
      and not has_function_privilege(
        'anon',
        'public.save_my_staff_notification_preferences(jsonb)',
        'EXECUTE'
      )
      and not has_function_privilege(
        'public',
        'public.save_my_staff_notification_preferences(jsonb)',
        'EXECUTE'
      ),
    'staff preference RPC execution remains limited to authenticated users'
  );
  perform pg_temp.assert_true(
    (
      select prosecdef
        and proconfig @> array['search_path=""']
      from pg_catalog.pg_proc
      where oid =
        'public.save_my_staff_notification_preferences(jsonb)'::regprocedure
    ),
    'staff preference RPC retains SECURITY DEFINER and its empty search path'
  );
end;
$notification_preference_tests$;

select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-000000000051","role":"authenticated","iss":"https://moemphrlmafvmrmltrxd.supabase.co/auth/v1","aal":"aal1"}',
  true
);
select pg_temp.assert_true(
  not public.staff_has_permission('dashboard.view'),
  'AAL1 is rejected for the separate production-candidate issuer'
);
select pg_temp.assert_true(
  not public.staff_has_role('super_admin'),
  'AAL1 production-candidate role checks remain MFA protected'
);

select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-000000000051","role":"authenticated","iss":"https://moemphrlmafvmrmltrxd.supabase.co/auth/v1","aal":"aal2"}',
  true
);
select pg_temp.assert_true(
  public.staff_has_permission('dashboard.view'),
  'AAL2 remains accepted outside the testing issuer'
);

select set_config(
  'request.jwt.claim.sub',
  '00000000-0000-4000-8000-000000000052',
  true
);
select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-000000000052","role":"authenticated","iss":"https://psciqgbthnidsdemkebc.supabase.co/auth/v1","aal":"aal1"}',
  true
);
select pg_temp.assert_true(
  not public.staff_has_permission('dashboard.view'),
  'the testing issuer does not grant suspended staff dashboard access'
);
select pg_temp.assert_notification_preferences_rejected(
  '{
    "new_support_tickets":{"in_app":true,"email":false,"push":true},
    "ticket_assignments":{"in_app":true,"email":false,"push":true},
    "escalations":{"in_app":true,"email":false,"push":true},
    "user_reports":{"in_app":true,"email":false,"push":true},
    "system_announcements":{"in_app":true,"email":false,"push":true}
  }'::jsonb,
  '42501',
  'Active staff access with multi-factor authentication is required.',
  'suspended staff cannot save notification preferences'
);

select set_config(
  'request.jwt.claim.sub',
  '00000000-0000-4000-8000-000000000053',
  true
);
select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-000000000053","role":"authenticated","iss":"https://psciqgbthnidsdemkebc.supabase.co/auth/v1","aal":"aal1"}',
  true
);
select pg_temp.assert_true(
  not public.staff_has_permission('dashboard.view'),
  'the testing issuer does not grant invitation-pending staff access'
);

rollback;
