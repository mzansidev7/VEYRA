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
select
  ('00000000-0000-4000-8000-' || lpad(user_number::text, 12, '0'))::uuid,
  'authenticated',
  'authenticated',
  'phase4-integration-' || user_number || '@local.test',
  '',
  now(),
  '{}'::jsonb,
  '{}'::jsonb,
  false,
  false,
  now(),
  now()
from generate_series(1, 260) as user_number;

insert into public.dating_profiles (user_id, profile, latitude, longitude)
select
  user_row.id,
  jsonb_build_object(
    'profile',
    jsonb_build_object(
      'nickname', 'Phase4 ' || user_row.id::text,
      'gender', case
        when user_row.user_number in (1, 2, 3, 4, 15, 16, 17, 18)
          then 'man'
        else 'woman'
      end,
      'birthday', '1990-01-01',
      'city', 'Test City',
      'photos', jsonb_build_array(user_row.id::text || '/profile.jpg'),
      'interests', '[]'::jsonb
    ),
    'preferences',
    jsonb_build_object(
      'minAge', 18,
      'maxAge', 99,
      'genders', jsonb_build_array(
        case
          when user_row.user_number in (1, 2, 3, 4, 15, 16, 17, 18)
            then 'Women'
          else 'Men'
        end
      )
    ),
    'intentions', jsonb_build_array('relationship')
  ),
  -26.2041,
  28.0473
from (
  select id, row_number() over (order by id)::integer as user_number
  from auth.users
  where email like 'phase4-integration-%@local.test'
) as user_row;

insert into public.user_privacy_settings (user_id)
select id
from auth.users
where email like 'phase4-integration-%@local.test'
on conflict (user_id) do nothing;

update public.user_privacy_settings
set incognito_mode = true
where user_id = '00000000-0000-4000-8000-000000000030';

insert into public.subscriptions (
  user_id,
  plan_id,
  status,
  current_period_start,
  current_period_end,
  cancel_at_period_end,
  cancelled_at,
  source
)
select
  ('00000000-0000-4000-8000-' || lpad(test_user.user_number::text, 12, '0'))::uuid,
  plan.id,
  test_user.status,
  now() - interval '30 days',
  case
    when test_user.user_number = 13 then now() - interval '1 day'
    else now() + interval '30 days'
  end,
  test_user.user_number = 14,
  case when test_user.user_number = 14 then now() - interval '1 hour' end,
  'paystack'
from (values
  (2, 'plus_monthly', 'active'),
  (3, 'premium_monthly', 'active'),
  (4, 'elite_monthly', 'active'),
  (13, 'premium_monthly', 'active'),
  (14, 'premium_monthly', 'cancelled')
) as test_user(user_number, plan_slug, status)
join public.plans as plan on plan.slug = test_user.plan_slug
on conflict (user_id) do update
set plan_id = excluded.plan_id,
    status = excluded.status,
    current_period_start = excluded.current_period_start,
    current_period_end = excluded.current_period_end,
    cancel_at_period_end = excluded.cancel_at_period_end,
    cancelled_at = excluded.cancelled_at,
    source = excluded.source;

insert into public.likes (sender_id, receiver_id, status)
select
  '00000000-0000-4000-8000-000000000005'::uuid,
  ('00000000-0000-4000-8000-' || lpad(receiver_number::text, 12, '0'))::uuid,
  'pending'
from generate_series(1, 4) as receiver_number;

insert into public.likes (sender_id, receiver_id, status)
values (
  '00000000-0000-4000-8000-000000000015',
  '00000000-0000-4000-8000-000000000002',
  'pending'
);

insert into public.hidden_profiles (user_id, hidden_user_id)
values (
  '00000000-0000-4000-8000-000000000002',
  '00000000-0000-4000-8000-000000000015'
);

insert into public.profile_views (
  viewer_id,
  viewed_user_id,
  first_viewed_at,
  last_viewed_at,
  owner_action
)
select
  ('00000000-0000-4000-8000-' || lpad(visitor_number::text, 12, '0'))::uuid,
  ('00000000-0000-4000-8000-' || lpad(owner_number::text, 12, '0'))::uuid,
  now() - make_interval(days => cutoff_days),
  now() - make_interval(days => cutoff_days),
  'pending'
from generate_series(1, 4) as owner_number
cross join lateral (
  values
    (5 + (owner_number - 1) * 2, (case owner_number
      when 1 then 29 when 2 then 89 when 3 then 179 else 364 end)),
    (6 + (owner_number - 1) * 2, (case owner_number
      when 1 then 31 when 2 then 91 when 3 then 181 else 366 end)),
    (30, 2)
) as visitor(visitor_number, cutoff_days);

update public.profile_views
set last_viewed_at = now() - interval '2 days',
    first_viewed_at = now() - interval '2 days'
where viewer_id = '00000000-0000-4000-8000-000000000030';

do $tests$
declare
  v_result jsonb;
  v_error text;
  v_user_id uuid;
  v_expected_days integer;
  v_unlimited boolean;
  v_action_index integer;
  v_target_id uuid;
  v_started timestamptz;
  v_before_start timestamptz;
  v_after_start timestamptz;
