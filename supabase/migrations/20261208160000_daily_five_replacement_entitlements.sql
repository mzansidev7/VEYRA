do $migration$
declare
  v_active_version smallint;
  v_max_version smallint;
  v_new_version smallint;
  v_global_rules jsonb;
  v_tier_count integer;
begin
  select version, global_rules
  into v_active_version, v_global_rules
  from public.subscription_entitlement_config_versions
  where status = 'active'
  for update;

  if not found then
    raise exception 'An active subscription entitlement version is required.';
  end if;

  select count(*)
  into v_tier_count
  from public.subscription_entitlement_configs
  where version = v_active_version;

  if v_tier_count <> 4 then
    raise exception
      'The active entitlement version must contain exactly four tier configurations.';
  end if;

  select max(version)
  into v_max_version
  from public.subscription_entitlement_config_versions;

  if v_max_version >= 32767 then
    raise exception 'No subscription entitlement version numbers remain.';
  end if;

  v_new_version := v_max_version + 1;

  update public.subscription_entitlement_config_versions
  set status = 'retired'
  where version = v_active_version;

  insert into public.subscription_entitlement_config_versions (
    version,
    status,
    global_rules
  )
  values (
    v_new_version,
    'active',
    v_global_rules
  );

  insert into public.subscription_entitlement_configs (
    version,
    tier,
    parent_tier,
    features
  )
  select
    v_new_version,
    config.tier,
    config.parent_tier,
    jsonb_set(
      config.features,
      '{daily5.replacements_per_day}',
      case config.tier
        when 'free' then jsonb_build_object(
          'status', 'approved',
          'type', 'limit',
          'value', 0,
          'unit', 'profiles',
          'period', 'calendar_day',
          'reset_timezone', 'Africa/Johannesburg',
          'replacement_scope', 'one_profile_per_credit',
          'tracks_usage', true
        )
        when 'plus' then jsonb_build_object(
          'status', 'approved',
          'type', 'limit',
          'value', 0,
          'unit', 'profiles',
          'period', 'calendar_day',
          'reset_timezone', 'Africa/Johannesburg',
          'replacement_scope', 'one_profile_per_credit',
          'tracks_usage', true
        )
        when 'premium' then jsonb_build_object(
          'status', 'approved',
          'type', 'limit',
          'value', 10,
          'unit', 'profiles',
          'period', 'calendar_day',
          'reset_timezone', 'Africa/Johannesburg',
          'replacement_scope', 'one_profile_per_credit',
          'tracks_usage', true
        )
        when 'elite' then jsonb_build_object(
          'status', 'approved',
          'type', 'limit',
          'value', 20,
          'unit', 'profiles',
          'period', 'calendar_day',
          'reset_timezone', 'Africa/Johannesburg',
          'replacement_scope', 'one_profile_per_credit',
          'tracks_usage', true
        )
      end,
      true
    )
  from public.subscription_entitlement_configs as config
  where config.version = v_active_version;

  if (
    select count(*)
    from public.subscription_entitlement_configs
    where version = v_new_version
  ) <> 4 then
    raise exception 'The new entitlement version is incomplete.';
  end if;
end;
$migration$;

create or replace function public.daily5_replacement_period_start(
  p_timestamp timestamptz
)
returns date
language sql
stable
strict
set search_path = ''
as $$
  select (p_timestamp at time zone 'Africa/Johannesburg')::date;
$$;

revoke all on function public.daily5_replacement_period_start(timestamptz)
  from public, anon, authenticated;
grant execute on function public.daily5_replacement_period_start(timestamptz)
  to service_role;

alter table public.daily_five_replacement_requests
  add column if not exists response_snapshot jsonb;

