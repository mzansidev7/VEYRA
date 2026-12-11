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
  if exists (
    select 1
    from auth.users
    where id in (
      '00000000-0000-4000-8000-000000000091',
      '00000000-0000-4000-8000-000000000092'
    )
  ) then
    raise exception 'Discovery radius integration fixture IDs already exist.';
  end if;
end;
$test$;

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
    '00000000-0000-4000-8000-000000000091',
    'authenticated',
    'authenticated',
    'discovery-radius-viewer@local.test',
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
    '00000000-0000-4000-8000-000000000092',
    'authenticated',
    'authenticated',
    'discovery-radius-candidate@local.test',
    '',
    now(),
    '{}'::jsonb,
    '{}'::jsonb,
    false,
    false,
    now(),
    now()
  );

insert into public.dating_profiles (
  user_id,
  profile,
  latitude,
  longitude,
  explore_radius_km
)
values
  (
    '00000000-0000-4000-8000-000000000091',
    jsonb_build_object(
      'profile', jsonb_build_object(
        'nickname', 'Radius Viewer',
        'gender', 'man',
        'birthday', '1990-01-01',
        'photos', jsonb_build_array(
          '00000000-0000-4000-8000-000000000091/radius.jpg'
        )
      ),
      'preferences', jsonb_build_object(
        'minAge', 18,
        'maxAge', 99,
        'genders', jsonb_build_array('Women')
      ),
      'intentions', jsonb_build_array('relationship')
    ),
    -26.2041,
    28.0473,
    50
  ),
  (
    '00000000-0000-4000-8000-000000000092',
    jsonb_build_object(
      'profile', jsonb_build_object(
        'nickname', 'Radius Candidate',
        'gender', 'woman',
        'birthday', '1990-01-01',
        'photos', jsonb_build_array(
          '00000000-0000-4000-8000-000000000092/radius.jpg'
        )
      ),
      'preferences', jsonb_build_object(
        'minAge', 18,
        'maxAge', 99,
        'genders', jsonb_build_array('Men')
      ),
      'intentions', jsonb_build_array('relationship')
    ),
    -26.2041,
    32.0,
    50
  );

insert into public.user_privacy_settings (
  user_id,
  discovery_radius_km,
  profile_visibility_radius_km
)
values
  ('00000000-0000-4000-8000-000000000091', 50, 0),
  ('00000000-0000-4000-8000-000000000092', 0, 0);

do $test$
declare
  v_viewer_id constant uuid := '00000000-0000-4000-8000-000000000091';
  v_candidate_id constant uuid := '00000000-0000-4000-8000-000000000092';
  v_radius integer;
  v_error text;
  v_feed jsonb;
  v_daily_five_set_id uuid;
