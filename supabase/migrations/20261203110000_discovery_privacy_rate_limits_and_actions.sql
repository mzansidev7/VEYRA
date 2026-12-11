update public.subscription_entitlement_configs
set features = jsonb_set(
  features,
  '{privacy.incognito_mode}',
  '{"status":"approved","type":"boolean","value":true}'::jsonb,
  true
)
where version = 1
  and tier in ('free', 'plus', 'premium', 'elite');

update public.subscription_entitlement_config_versions
set global_rules = global_rules || jsonb_build_object(
  'explore.rapid_action_limit',
  jsonb_build_object(
    'status', 'approved',
    'type', 'limit',
    'limit', 30,
    'window_seconds', 60,
    'applies_to', 'all_tiers'
  )
)
where version = 1
  and status = 'active';

create index if not exists discovery_actions_explore_rate_limit_idx
  on public.discovery_actions (user_id, created_at desc)
  where source = 'explore';

create or replace function public.enforce_explore_rapid_action_limit(
  p_user_id uuid
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_limit integer;
  v_window_seconds integer;
  v_action_count integer;
  v_oldest_action timestamptz;
  v_now timestamptz := clock_timestamp();
  v_retry_after integer;
begin
  select
    (global_rules->'explore.rapid_action_limit'->>'limit')::integer,
    (global_rules->'explore.rapid_action_limit'->>'window_seconds')::integer
  into v_limit, v_window_seconds
  from public.subscription_entitlement_config_versions
  where status = 'active';

  if v_limit is null or v_limit < 1
    or v_window_seconds is null or v_window_seconds < 1
  then
    raise exception 'Explore rapid-action protection is not configured.'
      using errcode = 'P0001';
  end if;

  select count(*)::integer, min(action.created_at)
  into v_action_count, v_oldest_action
  from public.discovery_actions as action
  where action.user_id = p_user_id
    and action.source = 'explore'
    and action.created_at > v_now - make_interval(secs => v_window_seconds);

  if v_action_count >= v_limit then
    v_retry_after := greatest(
      1,
      ceil(extract(epoch from (
        v_oldest_action + make_interval(secs => v_window_seconds) - v_now
      )))::integer
    );
    raise exception 'Explore rapid-action limit reached.'
      using
        errcode = 'P4290',
        detail = v_retry_after::text;
  end if;
end;
$$;

revoke all on function public.enforce_explore_rapid_action_limit(uuid)
  from public, anon, authenticated;
grant execute on function public.enforce_explore_rapid_action_limit(uuid)
  to service_role;

do $migration$
declare
  v_signature regprocedure :=
    'public.record_explore_action(uuid,uuid,text,text,integer,text)'::regprocedure;
  v_definition text;
  v_updated text;
begin
  v_definition := pg_get_functiondef(v_signature);
  v_updated := v_definition;
  if position(
    'if p_action not in (''like'', ''superlike'', ''pass'') then'
    in lower(v_updated)
  ) > 0 then
    v_updated := replace(
      v_updated,
      'if p_action not in (''like'', ''superlike'', ''pass'') then',
      'if p_action not in (''like'', ''superlike'', ''pass'', ''priority_like'') then'
    );
  end if;
  if position('if p_action = ''priority_like''' in lower(v_updated)) = 0 then
    v_updated := replace(
      v_updated,
      'v_entitlements := public.resolve_subscription_entitlements(p_user_id);',
      $replacement$v_entitlements := public.resolve_subscription_entitlements(p_user_id);
  if p_action = 'priority_like'
    and not coalesce(
      v_entitlements->'entitlements'->'discovery.priority_likes'->>'status'
        = 'approved'
      and v_entitlements->'entitlements'->'discovery.priority_likes'->>'type'
        = 'boolean'
      and v_entitlements->'entitlements'->'discovery.priority_likes'->>'value'
        = 'true',
      false
    )
  then
    raise exception 'Priority Likes are not available for this account.'
      using errcode = '42501';
  end if;$replacement$
    );
  end if;
  if position(
    'perform public.enforce_explore_rapid_action_limit(p_user_id)'
    in lower(v_updated)
  ) = 0 then
    v_updated := replace(
      v_updated,
      'perform pg_advisory_xact_lock(hashtext(p_user_id::text));',
      $replacement$perform pg_advisory_xact_lock(hashtext(p_user_id::text));
  perform public.enforce_explore_rapid_action_limit(p_user_id);$replacement$
    );
  end if;

  if position('priority_like' in lower(v_updated)) = 0
    or position(
      'public.enforce_explore_rapid_action_limit(p_user_id)'
      in lower(v_updated)
    ) = 0
  then
    raise exception 'Could not add guarded Explore actions and rapid-action protection to %.',
      v_signature;
  end if;

  if v_updated <> v_definition then
    execute v_updated;
  end if;
  revoke all on function public.record_explore_action(
    uuid, uuid, text, text, integer, text
  ) from public, anon, authenticated;
  grant execute on function public.record_explore_action(
    uuid, uuid, text, text, integer, text
  ) to service_role;
end;
$migration$;

alter table public.daily_recommendations
  drop constraint if exists daily_recommendations_status_check,
  add constraint daily_recommendations_status_check
    check (
      status in (
        'pending', 'liked', 'superliked', 'priority_liked', 'passed', 'archived'
      )
    );

alter table public.daily_recommendations
  drop constraint if exists daily_recommendations_set_id_position_key;
drop index if exists public.daily_recommendations_set_position_idx;
create unique index if not exists daily_recommendations_set_position_active_idx
  on public.daily_recommendations (set_id, position)
  where status <> 'archived';

alter table public.discovery_actions
  drop constraint if exists discovery_actions_action_check,
  add constraint discovery_actions_action_check
    check (action in ('like', 'superlike', 'priority_like', 'pass'));

create table if not exists public.daily_five_replacement_requests (
  user_id uuid not null references auth.users (id) on delete cascade,
  request_id uuid not null,
  original_recommendation_id uuid not null
    references public.daily_recommendations (id) on delete cascade,
  replacement_recommendation_id uuid not null
    references public.daily_recommendations (id) on delete cascade,
  period_start date not null,
  created_at timestamptz not null default now(),
  primary key (user_id, request_id)
);

alter table public.daily_five_replacement_requests enable row level security;
revoke all on public.daily_five_replacement_requests from public, anon, authenticated;
grant all on public.daily_five_replacement_requests to service_role;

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
  v_limit integer;
  v_used integer;
  v_period_start date :=
    (clock_timestamp() at time zone 'Africa/Johannesburg')::date;
  v_existing_request public.daily_five_replacement_requests%rowtype;
  v_set_id uuid;
  v_recommendation public.daily_recommendations%rowtype;
  v_candidate_id uuid;
  v_candidate_profile jsonb;
  v_compatibility jsonb;
  v_replacement_id uuid;
begin
  if p_user_id is null or p_recommendation_id is null or p_request_id is null then
    raise exception 'A user, recommendation, and request ID are required.'
      using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_user_id::text));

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
    return jsonb_build_object(
      'success', true,
      'replacement_recommendation_id',
        v_existing_request.replacement_recommendation_id,
      'used', (
        select usage.used
        from public.subscription_entitlement_usage as usage
        where usage.user_id = p_user_id
          and usage.feature_key = 'daily5.replacements_per_day'
          and usage.period_start = v_existing_request.period_start
      ),
      'limit', 10
    );
  end if;

  v_entitlements := public.resolve_subscription_entitlements(p_user_id);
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
    and recommendation_set.expires_at > clock_timestamp()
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
        (clock_timestamp() at time zone 'Africa/Johannesburg')::date,
        (candidate.profile->'profile'->>'birthday')::date
      )) between
        (viewer.profile->'preferences'->>'minAge')::integer
        and (viewer.profile->'preferences'->>'maxAge')::integer
      and extract(year from age(
        (clock_timestamp() at time zone 'Africa/Johannesburg')::date,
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
      updated_at = clock_timestamp()
  where existing_usage.used < v_limit
  returning used into v_used;
  if not found then
    raise exception 'You have used all Daily 5 replacement credits for today.'
      using errcode = 'P0001';
  end if;

  update public.daily_recommendations
  set status = 'archived',
      decided_at = clock_timestamp()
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

  insert into public.daily_five_replacement_requests (
    user_id,
    request_id,
    original_recommendation_id,
    replacement_recommendation_id,
    period_start
  )
  values (
    p_user_id,
    p_request_id,
    p_recommendation_id,
    v_replacement_id,
    v_period_start
  );

  return jsonb_build_object(
    'success', true,
    'replacement_recommendation_id', v_replacement_id,
    'used', v_used,
    'limit', v_limit
  );
end;
$$;

revoke all on function public.replace_daily_five_recommendation(uuid, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.replace_daily_five_recommendation(uuid, uuid, uuid)
  to service_role;

do $migration$
declare
  v_signature regprocedure :=
    'public.record_daily_five_action(uuid,uuid,text)'::regprocedure;
  v_definition text;
  v_updated text;
begin
  v_definition := pg_get_functiondef(v_signature);
  v_updated := v_definition;
  if position('v_entitlements jsonb;' in lower(v_updated)) = 0 then
    v_updated := replace(
      v_updated,
      '  v_status text;',
      '  v_status text;' || E'\n  v_entitlements jsonb;'
    );
  end if;
  if position(
    'if p_action not in (''like'', ''superlike'', ''pass'') then'
    in lower(v_updated)
  ) > 0 then
    v_updated := replace(
      v_updated,
      'if p_action not in (''like'', ''superlike'', ''pass'') then',
      'if p_action not in (''like'', ''superlike'', ''priority_like'', ''pass'') then'
    );
  end if;
  if position('if p_action = ''priority_like'' then' in lower(v_updated)) = 0 then
    v_updated := replace(
      v_updated,
      'begin' || E'\n  if p_action not in',
      $replacement$begin
  if p_action = 'priority_like' then
    v_entitlements := public.resolve_subscription_entitlements(p_user_id);
    if not coalesce(
      v_entitlements->'entitlements'->'discovery.priority_likes'->>'status'
        = 'approved'
      and v_entitlements->'entitlements'->'discovery.priority_likes'->>'type'
        = 'boolean'
      and v_entitlements->'entitlements'->'discovery.priority_likes'->>'value'
        = 'true',
      false
    )
    then
      raise exception 'Priority Likes are not available for this account.'
        using errcode = '42501';
    end if;
  end if;
  if p_action not in$replacement$
    );
  end if;
  if position(
    'when ''priority_like'' then ''priority_liked'''
    in lower(v_updated)
  ) = 0 then
    v_updated := replace(
      v_updated,
      'when ''superlike'' then ''superliked''',
      'when ''superlike'' then ''superliked''' || E'\n    when ''priority_like'' then ''priority_liked'''
    );
  end if;
  if position('priority_like' in lower(v_updated)) = 0
    or position('v_entitlements jsonb;' in lower(v_updated)) = 0
  then
    raise exception 'Could not add Elite Priority Like enforcement to %.',
      v_signature;
  end if;
  if v_updated <> v_definition then
    execute v_updated;
  end if;
  revoke all on function public.record_daily_five_action(uuid, uuid, text)
    from public, anon, authenticated;
  grant execute on function public.record_daily_five_action(uuid, uuid, text)
    to service_role;
end;
$migration$;

do $migration$
declare
  v_signature regprocedure :=
    'public.get_daily_five_feed(uuid,text)'::regprocedure;
  v_definition text;
  v_updated text;
begin
  v_definition := pg_get_functiondef(v_signature);
  v_updated := v_definition;
  if position(
    'action.action in (''like'', ''superlike'')'
    in lower(v_updated)
  ) > 0 then
    v_updated := replace(
      v_updated,
      'action.action in (''like'', ''superlike'')',
      'action.action in (''like'', ''superlike'', ''priority_like'')'
    );
  end if;
  if position(
    'action.action in (''like'', ''superlike'', ''priority_like'')'
    in lower(v_updated)
  ) = 0
  then
    raise exception 'Could not include Priority Likes in the Daily 5 Likes list.';
  end if;
  if v_updated <> v_definition then
    execute v_updated;
  end if;
  revoke all on function public.get_daily_five_feed(uuid, text)
    from public, anon, authenticated;
  grant execute on function public.get_daily_five_feed(uuid, text)
    to service_role;
end;
$migration$;

do $migration$
declare
  v_signature regprocedure := 'public.sync_discovery_like()'::regprocedure;
  v_definition text;
  v_updated text;
begin
  v_definition := pg_get_functiondef(v_signature);
  v_updated := v_definition;
  if position(
    'if new.action not in (''like'', ''superlike'') then'
    in lower(v_updated)
  ) > 0 then
    v_updated := replace(
      v_updated,
      'if new.action not in (''like'', ''superlike'') then',
      'if new.action not in (''like'', ''superlike'', ''priority_like'') then'
    );
  end if;
  if position('priority_like' in lower(v_updated)) = 0
  then
    raise exception 'Could not enable Priority Likes in the existing like/match pipeline.';
  end if;
  if v_updated <> v_definition then
    execute v_updated;
  end if;
  revoke all on function public.sync_discovery_like()
    from public, anon, authenticated;
  grant execute on function public.sync_discovery_like()
    to service_role;
end;
$migration$;

do $migration$
declare
  v_signature regprocedure := 'public.get_likes_feed(uuid,text)'::regprocedure;
  v_definition text;
  v_updated text;
begin
  v_definition := pg_get_functiondef(v_signature);
  v_updated := v_definition;
  if position('v_incoming jsonb;' in lower(v_updated)) = 0 then
    v_updated := replace(
      v_updated,
      '  v_incoming_access boolean;',
      '  v_incoming_access boolean;' || E'\n  v_incoming jsonb;'
    );
  end if;
  if position('into v_incoming' in lower(v_updated)) = 0 then
    v_updated := replace(
      v_updated,
      'v_feed := public.get_likes_feed_unfiltered(p_user_id, p_timezone);',
      $replacement$v_feed := public.get_likes_feed_unfiltered(p_user_id, p_timezone);
    select coalesce(
      jsonb_agg(
        item.value || jsonb_build_object(
          'priority',
          exists (
            select 1
            from public.discovery_actions as action
            where action.user_id = (item.value->>'candidate_id')::uuid
              and action.target_user_id = p_user_id
              and action.action = 'priority_like'
          )
        )
        order by
          exists (
            select 1
            from public.discovery_actions as action
            where action.user_id = (item.value->>'candidate_id')::uuid
              and action.target_user_id = p_user_id
              and action.action = 'priority_like'
          ) desc,
          (item.value->>'created_at')::timestamptz desc
      ),
      '[]'::jsonb
    )
    into v_incoming
    from jsonb_array_elements(v_feed->'incoming') as item(value);
    v_feed := jsonb_set(v_feed, '{incoming}', v_incoming, true);$replacement$
    );
  end if;
  if position('priority' in lower(v_updated)) = 0
    or position('into v_incoming' in lower(v_updated)) = 0
  then
    raise exception 'Could not expose recipient-side Priority Like status.';
  end if;
  if v_updated <> v_definition then
    execute v_updated;
  end if;
  revoke all on function public.get_likes_feed(uuid, text)
    from public, anon, authenticated;
  grant execute on function public.get_likes_feed(uuid, text)
    to service_role;
end;
$migration$;
