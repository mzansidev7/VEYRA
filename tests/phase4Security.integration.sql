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

do $test$
begin
  perform pg_temp.assert_true(
    not has_function_privilege(
      'anon',
      'public.hidden_profile_exists(text,text)',
      'EXECUTE'
    )
      and not has_function_privilege(
        'authenticated',
        'public.hidden_profile_exists(text,text)',
        'EXECUTE'
      )
      and not has_function_privilege(
        'service_role',
        'public.hidden_profile_exists(text,text)',
        'EXECUTE'
      )
      and not has_function_privilege(
        'public',
        'public.hidden_profile_exists(text,text)',
        'EXECUTE'
      ),
    'hidden-profile relationship helper has no client or PUBLIC EXECUTE grant'
  );

  perform pg_temp.assert_true(
    not has_function_privilege(
      'anon',
      'public.block_relationship_exists(text,text)',
      'EXECUTE'
    )
      and not has_function_privilege(
        'authenticated',
        'public.block_relationship_exists(text,text)',
        'EXECUTE'
      )
      and not has_function_privilege(
        'service_role',
        'public.block_relationship_exists(text,text)',
        'EXECUTE'
      )
      and not has_function_privilege(
        'public',
        'public.block_relationship_exists(text,text)',
        'EXECUTE'
      ),
    'block relationship helper has no client or PUBLIC EXECUTE grant'
  );
end;
$test$;

do $test$
declare
  v_error text;
begin
  begin
    set local role anon;
    perform public.hidden_profile_exists(
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002'
    );
  exception when insufficient_privilege then
    get stacked diagnostics v_error = message_text;
  end;
  reset role;

  perform pg_temp.assert_true(
    v_error like '%permission denied%',
    'anon role cannot invoke hidden-profile relationship helper'
  );
end;
$test$;

do $test$
declare
  v_viewer_id constant uuid := '00000000-0000-4000-8000-000000000081';
  v_candidate_id constant uuid := '00000000-0000-4000-8000-000000000082';
begin
  if exists (
    select 1
    from auth.users
    where id in (v_viewer_id, v_candidate_id)
  ) then
    raise exception 'Phase 4 discovery fixture IDs already exist.';
  end if;

  insert into auth.users (
    id,aud,role,email,encrypted_password,email_confirmed_at,
    raw_app_meta_data,raw_user_meta_data,is_sso_user,is_anonymous,
    created_at,updated_at
  )
  values
    (v_viewer_id,'authenticated','authenticated','phase4-viewer@local.test','',now(),'{}','{}',false,false,now(),now()),
    (v_candidate_id,'authenticated','authenticated','phase4-candidate@local.test','',now(),'{}','{}',false,false,now(),now());

  insert into public.dating_profiles (
    user_id,profile,latitude,longitude,explore_radius_km
  )
  values
    (
      v_viewer_id,
      jsonb_build_object(
        'profile',jsonb_build_object(
          'nickname','Phase4 Viewer','gender','man','birthday','1990-01-01',
          'photos',jsonb_build_array(v_viewer_id::text || '/profile.jpg')
        ),
        'preferences',jsonb_build_object(
          'minAge',18,'maxAge',99,'genders',jsonb_build_array('Women')
        ),
        'intentions',jsonb_build_array('relationship')
      ),
      -26.2041,28.0473,0
    ),
    (
      v_candidate_id,
      jsonb_build_object(
        'profile',jsonb_build_object(
          'nickname','Phase4 Candidate','gender','woman','birthday','1990-01-01',
          'photos',jsonb_build_array(v_candidate_id::text || '/profile.jpg')
        ),
        'preferences',jsonb_build_object(
          'minAge',18,'maxAge',99,'genders',jsonb_build_array('Men')
        ),
        'intentions',jsonb_build_array('relationship')
      ),
      -26.2041,32.0,0
    );

  insert into public.user_privacy_settings (
    user_id,discovery_radius_km,profile_visibility_radius_km,
    discoverable,show_in_explore,show_in_daily_five
  )
  values
    (v_viewer_id,0,0,true,true,true),
    (v_candidate_id,0,0,true,true,true);

  perform pg_temp.assert_true(
    public.is_mutually_discoverable(v_viewer_id,v_candidate_id),
    'mutual discoverability remains enabled with Anywhere'
  );

  insert into public.blocked_users (blocker_id,blocked_id)
  values (v_viewer_id::text,v_candidate_id::text);
  perform pg_temp.assert_true(
    not exists (
      select 1
      from jsonb_array_elements(
        (public.get_explore_feed_with_fallback(
          v_viewer_id,'Africa/Johannesburg',0,null
        )->'profiles')
      ) as profile
      where profile.value->>'candidate_id'=v_candidate_id::text
    ),
    'viewer-originated block remains enforced in Explore'
  );
  delete from public.blocked_users
  where blocker_id=v_viewer_id::text and blocked_id=v_candidate_id::text;

  insert into public.blocked_users (blocker_id,blocked_id)
  values (v_candidate_id::text,v_viewer_id::text);
  perform pg_temp.assert_true(
    not exists (
      select 1
      from jsonb_array_elements(
        (public.get_explore_feed(
          v_viewer_id,'Africa/Johannesburg',0,null
        )->'profiles')
      ) as profile
      where profile.value->>'candidate_id'=v_candidate_id::text
    ),
    'candidate-originated block remains enforced in Explore'
  );
  delete from public.blocked_users
  where blocker_id=v_candidate_id::text and blocked_id=v_viewer_id::text;

  insert into public.hidden_profiles (user_id,hidden_user_id)
  values (v_viewer_id::text,v_candidate_id::text);
  perform pg_temp.assert_true(
    not exists (
      select 1
      from jsonb_array_elements(
        (public.get_explore_feed_with_fallback(
          v_viewer_id,'Africa/Johannesburg',0,null
        )->'profiles')
      ) as profile
      where profile.value->>'candidate_id'=v_candidate_id::text
    ),
    'hidden profile remains excluded from Explore'
  );
end;
$test$;

rollback;