begin
  foreach v_radius in array array[0, 5, 15, 30, 500] loop
    update public.user_privacy_settings
    set discovery_radius_km = v_radius
    where user_id = v_viewer_id;
    update public.dating_profiles
    set explore_radius_km = v_radius
    where user_id = v_viewer_id;

    perform pg_temp.assert_true(
      (
        select discovery_radius_km = v_radius
        from public.user_privacy_settings
        where user_id = v_viewer_id
      ),
      format('radius %s saves and reads back from canonical privacy settings', v_radius)
    );
    perform pg_temp.assert_true(
      public.get_explore_feed(
        v_viewer_id,
        'Africa/Johannesburg',
        v_radius,
        null
      ) is not null,
      format('get_explore_feed accepts radius %s', v_radius)
    );
    perform pg_temp.assert_true(
      public.get_explore_feed_with_fallback(
        v_viewer_id,
        'Africa/Johannesburg',
        v_radius,
        null
      ) is not null,
      format('get_explore_feed_with_fallback accepts radius %s', v_radius)
    );
  end loop;

  foreach v_radius in array array[6, 501, -5, 1, 1000] loop
    v_error := null;
    begin
      update public.user_privacy_settings
      set discovery_radius_km = v_radius
      where user_id = v_viewer_id;
    exception when check_violation then
      v_error := 'rejected';
    end;
    perform pg_temp.assert_true(
      v_error = 'rejected',
      format('canonical privacy settings reject invalid radius %s', v_radius)
    );

    v_error := null;
    begin
      update public.dating_profiles
      set explore_radius_km = v_radius
      where user_id = v_viewer_id;
    exception when check_violation then
      v_error := 'rejected';
    end;
    perform pg_temp.assert_true(
      v_error = 'rejected',
      format('legacy profile radius rejects invalid radius %s', v_radius)
    );
  end loop;

  foreach v_radius in array array[6, 501, -5, 1, 1000] loop
    v_error := null;
    begin
      perform public.get_explore_feed(
        v_viewer_id,
        'Africa/Johannesburg',
        v_radius,
        null
      );
    exception when others then
      get stacked diagnostics v_error = message_text;
    end;
    perform pg_temp.assert_true(
      v_error like 'Explore radius%',
      format('get_explore_feed rejects invalid radius %s', v_radius)
    );

    v_error := null;
    begin
      perform public.get_explore_feed_with_fallback(
        v_viewer_id,
        'Africa/Johannesburg',
        v_radius,
        null
      );
    exception when others then
      get stacked diagnostics v_error = message_text;
    end;
    perform pg_temp.assert_true(
      v_error like 'Explore radius%',
      format('get_explore_feed_with_fallback rejects invalid radius %s', v_radius)
    );
  end loop;

  update public.user_privacy_settings
  set discovery_radius_km = 0
  where user_id = v_viewer_id;
  update public.dating_profiles
  set explore_radius_km = 0
  where user_id = v_viewer_id;
  update public.user_privacy_settings
  set profile_visibility_radius_km = 0,
      discoverable = true,
      show_in_explore = true
  where user_id = v_candidate_id;

  v_feed := public.get_explore_feed(
    v_viewer_id,
    'Africa/Johannesburg',
    0,
    null
  );
  perform pg_temp.assert_true(
    v_feed->'profiles' @> jsonb_build_array(
      jsonb_build_object('candidate_id', v_candidate_id)
    ),
    'Anywhere includes a mutually eligible profile beyond 5 km'
  );

  v_feed := public.get_explore_feed_with_fallback(
    v_viewer_id,
    'Africa/Johannesburg',
    0,
    null
  );
  perform pg_temp.assert_true(
    v_feed->'profiles' @> jsonb_build_array(
      jsonb_build_object('candidate_id', v_candidate_id)
    ),
    'fallback RPC preserves Anywhere behavior'
  );

  v_feed := public.get_explore_feed(
    v_viewer_id,
    'Africa/Johannesburg',
    5,
    null
  );
  perform pg_temp.assert_true(
    not (
      v_feed->'profiles' @> jsonb_build_array(
        jsonb_build_object('candidate_id', v_candidate_id)
      )
    ),
    'a finite radius still excludes profiles beyond that distance'
  );
  v_feed := public.get_explore_feed_with_fallback(
    v_viewer_id,
    'Africa/Johannesburg',
    5,
    null
  );
  perform pg_temp.assert_true(
    not (
      v_feed->'profiles' @> jsonb_build_array(
        jsonb_build_object('candidate_id', v_candidate_id)
      )
    ),
    'fallback RPC applies the same finite radius'
  );

  update public.user_privacy_settings
  set profile_visibility_radius_km = 5
  where user_id = v_candidate_id;
  v_feed := public.get_explore_feed(
    v_viewer_id,
    'Africa/Johannesburg',
    0,
    null
  );
  perform pg_temp.assert_true(
    not (
      v_feed->'profiles' @> jsonb_build_array(
        jsonb_build_object('candidate_id', v_candidate_id)
      )
    ),
    'Anywhere does not bypass the candidate profile visibility radius'
  );
  v_feed := public.get_explore_feed_with_fallback(
    v_viewer_id,
    'Africa/Johannesburg',
    0,
    null
  );
  perform pg_temp.assert_true(
    not (
      v_feed->'profiles' @> jsonb_build_array(
        jsonb_build_object('candidate_id', v_candidate_id)
      )
    ),
    'fallback RPC Anywhere respects candidate profile visibility'
  );

  update public.user_privacy_settings
  set profile_visibility_radius_km = 0,
      discoverable = false
  where user_id = v_candidate_id;
  v_feed := public.get_explore_feed(
    v_viewer_id,
    'Africa/Johannesburg',
    0,
    null
  );
  perform pg_temp.assert_true(
    not (
      v_feed->'profiles' @> jsonb_build_array(
        jsonb_build_object('candidate_id', v_candidate_id)
      )
    ),
    'Anywhere does not bypass the candidate discoverability setting'
  );
  v_feed := public.get_explore_feed_with_fallback(
    v_viewer_id,
    'Africa/Johannesburg',
    0,
    null
  );
  perform pg_temp.assert_true(
    not (
      v_feed->'profiles' @> jsonb_build_array(
        jsonb_build_object('candidate_id', v_candidate_id)
      )
    ),
    'fallback RPC Anywhere respects candidate discoverability'
  );

  update public.user_privacy_settings
  set discoverable = true,
      show_in_explore = false
  where user_id = v_candidate_id;
  v_feed := public.get_explore_feed(
    v_viewer_id,
    'Africa/Johannesburg',
    0,
    null
  );
  perform pg_temp.assert_true(
    not (
      v_feed->'profiles' @> jsonb_build_array(
        jsonb_build_object('candidate_id', v_candidate_id)
      )
    ),
    'Anywhere does not bypass the candidate Explore privacy setting'
  );
  v_feed := public.get_explore_feed_with_fallback(
    v_viewer_id,
    'Africa/Johannesburg',
    0,
    null
  );
  perform pg_temp.assert_true(
    not (
      v_feed->'profiles' @> jsonb_build_array(
        jsonb_build_object('candidate_id', v_candidate_id)
      )
    ),
    'fallback RPC Anywhere respects the candidate Explore setting'
  );

  update public.user_privacy_settings
  set show_in_explore = true
  where user_id = v_candidate_id;
  insert into public.blocked_users (blocker_id, blocked_id)
  values (v_viewer_id::text, v_candidate_id::text);
  v_feed := public.get_explore_feed(
    v_viewer_id,
    'Africa/Johannesburg',
    0,
    null
  );
  perform pg_temp.assert_true(
    not (
      v_feed->'profiles' @> jsonb_build_array(
        jsonb_build_object('candidate_id', v_candidate_id)
      )
    ),
    'Anywhere respects a block made by the viewer'
  );
  v_feed := public.get_explore_feed_with_fallback(
    v_viewer_id,
    'Africa/Johannesburg',
    0,
    null
  );
  perform pg_temp.assert_true(
    not (
      v_feed->'profiles' @> jsonb_build_array(
        jsonb_build_object('candidate_id', v_candidate_id)
      )
    ),
    'fallback RPC Anywhere respects a viewer-originated block'
  );

  delete from public.blocked_users
  where blocker_id = v_viewer_id::text
    and blocked_id = v_candidate_id::text;
  insert into public.blocked_users (blocker_id, blocked_id)
  values (v_candidate_id::text, v_viewer_id::text);
  v_feed := public.get_explore_feed(
    v_viewer_id,
    'Africa/Johannesburg',
    0,
    null
  );
  perform pg_temp.assert_true(
    not (
      v_feed->'profiles' @> jsonb_build_array(
        jsonb_build_object('candidate_id', v_candidate_id)
      )
    ),
    'Anywhere respects a block made by the candidate'
  );
  v_feed := public.get_explore_feed_with_fallback(
    v_viewer_id,
    'Africa/Johannesburg',
    0,
    null
  );
  perform pg_temp.assert_true(
    not (
      v_feed->'profiles' @> jsonb_build_array(
        jsonb_build_object('candidate_id', v_candidate_id)
      )
    ),
    'fallback RPC Anywhere respects a candidate-originated block'
  );

  delete from public.blocked_users
  where blocker_id = v_candidate_id::text
    and blocked_id = v_viewer_id::text;
  v_daily_five_set_id := public.ensure_daily_five(
    v_viewer_id,
    'Africa/Johannesburg'
  );
  perform pg_temp.assert_true(
    exists (
      select 1
      from public.daily_recommendations
      where set_id = v_daily_five_set_id
        and recommended_user_id = v_candidate_id
    ),
    'Daily Five uses the canonical Anywhere radius for distant eligible profiles'
  );
end;
$test$;

rollback;