create or replace function public.replace_daily_five_recommendation(
  p_user_id uuid,
  p_recommendation_id uuid,
  p_request_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_entitlements jsonb;
  v_rule jsonb;
  v_effective_tier text;
  v_limit integer;
  v_used integer;
  v_remaining integer;
  v_period_start date;
  v_existing_request public.daily_five_replacement_requests%rowtype;
  v_set_id uuid;
  v_recommendation public.daily_recommendations%rowtype;
  v_candidate_id uuid;
  v_candidate_profile jsonb;
  v_compatibility jsonb;
  v_replacement_id uuid;
  v_response_snapshot jsonb;
begin
  if p_user_id is null or p_recommendation_id is null or p_request_id is null then
    raise exception 'A user, recommendation, and request ID are required.'
      using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext(p_user_id::text)
  );

  v_period_start :=
    public.daily5_replacement_period_start(pg_catalog.clock_timestamp());

  select *
  into v_existing_request
  from public.daily_five_replacement_requests
  where user_id = p_user_id
    and request_id = p_request_id;
  if found then
    if v_existing_request.original_recommendation_id <> p_recommendation_id then
      raise exception 'The replacement request ID has already been used.'
        using errcode = '22023';
    end if;

    if v_existing_request.response_snapshot is null then
      v_entitlements := public.resolve_subscription_entitlements(p_user_id);
      v_effective_tier := v_entitlements->>'effectiveTier';
      v_rule := v_entitlements->'entitlements'->'daily5.replacements_per_day';
      v_limit := case
        when v_rule->>'status' = 'approved'
          and v_rule->>'type' = 'limit'
          and v_rule->>'value' ~ '^[0-9]+$'
          then (v_rule->>'value')::integer
        else 0
      end;

      select coalesce(usage.used, 0)
      into v_used
      from public.subscription_entitlement_usage as usage
      where usage.user_id = p_user_id
        and usage.feature_key = 'daily5.replacements_per_day'
        and usage.period_start = v_existing_request.period_start;
      v_used := coalesce(v_used, 0);
      v_remaining := greatest(0, v_limit - v_used);
      v_response_snapshot := jsonb_build_object(
        'success', true,
        'request_id', p_request_id,
        'effective_tier', v_effective_tier,
        'daily_allowance', v_limit,
        'used', v_used,
        'remaining', v_remaining,
        'replacement_recommendation_id',
          v_existing_request.replacement_recommendation_id,
        'usage_period', v_existing_request.period_start,
        'legacy_recovered', true
      );

      update public.daily_five_replacement_requests
      set response_snapshot = v_response_snapshot
      where user_id = p_user_id
        and request_id = p_request_id;
    else
      v_response_snapshot := v_existing_request.response_snapshot;
    end if;

    return v_response_snapshot || jsonb_build_object(
      'idempotent_replay', true
    );
  end if;

  v_entitlements := public.resolve_subscription_entitlements(p_user_id);
  v_effective_tier := v_entitlements->>'effectiveTier';
  if v_effective_tier not in ('free', 'plus', 'premium', 'elite') then
    raise exception 'The account subscription tier is invalid.'
      using errcode = 'P0001';
  end if;

  v_rule := v_entitlements->'entitlements'->'daily5.replacements_per_day';
  if not coalesce(
    v_rule->>'status' = 'approved'
    and v_rule->>'type' = 'limit'
    and v_rule->>'value' ~ '^[0-9]+$',
    false
  ) then
    raise exception 'Daily 5 replacements are not available for this account.'
      using errcode = '42501';
  end if;
  v_limit := (v_rule->>'value')::integer;
  if v_limit <= 0 then
    raise exception 'Daily 5 replacements are not available for this account.'
      using errcode = '42501';
  end if;

  v_set_id := public.ensure_daily_five(
    p_user_id,
    'Africa/Johannesburg'
  );
  select recommendation.*
  into v_recommendation
  from public.daily_recommendations as recommendation
  join public.daily_recommendation_sets as recommendation_set
    on recommendation_set.id = recommendation.set_id
  where recommendation.id = p_recommendation_id
    and recommendation.user_id = p_user_id
    and recommendation.set_id = v_set_id
    and recommendation.status = 'pending'
    and recommendation_set.expires_at > pg_catalog.clock_timestamp()
  for update of recommendation;
  if not found then
    raise exception 'This Daily 5 profile is no longer available.';
  end if;

  select
    replacement.user_id,
    replacement.profile,
    replacement.compatibility
  into v_candidate_id, v_candidate_profile, v_compatibility
  from (
    select
      candidate.user_id,
      candidate.profile,
      public.daily_five_compatibility(
        viewer.profile,
        candidate.profile
      ) as compatibility
    from public.dating_profiles as viewer
    join public.dating_profiles as candidate
      on candidate.user_id <> p_user_id
    left join public.user_privacy_settings as candidate_privacy
      on candidate_privacy.user_id = candidate.user_id
    where viewer.user_id = p_user_id
      and coalesce(candidate_privacy.discoverable, true)
      and coalesce(candidate_privacy.show_in_daily_five, true)
      and public.is_mutually_discoverable(p_user_id, candidate.user_id)
      and nullif(candidate.profile->'profile'->>'nickname', '') is not null
      and candidate.profile->'profile'->>'gender' is not null
      and (viewer.profile->'preferences'->'genders')
        ? case lower(candidate.profile->'profile'->>'gender')
            when 'woman' then 'Women'
            when 'man' then 'Men'
            when 'non-binary' then 'Non-binary people'
            else null
          end
      and (candidate.profile->'preferences'->'genders')
        ? case lower(viewer.profile->'profile'->>'gender')
            when 'woman' then 'Women'
            when 'man' then 'Men'
            when 'non-binary' then 'Non-binary people'
            else null
          end
      and extract(year from age(
        v_period_start,
        (candidate.profile->'profile'->>'birthday')::date
      )) between
        (viewer.profile->'preferences'->>'minAge')::integer
        and (viewer.profile->'preferences'->>'maxAge')::integer
      and extract(year from age(
        v_period_start,
        (viewer.profile->'profile'->>'birthday')::date
      )) between
        (candidate.profile->'preferences'->>'minAge')::integer
        and (candidate.profile->'preferences'->>'maxAge')::integer
      and jsonb_typeof(candidate.profile->'profile'->'photos') = 'array'
      and exists (
        select 1
        from jsonb_array_elements_text(
          case
            when jsonb_typeof(candidate.profile->'profile'->'photos') = 'array'
              then candidate.profile->'profile'->'photos'
            else '[]'::jsonb
          end
        ) as photo(path)
        where photo.path like candidate.user_id::text || '/%'
      )
      and not exists (
        select 1
        from public.daily_recommendations as existing
        where existing.set_id = v_set_id
          and existing.recommended_user_id = candidate.user_id
      )
      and not exists (
        select 1
        from public.discovery_actions as action
        where action.user_id = p_user_id
          and action.target_user_id = candidate.user_id
      )
      and not exists (
        select 1
        from public.hidden_profiles as hidden
        where hidden.user_id = p_user_id::text
          and hidden.hidden_user_id = candidate.user_id::text
      )
      and not exists (
        select 1
        from public.blocked_users as blocked
        where (blocked.blocker_id = p_user_id::text
          and blocked.blocked_id = candidate.user_id::text)
          or (blocked.blocker_id = candidate.user_id::text
          and blocked.blocked_id = p_user_id::text)
      )
  ) as replacement
  order by (replacement.compatibility->>'score')::numeric desc, random()
  limit 1;
  if v_candidate_id is null or v_compatibility->>'score' is null then
    raise exception 'No eligible replacement profile is available.';
  end if;

  insert into public.subscription_entitlement_usage as existing_usage (
    user_id,
    feature_key,
    period_start,
    used
  )
  values (
    p_user_id,
    'daily5.replacements_per_day',
    v_period_start,
    1
  )
  on conflict (user_id, feature_key, period_start) do update
  set used = existing_usage.used + 1,
      updated_at = pg_catalog.clock_timestamp()
  where existing_usage.used < v_limit
  returning used into v_used;
  if not found then
    raise exception 'You have used all Daily 5 replacement credits for today.'
      using errcode = 'P0001';
  end if;

  update public.daily_recommendations
  set status = 'archived',
      decided_at = pg_catalog.clock_timestamp()
  where id = p_recommendation_id
    and status = 'pending';
  if not found then
    raise exception 'This Daily 5 profile is no longer available.';
  end if;

  insert into public.daily_recommendations (
    set_id,
    user_id,
    recommended_user_id,
    position,
    compatibility_score,
    compatibility_confidence,
    compatibility_version,
    relationship_intentions_score,
    core_values_score,
    lifestyle_score,
    dating_dna_score,
    shared_interests_score,
    communication_score
  )
  values (
    v_set_id,
    p_user_id,
    v_candidate_id,
    v_recommendation.position,
    (v_compatibility->>'score')::integer,
    (v_compatibility->>'confidence')::integer,
    1,
    nullif(v_compatibility->>'relationship_intentions', '')::integer,
    nullif(v_compatibility->>'core_values', '')::integer,
    nullif(v_compatibility->>'lifestyle', '')::integer,
    nullif(v_compatibility->>'dating_dna', '')::integer,
    nullif(v_compatibility->>'shared_interests', '')::integer,
    nullif(v_compatibility->>'communication', '')::integer
  )
  returning id into v_replacement_id;

  v_remaining := greatest(0, v_limit - v_used);
  v_response_snapshot := jsonb_build_object(
    'success', true,
    'request_id', p_request_id,
    'effective_tier', v_effective_tier,
    'daily_allowance', v_limit,
    'used', v_used,
    'remaining', v_remaining,
    'replacement_recommendation_id', v_replacement_id,
    'usage_period', v_period_start,
    'legacy_recovered', false
  );

  insert into public.daily_five_replacement_requests (
    user_id,
    request_id,
    original_recommendation_id,
    replacement_recommendation_id,
    period_start,
    response_snapshot
  )
  values (
    p_user_id,
    p_request_id,
    p_recommendation_id,
    v_replacement_id,
    v_period_start,
    v_response_snapshot
  );

  return v_response_snapshot || jsonb_build_object(
    'idempotent_replay', false
  );