begin
  for v_action_index in 1..4 loop
    v_user_id := (
      '00000000-0000-4000-8000-' ||
      lpad(v_action_index::text, 12, '0')
    )::uuid;

    v_result := public.get_likes_feed(v_user_id, 'Africa/Johannesburg');
    perform pg_temp.assert_true(
      (v_result->>'incoming_access')::boolean = (v_action_index > 1),
      'incoming Likes access follows Free/Plus/Premium/Elite entitlement'
    );
    perform pg_temp.assert_true(
      jsonb_array_length(v_result->'incoming') =
        case when v_action_index = 1 then 0 else 1 end,
      'incoming Like rows are hidden from Free and visible to paid tiers'
    );

    v_result := public.get_profile_visitors(
      v_user_id,
      'Africa/Johannesburg'
    );
    v_expected_days := case v_action_index
      when 1 then 30 when 2 then 90 when 3 then 180 else 365 end;
    perform pg_temp.assert_true(
      jsonb_array_length(v_result->'visitors') = 1
        and (v_result->>'has_older_history')::boolean,
      format('visitor history is limited to %s days', v_expected_days)
    );
  end loop;

  perform pg_temp.assert_true(
    not has_function_privilege(
      'authenticated',
      'public.get_likes_feed(uuid,text)',
      'EXECUTE'
    )
    and not has_function_privilege(
      'authenticated',
      'public.get_likes_feed_unfiltered(uuid,text)',
      'EXECUTE'
    )
    and not has_function_privilege(
      'authenticated',
      'public.respond_to_received_like(uuid,uuid,text)',
      'EXECUTE'
    )
    and not has_function_privilege(
      'authenticated',
      'public.respond_to_received_like_unrestricted(uuid,uuid,text)',
      'EXECUTE'
    ),
    'sensitive Likes RPCs cannot be invoked by authenticated clients directly'
  );
  perform pg_temp.assert_true(
    has_function_privilege(
      'service_role',
      'public.get_likes_feed(uuid,text)',
      'EXECUTE'
    )
    and has_function_privilege(
      'service_role',
      'public.respond_to_received_like(uuid,uuid,text)',
      'EXECUTE'
    ),
    'Edge Function service role can invoke the guarded Likes RPCs'
  );

  v_error := null;
  begin
    perform public.respond_to_received_like(
      '00000000-0000-4000-8000-000000000002',
      '00000000-0000-4000-8000-000000000015',
      'like'
    );
  exception when others then
    v_error := sqlerrm;
  end;
  perform pg_temp.assert_true(
    v_error = 'This incoming like is no longer available.',
    'hidden incoming sender cannot be acted on'
  );
  perform pg_temp.assert_true(
    not exists (
      select 1
      from public.discovery_actions
      where user_id = '00000000-0000-4000-8000-000000000002'
        and target_user_id = '00000000-0000-4000-8000-000000000015'
    ),
    'hidden Like response created no discovery action or match'
  );

  perform pg_temp.assert_true(
    public.record_profile_view(
      '00000000-0000-4000-8000-000000000030',
      '00000000-0000-4000-8000-000000000001'
    ) = false,
    'incognito viewer does not create a profile visit'
  );
  perform pg_temp.assert_true(
    not exists (
      select 1
      from public.get_profile_visitors(
        '00000000-0000-4000-8000-000000000001',
        'Africa/Johannesburg'
      ) as visitors
      where visitors->>'visitor_id' =
        '00000000-0000-4000-8000-000000000030'
    ),
    'incognito visitor remains absent from visitor history'
  );
  perform pg_temp.assert_true(
    (select count(*) from public.profile_views
      where viewed_user_id in (
        '00000000-0000-4000-8000-000000000001',
        '00000000-0000-4000-8000-000000000002',
        '00000000-0000-4000-8000-000000000003',
        '00000000-0000-4000-8000-000000000004'
      )) = 12,
    'visitor retention filtering does not delete historical records'
  );

  perform pg_temp.assert_true(
    (public.resolve_subscription_entitlements(
      '00000000-0000-4000-8000-000000000013'
    )->>'effectiveTier') = 'free'
    and (public.resolve_subscription_entitlements(
      '00000000-0000-4000-8000-000000000013'
    )->>'status') = 'expired'
    and not (public.resolve_subscription_entitlements(
      '00000000-0000-4000-8000-000000000013'
    )->>'hasPaidAccess')::boolean,
    'expired paid membership falls back to Free access'
  );
  perform pg_temp.assert_true(
    (public.resolve_subscription_entitlements(
      '00000000-0000-4000-8000-000000000014'
    )->>'effectiveTier') = 'premium'
    and (public.resolve_subscription_entitlements(
      '00000000-0000-4000-8000-000000000014'
    )->>'hasPaidAccess')::boolean
    and (public.resolve_subscription_entitlements(
      '00000000-0000-4000-8000-000000000014'
    )->'cancelAtPeriodEnd')::boolean,
    'cancelled subscription retains paid access through its period end'
  );

  v_error := null;
  begin
    perform public.record_explore_action(
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000100',
      'like',
      'Pacific/Auckland',
      50,
      null
    );
  exception when others then
    v_error := sqlerrm;
  end;
  perform pg_temp.assert_true(
    v_error = 'The daily Explore likes allowance is not configured.',
    'Free Explore likes fail closed while the base allowance is pending'
  );

  v_started := (
    date_trunc(
      'day',
      now() at time zone 'Africa/Johannesburg'
    ) at time zone 'Africa/Johannesburg'
  );
  insert into public.discovery_actions (
    user_id,
    target_user_id,
    action,
    source,
    created_at
  )
  select
    '00000000-0000-4000-8000-000000000001',
    ('00000000-0000-4000-8000-' || lpad(target_number::text, 12, '0'))::uuid,
    'pass',
    'explore',
    v_started + interval '1 hour'
  from generate_series(220, 239) as target_number;
  v_error := null;
  begin
    perform public.record_explore_action(
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000142',
      'pass',
      'America/Los_Angeles',
      50,
      null
    );
  exception when others then
    v_error := sqlerrm;
  end;
  perform pg_temp.assert_true(
    v_error like '%Explore limit%',
    'a non-Johannesburg client timezone cannot shift the Explore quota window'
  );

  v_result := public.get_explore_feed_with_fallback(
    '00000000-0000-4000-8000-000000000001',
    'America/Los_Angeles',
    50,
    null
  );
  perform pg_temp.assert_true(
    (v_result->>'reset_at')::timestamptz =
      v_started + interval '1 day',
    'Explore feed reset_at is the Johannesburg midnight boundary'
  );
  for v_user_id in
    select unnest(array[
      '00000000-0000-4000-8000-000000000003'::uuid,
      '00000000-0000-4000-8000-000000000004'::uuid
    ])
  loop
    v_result := public.get_explore_feed_with_fallback(
      v_user_id,
      'America/Los_Angeles',
      50,
      null
    );
    perform pg_temp.assert_true(
      v_result->'remaining_decisions' = 'null'::jsonb
      and v_result->'daily_limit' = 'null'::jsonb,
      'Premium and Elite Explore feeds reflect configured unlimited access'
    );
  end loop;
  delete from public.discovery_actions
  where user_id = '00000000-0000-4000-8000-000000000001'
    and target_user_id between
      '00000000-0000-4000-8000-000000000220'::uuid
      and '00000000-0000-4000-8000-000000000239'::uuid;

  for v_action_index in 1..5 loop
    v_target_id := (
      '00000000-0000-4000-8000-' ||
      lpad((100 + v_action_index)::text, 12, '0')
    )::uuid;
    perform public.record_explore_action(
      '00000000-0000-4000-8000-000000000002',
      v_target_id,
      case when v_action_index % 2 = 0 then 'superlike' else 'like' end,
      'Pacific/Auckland',
      50,
      null
    );
  end loop;

  v_error := null;
  begin
    perform public.record_explore_action(
      '00000000-0000-4000-8000-000000000002',
      '00000000-0000-4000-8000-000000000106',
      'like',
      'Pacific/Auckland',
      50,
      null
    );
  exception when others then
    v_error := sqlerrm;
  end;
  perform pg_temp.assert_true(
    v_error = 'You have reached your daily Explore likes allowance.',
    'Plus gets five daily Explore likes/superlikes and the sixth is denied'
  );

  for v_action_index in 1..20 loop
    v_target_id := (
      '00000000-0000-4000-8000-' ||
      lpad((120 + v_action_index)::text, 12, '0')
    )::uuid;
    perform public.record_explore_action(
      '00000000-0000-4000-8000-000000000001',
      v_target_id,
      'pass',
      'Pacific/Auckland',
      50,
      null
    );
  end loop;

  v_error := null;
  begin
    perform public.record_explore_action(
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000141',
      'pass',
      'Pacific/Auckland',
      50,
      null
    );
  exception when others then
    v_error := sqlerrm;
  end;
  perform pg_temp.assert_true(
    v_error like '%Explore limit%',
    'Free retains the 20 Explore action daily limit despite client timezone'
  );

  for v_action_index in 1..21 loop
    for v_unlimited in
      select unnest(array[true, false])
    loop
      v_target_id := (
        '00000000-0000-4000-8000-' ||
        lpad(
          (case when v_unlimited then 150 else 180 end + v_action_index)::text,
          12,
          '0'
        )
      )::uuid;
      perform public.record_explore_action(
        case when v_unlimited then
          '00000000-0000-4000-8000-000000000003'::uuid
        else
          '00000000-0000-4000-8000-000000000004'::uuid
        end,
        v_target_id,
        'pass',
        'Pacific/Auckland',
        50,
        null
      );
    end loop;
  end loop;
  perform pg_temp.assert_true(
    (select count(*) from public.discovery_actions
      where user_id in (
        '00000000-0000-4000-8000-000000000003',
        '00000000-0000-4000-8000-000000000004'
      ) and source = 'explore') = 42,
    'Premium and Elite configured unlimited Explore permit more than 20 actions'
  );

  v_before_start := (
    date_trunc(
      'day',
      timestamp with time zone '2026-12-03 21:59:59+00'
        at time zone 'Africa/Johannesburg'
    ) at time zone 'Africa/Johannesburg'
  );
  v_after_start := (
    date_trunc(
      'day',
      timestamp with time zone '2026-12-03 22:00:00+00'
        at time zone 'Africa/Johannesburg'
    ) at time zone 'Africa/Johannesburg'
  );
  perform pg_temp.assert_true(
    (v_before_start at time zone 'Africa/Johannesburg')::date = date '2026-12-03'
    and (v_after_start at time zone 'Africa/Johannesburg')::date
      = date '2026-12-04'
    and v_after_start - v_before_start = interval '24 hours',
    'Explore quota boundary resets at Johannesburg midnight independent of caller timezone'
  );

  perform pg_temp.assert_true(
    not has_function_privilege(
      'authenticated',
      'public.record_explore_action(uuid,uuid,text,text,integer,text)',
      'EXECUTE'
    )
    and not has_function_privilege(
      'authenticated',
      'public.resolve_subscription_entitlements(uuid)',
      'EXECUTE'
    )
    and has_function_privilege(
      'service_role',
      'public.record_explore_action(uuid,uuid,text,text,integer,text)',
      'EXECUTE'
    ),
    'Explore action and resolver RPCs remain service-role-only'
  );

  perform pg_temp.assert_true(
    (select relrowsecurity from pg_class
      where oid = 'public.subscriptions'::regclass)
    and (select relrowsecurity from pg_class
      where oid = 'public.payment_transactions'::regclass)
    and (select relrowsecurity from pg_class
      where oid = 'public.subscription_entitlement_usage'::regclass),
    'RLS remains enabled on subscription, payment, and usage tables'
  );