end;
$$;

revoke all on function public.replace_daily_five_recommendation(uuid, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.replace_daily_five_recommendation(uuid, uuid, uuid)
  to service_role;

do $postconditions$
declare
  v_active_version smallint;
  v_free jsonb;
  v_plus jsonb;
  v_premium jsonb;
  v_elite jsonb;
  v_function record;
  v_function_definition text;
  v_lock_position integer;
  v_period_position integer;
begin
  select version
  into v_active_version
  from public.subscription_entitlement_config_versions
  where status = 'active';

  if v_active_version is null
    or (select count(*) from public.subscription_entitlement_config_versions
        where status = 'active') <> 1
  then
    raise exception 'Exactly one active entitlement version must remain.';
  end if;

  select features->'daily5.replacements_per_day'
  into v_free
  from public.subscription_entitlement_configs
  where version = v_active_version and tier = 'free';
  select features->'daily5.replacements_per_day'
  into v_plus
  from public.subscription_entitlement_configs
  where version = v_active_version and tier = 'plus';
  select features->'daily5.replacements_per_day'
  into v_premium
  from public.subscription_entitlement_configs
  where version = v_active_version and tier = 'premium';
  select features->'daily5.replacements_per_day'
  into v_elite
  from public.subscription_entitlement_configs
  where version = v_active_version and tier = 'elite';

  if v_free->>'status' <> 'approved'
    or v_free->>'type' <> 'limit'
    or v_free->>'value' <> '0'
    or v_plus->>'status' <> 'approved'
    or v_plus->>'type' <> 'limit'
    or v_plus->>'value' <> '0'
    or v_premium->>'status' <> 'approved'
    or v_premium->>'type' <> 'limit'
    or v_premium->>'value' <> '10'
    or v_elite->>'status' <> 'approved'
    or v_elite->>'type' <> 'limit'
    or v_elite->>'value' <> '20'
    or v_free->>'reset_timezone' <> 'Africa/Johannesburg'
    or v_plus->>'reset_timezone' <> 'Africa/Johannesburg'
    or v_premium->>'reset_timezone' <> 'Africa/Johannesburg'
    or v_elite->>'reset_timezone' <> 'Africa/Johannesburg'
  then
    raise exception 'Daily 5 replacement entitlements do not match approved limits.';
  end if;

  select prosecdef, proconfig
  into v_function
  from pg_catalog.pg_proc as proc
  join pg_catalog.pg_namespace as namespace
    on namespace.oid = proc.pronamespace
  where namespace.nspname = 'public'
    and proc.proname = 'replace_daily_five_recommendation'
    and proc.oid =
      'public.replace_daily_five_recommendation(uuid,uuid,uuid)'::regprocedure;

  if not v_function.prosecdef
    or not coalesce(
      v_function.proconfig @> array['search_path=public, pg_temp'],
      false
    )
    or has_function_privilege(
      'anon',
      'public.replace_daily_five_recommendation(uuid,uuid,uuid)',
      'EXECUTE'
    )
    or has_function_privilege(
      'authenticated',
      'public.replace_daily_five_recommendation(uuid,uuid,uuid)',
      'EXECUTE'
    )
    or not has_function_privilege(
      'service_role',
      'public.replace_daily_five_recommendation(uuid,uuid,uuid)',
      'EXECUTE'
    )
  then
    raise exception 'Daily 5 replacement RPC security settings are invalid.';
  end if;

  select pg_catalog.pg_get_functiondef(
    'public.replace_daily_five_recommendation(uuid,uuid,uuid)'::regprocedure
  )
  into v_function_definition;
  v_lock_position := strpos(
    lower(v_function_definition),
    'pg_advisory_xact_lock'
  );
  v_period_position := strpos(
    lower(v_function_definition),
    'public.daily5_replacement_period_start(pg_catalog.clock_timestamp())'
  );
  if v_lock_position = 0
    or v_period_position = 0
    or v_lock_position >= v_period_position
    or position(
      'where existing_usage.used < v_limit'
      in lower(v_function_definition)
    ) = 0
    or position(
      '''remaining'', v_remaining'
      in lower(v_function_definition)
    ) = 0
  then
    raise exception
      'Daily 5 replacement locking, quota enforcement, or response snapshot is invalid.';
  end if;

  if not (
    select relrowsecurity
    from pg_catalog.pg_class
    where oid = 'public.daily_five_replacement_requests'::regclass
  )
    or has_table_privilege(
      'authenticated',
      'public.daily_five_replacement_requests',
      'SELECT'
    )
    or not has_table_privilege(
      'service_role',
      'public.daily_five_replacement_requests',
      'SELECT'
    )
  then
    raise exception 'Daily 5 replacement request ledger security is invalid.';
  end if;
end;
$postconditions$;