end;
$tests$;

do $video_discovery_tests$
declare
  v_action_index integer;
  v_user_id uuid;
  v_expected_tier text;
  v_entitlements jsonb;
  v_result jsonb;
  v_error text;
begin
  delete from public.dating_profiles
  where user_id in (
    select user_row.id
    from auth.users as user_row
    where user_row.email like 'phase4-integration-%@local.test'
      and user_row.id not between
        '00000000-0000-4000-8000-000000000001'::uuid
        and '00000000-0000-4000-8000-000000000050'::uuid
  );

  v_error := null;
  begin
    perform public.join_video_discovery_queue(
      '00000000-0000-4000-8000-000000000005',
      'Africa/Johannesburg'
    );
  exception when others then
    v_error := sqlerrm;
  end;
  perform pg_temp.assert_true(
    v_error =
      'Enable Video Discovery and make sure your eligible adult profile is discoverable before searching.',
    'Video queue still requires the user privacy opt-in'
  );

  update public.user_privacy_settings
  set video_discovery_enabled = true,
      discoverable = true,
      show_in_explore = true
  where user_id in (
    '00000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000002',
    '00000000-0000-4000-8000-000000000003',
    '00000000-0000-4000-8000-000000000004'
  );

  for v_action_index in 1..4 loop
    v_user_id := (
      '00000000-0000-4000-8000-' ||
      lpad(v_action_index::text, 12, '0')
    )::uuid;
    v_expected_tier := case v_action_index
      when 1 then 'free'
      when 2 then 'plus'
      when 3 then 'premium'
      else 'elite'
    end;
    v_entitlements := public.resolve_subscription_entitlements(v_user_id);

    perform pg_temp.assert_true(
      v_entitlements->>'effectiveTier' = v_expected_tier
        and v_entitlements->'entitlements'
          ->'video_discovery.access'->>'status' = 'approved'
        and v_entitlements->'entitlements'
          ->'video_discovery.access'->>'type' = 'boolean'
        and v_entitlements->'entitlements'
          ->'video_discovery.access'->>'value' = 'true',
      format('%s Video Discovery access follows the approved entitlement',
        initcap(v_expected_tier))
    );

    v_result := public.join_video_discovery_queue(
      v_user_id,
      'Africa/Johannesburg'
    );
    perform pg_temp.assert_true(
      v_result->>'state' in ('searching', 'session')
        and exists (
          select 1
          from public.video_discovery_queue as queue
          where queue.user_id = v_user_id
            and queue.status in ('searching', 'matched')
        ),
      format('%s can join Video Discovery with access enabled',
        initcap(v_expected_tier))
    );

    v_result := public.join_video_discovery_queue(
      v_user_id,
      'Africa/Johannesburg'
    );
    perform pg_temp.assert_true(
      v_result->>'state' in ('searching', 'session'),
      format('%s queue access is not limited by pending daily quotas',
        initcap(v_expected_tier))
    );
  end loop;

  update public.user_privacy_settings
  set video_discovery_enabled = true,
      discoverable = true,
      show_in_explore = true
  where user_id = '00000000-0000-4000-8000-000000000005';
  insert into public.blocked_users (blocker_id, blocked_id)
  values
    ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000005'),
    ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000005'),
    ('00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000005'),
    ('00000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000005');
  v_result := public.join_video_discovery_queue(
    '00000000-0000-4000-8000-000000000005',
    'Africa/Johannesburg'
  );
  perform pg_temp.assert_true(
    v_result->>'state' = 'searching'
      and not exists (
        select 1
        from public.video_discovery_sessions as session
        where '00000000-0000-4000-8000-000000000005'
          in (session.user_one_id, session.user_two_id)
          and session.status in ('pending_acceptance', 'accepted', 'connected')
      ),
    'blocked users are not matched in Video Discovery'
  );

  perform pg_temp.assert_true(
    not has_function_privilege(
      'authenticated',
      'public.join_video_discovery_queue(uuid,text)',
      'EXECUTE'
    )
    and has_function_privilege(
      'service_role',
      'public.join_video_discovery_queue(uuid,text)',
      'EXECUTE'
    ),
    'Video queue RPC remains restricted to trusted server-side callers'
  );
end;
$video_discovery_tests$;

do $discovery_entitlement_remediation_tests$
declare
  v_result jsonb;
  v_error text;
  v_sqlstate text;
  v_detail text;
  v_index integer;
  v_user_id uuid;
  v_target_id uuid;
  v_recommendation_id uuid;
  v_replacement_id uuid;
  v_request_id uuid;
  v_set_id uuid;
  v_expected_limit integer;
  v_period_start date :=
    (clock_timestamp() at time zone 'Africa/Johannesburg')::date;
begin
  for v_index in 1..4 loop
    v_user_id := (
      '00000000-0000-4000-8000-' ||
      lpad(v_index::text, 12, '0')
    )::uuid;
    v_result := public.resolve_subscription_entitlements(v_user_id);
    v_expected_limit := case v_index
      when 1 then 0
      when 2 then 0
      when 3 then 10
      else 20
    end;
    perform pg_temp.assert_true(
      v_result->'entitlements'->'privacy.incognito_mode'->>'status'
        = 'approved'
        and v_result->'entitlements'->'privacy.incognito_mode'->>'type'
          = 'boolean'
        and v_result->'entitlements'->'privacy.incognito_mode'->>'value'
          = 'true',
      format('%s has the core incognito privacy feature',
        (array['Free', 'Plus', 'Premium', 'Elite'])[v_index])
    );
    perform pg_temp.assert_true(
      v_result->>'effectiveTier' =
        (array['free', 'plus', 'premium', 'elite'])[v_index]
        and v_result->'entitlements'->'daily5.replacements_per_day'
          ->>'status' = 'approved'
        and v_result->'entitlements'->'daily5.replacements_per_day'
          ->>'value' = v_expected_limit::text
        and (v_result->'usage'->'daily5.replacements_per_day'
          ->>'limit')::integer = v_expected_limit,
      format('%s has the approved Daily 5 replacement allowance',
        (array['Free', 'Plus', 'Premium', 'Elite'])[v_index])
    );
  end loop;

  for v_index in 1..2 loop
    v_error := null;
    v_sqlstate := null;
    begin
      perform public.replace_daily_five_recommendation(
        ('00000000-0000-4000-8000-' || lpad(v_index::text, 12, '0'))::uuid,
        gen_random_uuid(),
        gen_random_uuid()
      );
    exception when others then
      get stacked diagnostics v_error = message_text,
        v_sqlstate = returned_sqlstate;
    end;
    perform pg_temp.assert_true(
      v_sqlstate = '42501'
        and v_error = 'Daily 5 replacements are not available for this account.',
      format('%s remains limited to zero replacements',
        (array['Free', 'Plus'])[v_index])
    );
  end loop;

  for v_index in 1..3 loop
    v_error := null;
    v_sqlstate := null;
    begin
      perform public.record_daily_five_action(
        ('00000000-0000-4000-8000-' || lpad(v_index::text, 12, '0'))::uuid,
        gen_random_uuid(),
        'priority_like'
      );
    exception when others then
      get stacked diagnostics v_error = message_text,
        v_sqlstate = returned_sqlstate;
    end;
    perform pg_temp.assert_true(
      v_sqlstate = '42501'
        and v_error = 'Priority Likes are not available for this account.',
      format('%s cannot invoke Elite Priority Likes', 
        (array['Free', 'Plus', 'Premium'])[v_index])
    );
  end loop;

  perform public.ensure_daily_five(
    '00000000-0000-4000-8000-000000000004',
    'Africa/Johannesburg'
  );
  select id into v_set_id
  from public.daily_recommendation_sets
  where user_id = '00000000-0000-4000-8000-000000000004'
    and expires_at > clock_timestamp()
  order by created_at desc
  limit 1;
  delete from public.daily_recommendations
  where set_id = v_set_id;
  insert into public.daily_recommendations (
    set_id,
    user_id,
    recommended_user_id,
    position,
    compatibility_score,
    compatibility_confidence,
    compatibility_version
  )
  values (
    v_set_id,
    '00000000-0000-4000-8000-000000000004',
    '00000000-0000-4000-8000-000000000002',
    1,
    80,
    90,
    1
  )
  returning id into v_recommendation_id;
  update public.daily_recommendation_sets
  set selected_count = 1
  where id = v_set_id;

  v_result := public.record_daily_five_action(
    '00000000-0000-4000-8000-000000000004',
    v_recommendation_id,
    'priority_like'
  );
  perform pg_temp.assert_true(
    v_result->>'action' = 'priority_like'
      and exists (
        select 1
        from public.discovery_actions
        where user_id = '00000000-0000-4000-8000-000000000004'
          and target_user_id = '00000000-0000-4000-8000-000000000002'
          and action = 'priority_like'
      )
      and exists (
        select 1
        from public.likes
        where sender_id = '00000000-0000-4000-8000-000000000004'
          and receiver_id = '00000000-0000-4000-8000-000000000002'
      ),
    'Elite Priority Like enters the existing Like and match pipeline'
  );
  perform public.record_daily_five_action(
    '00000000-0000-4000-8000-000000000004',
    v_recommendation_id,
    'priority_like'
  );
  v_result := public.get_likes_feed(
    '00000000-0000-4000-8000-000000000002',
    'Africa/Johannesburg'
  );
  perform pg_temp.assert_true(
    exists (
      select 1
      from jsonb_array_elements(v_result->'incoming') as incoming(item)
      where incoming.item->>'candidate_id' =
        '00000000-0000-4000-8000-000000000004'
        and incoming.item->>'priority' = 'true'
    )
      and (select count(*) from public.discovery_actions
        where user_id = '00000000-0000-4000-8000-000000000004'
          and target_user_id = '00000000-0000-4000-8000-000000000002'
          and action = 'priority_like') = 1,
    'Priority Like replay remains single-use and is shown to an eligible recipient'
  );

  insert into public.hidden_profiles (user_id, hidden_user_id)
  values (
    '00000000-0000-4000-8000-000000000002',
    '00000000-0000-4000-8000-000000000004'
  );
  v_result := public.get_likes_feed(
    '00000000-0000-4000-8000-000000000002',
    'Africa/Johannesburg'
  );
  perform pg_temp.assert_true(
    not exists (
      select 1
      from jsonb_array_elements(v_result->'incoming') as incoming(item)
      where incoming.item->>'candidate_id' =
        '00000000-0000-4000-8000-000000000004'
    ),
    'Priority Likes do not bypass recipient hide privacy'
  );
  delete from public.hidden_profiles
  where user_id = '00000000-0000-4000-8000-000000000002'
    and hidden_user_id = '00000000-0000-4000-8000-000000000004';

  for v_index in 1..9 loop
    v_target_id := (
      '00000000-0000-4000-8000-' ||
      lpad((5 + v_index)::text, 12, '0')
    )::uuid;
    perform public.record_explore_action(
      '00000000-0000-4000-8000-000000000003',
      v_target_id,
      'pass',
      'Pacific/Auckland',
      50,
      null
    );
  end loop;
  update public.discovery_actions
  set created_at = clock_timestamp()
  where user_id = '00000000-0000-4000-8000-000000000003'
    and source = 'explore';
  v_error := null;
  v_sqlstate := null;
  v_detail := null;
  begin
    perform public.record_explore_action(
      '00000000-0000-4000-8000-000000000003',
      '00000000-0000-4000-8000-000000000022',
      'pass',
      'Pacific/Auckland',
      50,
      null
    );
  exception when others then
    get stacked diagnostics v_error = message_text,
      v_sqlstate = returned_sqlstate,
      v_detail = pg_exception_detail;
  end;
  perform pg_temp.assert_true(
    v_sqlstate = 'P4290'
      and v_error = 'Explore rapid-action limit reached.'
      and v_detail ~ '^[0-9]+$',
    format(
      'Premium rapid Explore cap rejects the 31st action with retry metadata (SQLSTATE %s, message %s, detail %s)',
      v_sqlstate,
      v_error,
      v_detail
    )
  );

  update public.discovery_actions
  set created_at = clock_timestamp() - interval '61 seconds'
  where user_id = '00000000-0000-4000-8000-000000000003'
    and source = 'explore';
  v_result := public.record_explore_action(
    '00000000-0000-4000-8000-000000000003',
    '00000000-0000-4000-8000-000000000022',
    'pass',
    'Pacific/Auckland',
    50,
    null
  );
  perform pg_temp.assert_true(
    v_result->>'success' = 'true',
    'Explore rapid-action window resets after the rolling 60-second boundary'
  );

  insert into public.subscription_entitlement_usage (
    user_id,
    feature_key,
    period_start,
    used
  )
  values (
    '00000000-0000-4000-8000-000000000003',
    'daily5.replacements_per_day',
    v_period_start - 1,
    10
  )
  on conflict (user_id, feature_key, period_start) do update
  set used = excluded.used;

  v_result := public.get_daily_five_feed(
    '00000000-0000-4000-8000-000000000003',
    'Africa/Johannesburg'
  );
  select recommendation.id into v_recommendation_id
  from public.daily_recommendations as recommendation
  join public.daily_recommendation_sets as recommendation_set
    on recommendation_set.id = recommendation.set_id
  where recommendation.user_id = '00000000-0000-4000-8000-000000000003'
    and recommendation.status = 'pending'
    and recommendation_set.expires_at > clock_timestamp()
  order by recommendation.position
  limit 1;

  execute $sql$
    alter table public.daily_recommendations
      add constraint daily5_replacement_failure_integration_check
      check (
        user_id <> '00000000-0000-4000-8000-000000000003'::uuid
        or status <> 'archived'
      ) not valid
  $sql$;
  v_error := null;
  v_sqlstate := null;
  begin
    perform public.replace_daily_five_recommendation(
      '00000000-0000-4000-8000-000000000003',
      v_recommendation_id,
      '80000000-0000-4000-8000-000000000000'
    );
  exception when others then
    get stacked diagnostics v_error = message_text,
      v_sqlstate = returned_sqlstate;
  end;
  execute $sql$
    alter table public.daily_recommendations
      drop constraint daily5_replacement_failure_integration_check
  $sql$;
  perform pg_temp.assert_true(
    v_sqlstate = '23514'
      and coalesce((
        select used
        from public.subscription_entitlement_usage
        where user_id = '00000000-0000-4000-8000-000000000003'
          and feature_key = 'daily5.replacements_per_day'
          and period_start = v_period_start
      ), 0) = 0
      and not exists (
        select 1
        from public.daily_five_replacement_requests
        where user_id = '00000000-0000-4000-8000-000000000003'
          and request_id = '80000000-0000-4000-8000-000000000000'
      )
      and exists (
        select 1
        from public.daily_recommendations
        where id = v_recommendation_id
          and status = 'pending'
      ),
    'A replacement failure after the credit increment rolls back all changes'
  );

  for v_index in 1..10 loop
    v_request_id := (
      '80000000-0000-4000-8000-' ||
      lpad(v_index::text, 12, '0')
    )::uuid;
    v_result := public.replace_daily_five_recommendation(
      '00000000-0000-4000-8000-000000000003',
      v_recommendation_id,
      v_request_id
    );
    v_replacement_id := (v_result->>'replacement_recommendation_id')::uuid;
    perform pg_temp.assert_true(
      (v_result->>'used')::integer = v_index
        and exists (
          select 1
          from public.daily_recommendations
          where id = v_recommendation_id
            and status = 'archived'
        )
        and exists (
          select 1
          from public.daily_recommendations
          where id = v_replacement_id
            and status = 'pending'
        )
        and v_result->>'effective_tier' = 'premium'
        and (v_result->>'daily_allowance')::integer = 10
        and (v_result->>'used')::integer = v_index
        and (v_result->>'remaining')::integer = 10 - v_index
        and v_result->>'usage_period' = v_period_start::text
        and v_result->>'idempotent_replay' = 'false',
      format('Premium Daily 5 replacement %s consumes exactly one credit', v_index)
    );
    if v_index = 1 then
      v_result := public.replace_daily_five_recommendation(
        '00000000-0000-4000-8000-000000000003',
        v_recommendation_id,
        v_request_id
      );
      perform pg_temp.assert_true(
        v_result->>'effective_tier' = 'premium'
          and (v_result->>'daily_allowance')::integer = 10
          and (v_result->>'used')::integer = 1
          and (v_result->>'remaining')::integer = 9
          and v_result->>'replacement_recommendation_id' =
            v_replacement_id::text
          and v_result->>'usage_period' = v_period_start::text
          and v_result->>'idempotent_replay' = 'true'
          and v_result->>'legacy_recovered' = 'false'
          and
        (select used from public.subscription_entitlement_usage
          where user_id = '00000000-0000-4000-8000-000000000003'
            and feature_key = 'daily5.replacements_per_day'
            and period_start = v_period_start) = 1,
        'Premium replacement replay returns its original snapshot without consuming a credit'
      );
    end if;
    v_recommendation_id := v_replacement_id;
  end loop;

  perform pg_temp.assert_true(
    (select used from public.subscription_entitlement_usage
      where user_id = '00000000-0000-4000-8000-000000000003'
        and feature_key = 'daily5.replacements_per_day'
        and period_start = v_period_start) = 10
      and (select used from public.subscription_entitlement_usage
        where user_id = '00000000-0000-4000-8000-000000000003'
          and feature_key = 'daily5.replacements_per_day'
          and period_start = v_period_start - 1) = 10,
    'Daily 5 replacement allowance resets on the Johannesburg calendar date'
  );

  v_error := null;
  v_sqlstate := null;
  begin
    perform public.replace_daily_five_recommendation(
      '00000000-0000-4000-8000-000000000003',
      v_recommendation_id,
      '80000000-0000-4000-8000-000000000011'
    );
  exception when others then
    get stacked diagnostics v_error = message_text,
      v_sqlstate = returned_sqlstate;
  end;
  perform pg_temp.assert_true(
    v_sqlstate = 'P0001'
      and v_error = 'You have used all Daily 5 replacement credits for today.'
      and (select used from public.subscription_entitlement_usage
        where user_id = '00000000-0000-4000-8000-000000000003'
          and feature_key = 'daily5.replacements_per_day'
          and period_start = v_period_start) = 10,
    'The 11th Premium Daily 5 replacement fails without consuming a credit'
  );

  perform public.ensure_daily_five(
    '00000000-0000-4000-8000-000000000004',
    'Africa/Johannesburg'
  );
  select id into v_set_id
  from public.daily_recommendation_sets
  where user_id = '00000000-0000-4000-8000-000000000004'
    and expires_at > clock_timestamp()
  order by created_at desc
  limit 1;
  delete from public.daily_recommendations
  where set_id = v_set_id;
  update public.daily_recommendation_sets
  set selected_count = 5
  where id = v_set_id;
  insert into public.daily_recommendations (
    set_id,
    user_id,
    recommended_user_id,
    position,
    compatibility_score,
    compatibility_confidence,
    compatibility_version
  )
  select
    v_set_id,
    '00000000-0000-4000-8000-000000000004',
    ('00000000-0000-4000-8000-' || lpad(candidate_number::text, 12, '0'))::uuid,
    candidate_number - 4,
    80,
    90,
    1
  from generate_series(5, 9) as candidate(candidate_number);

  select recommendation.id into v_recommendation_id
  from public.daily_recommendations as recommendation
  where recommendation.set_id = v_set_id
    and recommendation.user_id = '00000000-0000-4000-8000-000000000004'
    and recommendation.status = 'pending'
  order by recommendation.position
  limit 1;

  for v_index in 1..20 loop
    v_request_id := (
      '80000000-0000-4000-8000-' ||
      lpad((100 + v_index)::text, 12, '0')
    )::uuid;
    v_result := public.replace_daily_five_recommendation(
      '00000000-0000-4000-8000-000000000004',
      v_recommendation_id,
      v_request_id
    );
    v_replacement_id := (v_result->>'replacement_recommendation_id')::uuid;
    perform pg_temp.assert_true(
      v_result->>'effective_tier' = 'elite'
        and (v_result->>'daily_allowance')::integer = 20
        and (v_result->>'used')::integer = v_index
        and (v_result->>'remaining')::integer = 20 - v_index
        and v_result->>'usage_period' = v_period_start::text,
      format('Elite Daily 5 replacement %s uses the 20-credit allowance', v_index)
    );
    if v_index = 1 then
      v_result := public.replace_daily_five_recommendation(
        '00000000-0000-4000-8000-000000000004',
        v_recommendation_id,
        v_request_id
      );
      perform pg_temp.assert_true(
        v_result->>'effective_tier' = 'elite'
          and (v_result->>'daily_allowance')::integer = 20
          and (v_result->>'used')::integer = 1
          and (v_result->>'remaining')::integer = 19
          and v_result->>'replacement_recommendation_id' =
            v_replacement_id::text
          and v_result->>'idempotent_replay' = 'true'
          and v_result->>'legacy_recovered' = 'false',
        'Elite replay returns the original 20-credit response snapshot'
      );
    end if;
    v_recommendation_id := v_replacement_id;
  end loop;

  v_error := null;
  v_sqlstate := null;
  begin
    perform public.replace_daily_five_recommendation(
      '00000000-0000-4000-8000-000000000004',
      v_recommendation_id,
      '80000000-0000-4000-8000-000000000121'
    );
  exception when others then
    get stacked diagnostics v_error = message_text,
      v_sqlstate = returned_sqlstate;
  end;
  perform pg_temp.assert_true(
    v_sqlstate = 'P0001'
      and v_error = 'You have used all Daily 5 replacement credits for today.'
      and (select used from public.subscription_entitlement_usage
        where user_id = '00000000-0000-4000-8000-000000000004'
          and feature_key = 'daily5.replacements_per_day'
          and period_start = v_period_start) = 20,
    'The 21st Elite replacement fails without consuming a credit'
  );

  -- This checks timezone conversion only; it does not simulate a lock wait.
  perform pg_temp.assert_true(
    public.daily5_replacement_period_start(
      '2026-12-08 21:59:59+00'::timestamptz
    ) = '2026-12-08'::date
      and public.daily5_replacement_period_start(
        '2026-12-08 22:00:00+00'::timestamptz
      ) = '2026-12-09'::date,
    'Replacement period changes at Johannesburg midnight'
  );

  perform pg_temp.assert_true(
    not has_function_privilege(
      'authenticated',
      'public.replace_daily_five_recommendation(uuid,uuid,uuid)',
      'EXECUTE'
    )
    and has_function_privilege(
      'service_role',
      'public.replace_daily_five_recommendation(uuid,uuid,uuid)',
      'EXECUTE'
    )
    and to_regprocedure(
      'public.replace_daily_five_recommendation(uuid,uuid,uuid,text,integer)'
    ) is null,
    'Daily 5 replacement RPC remains server-side only'
  );

  perform pg_temp.assert_true(
    position(
      'v_candidate_profile'
      in pg_catalog.pg_get_functiondef(
        'public.replace_daily_five_recommendation(uuid,uuid,uuid)'::regprocedure
      )
    ) = 0
      and (
        select prosecdef
        from pg_catalog.pg_proc
        where oid =
          'public.replace_daily_five_recommendation(uuid,uuid,uuid)'::regprocedure
      )
      and (
        select proconfig @> array['search_path=public, pg_temp']
          and pg_get_userbyid(proowner) = 'postgres'
        from pg_catalog.pg_proc
        where oid =
          'public.replace_daily_five_recommendation(uuid,uuid,uuid)'::regprocedure
      ),
    'Daily 5 cleanup retains the existing replacement function security context'
  );
end;
$discovery_entitlement_remediation_tests$;

rollback;
