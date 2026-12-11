  do $migration$
  declare
    v_signature regprocedure :=
      'public.resolve_subscription_entitlements(uuid)'::regprocedure;
    v_definition text;
    v_updated text;
  begin
    v_definition := pg_get_functiondef(v_signature);
    v_updated := regexp_replace(
      v_definition,
      $pattern$join public\.plans as plan[[:space:]]+on plan\.id = case[[:space:]]+when subscription\.current_period_end is not null[[:space:]]+and subscription\.current_period_end <= pg_catalog\.now\(\)[[:space:]]+then free_plan\.id[[:space:]]+else coalesce\(subscription\.plan_id, free_plan\.id\)[[:space:]]+end$pattern$,
      'join public.plans as plan on plan.id = coalesce(subscription.plan_id, free_plan.id)',
      'i'
    );
    v_updated := regexp_replace(
      v_updated,
      $pattern$when subscription\.status in \('active', 'past_due', 'cancelled'\)[[:space:]]+and subscription\.current_period_end <= pg_catalog\.now\(\)[[:space:]]+then 'expired'[[:space:]]+else coalesce\(subscription\.status, 'active'\)$pattern$,
      $replacement$when subscription.status in ('active', 'past_due', 'cancelled')
            and subscription.current_period_end <= pg_catalog.now()
            then 'expired'
          when plan.tier <> 'free'
            and subscription.status in ('active', 'past_due', 'cancelled')
            and (
              subscription.current_period_start is null
              or subscription.current_period_start > pg_catalog.now()
              or subscription.current_period_end is null
            )
            then 'pending'
          else coalesce(subscription.status, 'active')$replacement$,
      'i'
    );

    if position(
        'on plan.id = coalesce(subscription.plan_id, free_plan.id)'
        in lower(v_updated)
      ) = 0
      or position(
        'subscription.current_period_end is not null' in lower(v_updated)
      ) > 0
      or position('then ''pending''' in lower(v_updated)) = 0
    then
      raise exception
        'Could not correct subscription period resolution in %', v_signature;
    end if;

    execute v_updated;
    revoke all on function public.resolve_subscription_entitlements(uuid)
      from public, anon, authenticated;
    grant execute on function public.resolve_subscription_entitlements(uuid)
      to service_role;
  end;
  $migration$;

  do $migration$
  begin
    if to_regprocedure(
      'public.get_likes_feed_unfiltered(uuid,text)'
    ) is null then
      if to_regprocedure('public.get_likes_feed(uuid,text)') is null then
        raise exception 'Neither the original Likes feed nor its helper exists.';
      end if;
      execute 'alter function public.get_likes_feed(uuid, text)
        rename to get_likes_feed_unfiltered';
    end if;
  end;
  $migration$;

  revoke all on function public.get_likes_feed_unfiltered(uuid, text)
    from public, anon, authenticated;
  grant execute on function public.get_likes_feed_unfiltered(uuid, text)
    to service_role;

  create or replace function public.get_likes_feed(
    p_user_id uuid,
    p_timezone text
  )
  returns jsonb
  language plpgsql
  security definer
  set search_path = public, pg_temp
  as $$
  declare
    v_entitlements jsonb;
    v_feed jsonb;
    v_incoming_access boolean;
  begin
    if p_user_id is null then
      raise exception 'A user is required.'
        using errcode = '22023';
    end if;

    v_entitlements := public.resolve_subscription_entitlements(p_user_id);
    v_incoming_access := coalesce(
      v_entitlements->'entitlements'->'likes.incoming'->>'status' = 'approved'
      and v_entitlements->'entitlements'->'likes.incoming'->>'type' = 'boolean'
      and v_entitlements->'entitlements'->'likes.incoming'->>'value' = 'true',
      false
    );
    v_feed := public.get_likes_feed_unfiltered(p_user_id, p_timezone);

    if jsonb_typeof(v_feed) <> 'object' then
      raise exception 'The Likes feed could not be prepared.';
    end if;
    if not v_incoming_access then
      v_feed := jsonb_set(v_feed, '{incoming}', '[]'::jsonb, true);
    end if;

    return v_feed || jsonb_build_object(
      'incoming_access', v_incoming_access
    );
  end;
  $$;

  revoke all on function public.get_likes_feed(uuid, text)
    from public, anon, authenticated;
  grant execute on function public.get_likes_feed(uuid, text)
    to service_role;

  do $migration$
  begin
    if to_regprocedure(
      'public.get_profile_visitors_unfiltered(uuid,text)'
    ) is null then
      if to_regprocedure('public.get_profile_visitors(uuid,text)') is null then
        raise exception 'Neither the original profile visitors function nor its helper exists.';
      end if;
      execute 'alter function public.get_profile_visitors(uuid, text)
        rename to get_profile_visitors_unfiltered';
    end if;
  end;
  $migration$;

  revoke all on function public.get_profile_visitors_unfiltered(uuid, text)
    from public, anon, authenticated;
  grant execute on function public.get_profile_visitors_unfiltered(uuid, text)
    to service_role;

  create or replace function public.get_profile_visitors(
    p_user_id uuid,
    p_timezone text
  )
  returns jsonb
  language plpgsql
  security definer
  set search_path = public, pg_temp
  as $$
  declare
    v_entitlements jsonb;
    v_history_rule jsonb;
    v_history_days integer;
    v_history_enabled boolean;
    v_all_visitors jsonb;
    v_visitors jsonb;
    v_has_older_history boolean;
    v_cutoff timestamptz;
  begin
    v_entitlements := public.resolve_subscription_entitlements(p_user_id);
    v_history_rule :=
      v_entitlements->'entitlements'->'profile.visitor_history_days';
    if not coalesce(
      v_history_rule->>'status' = 'approved'
      and v_history_rule->>'type' = 'retention'
      and v_history_rule->>'value' ~ '^[0-9]+$',
      false
    )
    then
      raise exception 'Visitor history entitlement is unavailable.'
        using errcode = 'P0001';
    end if;
    v_history_days := (v_history_rule->>'value')::integer;

    select privacy.profile_visitor_history_enabled
    into v_history_enabled
    from public.user_privacy_settings as privacy
    where privacy.user_id = p_user_id;
    if not coalesce(v_history_enabled, true) then
      return jsonb_build_object(
        'visitors', '[]'::jsonb,
        'has_older_history', false
      );
    end if;

    v_all_visitors :=
      public.get_profile_visitors_unfiltered(p_user_id, p_timezone);
    if jsonb_typeof(v_all_visitors) <> 'array' then
      raise exception 'The profile visitors response was invalid.';
    end if;
    v_cutoff := pg_catalog.now() - make_interval(days => v_history_days);

    select
      coalesce(
        jsonb_agg(visitor.value order by visitor.ordinality) filter (
          where (visitor.value->>'viewed_at')::timestamptz >= v_cutoff
        ),
        '[]'::jsonb
      ),
      coalesce(
        bool_or(
          (visitor.value->>'viewed_at')::timestamptz < v_cutoff
        ),
        false
      )
    into v_visitors, v_has_older_history
    from jsonb_array_elements(v_all_visitors)
      with ordinality as visitor(value, ordinality);

    return jsonb_build_object(
      'visitors', v_visitors,
      'has_older_history', v_has_older_history
    );
  end;
  $$;

  revoke all on function public.get_profile_visitors(uuid, text)
    from public, anon, authenticated;
  grant execute on function public.get_profile_visitors(uuid, text)
    to service_role;

  do $migration$
  begin
    if to_regprocedure(
      'public.respond_to_received_like_unrestricted(uuid,uuid,text)'
    ) is null then
      if to_regprocedure(
        'public.respond_to_received_like(uuid,uuid,text)'
      ) is null then
        raise exception 'Neither the original incoming-Like response function nor its helper exists.';
      end if;
      execute 'alter function public.respond_to_received_like(uuid, uuid, text)
        rename to respond_to_received_like_unrestricted';
    end if;
  end;
  $migration$;

  revoke all on function public.respond_to_received_like_unrestricted(
    uuid, uuid, text
  ) from public, anon, authenticated;
  grant execute on function public.respond_to_received_like_unrestricted(
    uuid, uuid, text
  ) to service_role;

  create or replace function public.respond_to_received_like(
    p_user_id uuid,
    p_sender_id uuid,
    p_action text
  )
  returns jsonb
  language plpgsql
  security definer
  set search_path = public, pg_temp
  as $$
  declare
    v_entitlements jsonb;
    v_rule jsonb;
  begin
    v_entitlements := public.resolve_subscription_entitlements(p_user_id);
    v_rule := v_entitlements->'entitlements'->'likes.incoming';
    if not coalesce(
      v_rule->>'status' = 'approved'
      and v_rule->>'type' = 'boolean'
      and v_rule->>'value' = 'true',
      false
    )
    then
      raise exception 'Plus or a higher membership is required to respond to incoming Likes.'
        using errcode = '42501';
    end if;

    if exists (
      select 1
      from public.hidden_profiles as hidden
      where hidden.user_id = p_user_id::text
        and hidden.hidden_user_id = p_sender_id::text
    ) then
      raise exception 'This incoming like is no longer available.';
    end if;

    return public.respond_to_received_like_unrestricted(
      p_user_id,
      p_sender_id,
      p_action
    );
  end;
  $$;

  revoke all on function public.respond_to_received_like(uuid, uuid, text)
    from public, anon, authenticated;
  grant execute on function public.respond_to_received_like(uuid, uuid, text)
    to service_role;

  do $migration$
  declare
    v_signature regprocedure :=
      'public.respond_to_profile_visitor(uuid,uuid,text)'::regprocedure;
    v_definition text;
    v_updated text;
  begin
    v_definition := pg_get_functiondef(v_signature);
    v_updated := v_definition;
    if position('v_history_rule jsonb;' in lower(v_definition)) = 0 then
      v_updated := replace(
        v_updated,
        $needle$  v_matched boolean;
begin$needle$,
        $replacement$  v_matched boolean;
    v_entitlements jsonb;
    v_history_rule jsonb;
    v_history_days integer;
  begin$replacement$
      );
    end if;
    if position(
      'v_entitlements := public.resolve_subscription_entitlements'
      in lower(v_updated)
    ) = 0 then
      v_updated := replace(
        v_updated,
        $needle$  perform pg_advisory_xact_lock(
    hashtext(least(p_user_id::text, p_visitor_id::text) || ':' ||
      greatest(p_user_id::text, p_visitor_id::text))
  );$needle$,
        $replacement$  v_entitlements := public.resolve_subscription_entitlements(p_user_id);
    v_history_rule :=
      v_entitlements->'entitlements'->'profile.visitor_history_days';
    if not coalesce(
      v_history_rule->>'status' = 'approved'
      and v_history_rule->>'type' = 'retention'
      and v_history_rule->>'value' ~ '^[0-9]+$',
      false
    )
    then
      raise exception 'Visitor history entitlement is unavailable.'
        using errcode = 'P0001';
    end if;
    v_history_days := (v_history_rule->>'value')::integer;

    perform pg_advisory_xact_lock(
      hashtext(least(p_user_id::text, p_visitor_id::text) || ':' ||
        greatest(p_user_id::text, p_visitor_id::text))
    );$replacement$
      );
    end if;
    if position(
      'profile_view.last_viewed_at >=' in lower(v_updated)
    ) = 0 then
      v_updated := replace(
        v_updated,
        $needle$      and profile_view.owner_action = 'pending'$needle$,
        $replacement$      and profile_view.owner_action = 'pending'
        and profile_view.last_viewed_at >=
          now() - make_interval(days => v_history_days)$replacement$
      );
    end if;
    if position(
      'owner_privacy.profile_visitor_history_enabled' in lower(v_updated)
    ) = 0 then
      v_updated := regexp_replace(
        v_updated,
        $pattern$([[:space:]]+\))[[:space:]]+then([[:space:]]+raise exception 'This profile visitor is no longer available\.';)$pattern$,
        $replacement$\1 or not coalesce((
      select owner_privacy.profile_visitor_history_enabled
      from public.user_privacy_settings as owner_privacy
      where owner_privacy.user_id = p_user_id
    ), true) then\2$replacement$,
        'n'
      );
    end if;

    if position('v_history_days' in lower(v_updated)) = 0
      or position(
        'profile_view.last_viewed_at >=' in lower(v_updated)
      ) = 0
      or position(
        'owner_privacy.profile_visitor_history_enabled' in lower(v_updated)
      ) = 0
    then
      raise exception
        'Could not enforce visitor-history access in %', v_signature;
    end if;

    execute v_updated;
    revoke all on function public.respond_to_profile_visitor(uuid, uuid, text)
      from public, anon, authenticated;
    grant execute on function public.respond_to_profile_visitor(uuid, uuid, text)
      to service_role;
  end;
  $migration$;

  do $migration$
  declare
    v_signature regprocedure :=
      'public.get_explore_feed_with_fallback(uuid,text,integer,text)'::regprocedure;
    v_definition text;
    v_updated text;
    v_filter_start integer;
    v_next_filter_start integer;
  begin
    v_definition := pg_get_functiondef(v_signature);
    v_updated := v_definition;
    v_filter_start := strpos(
      lower(v_updated),
      'and jsonb_typeof(candidate.profile->''profile''->''photos'') = ''array'''
    );
    if v_filter_start > 0 then
      v_next_filter_start := strpos(
        substr(lower(v_updated), v_filter_start),
        'and not exists ('
      );
      if v_next_filter_start = 0 then
        raise exception
          'Could not remove the legacy Explore photo filter in %', v_signature;
      end if;
      v_next_filter_start := v_filter_start + v_next_filter_start - 1;
      v_updated :=
        substr(v_updated, 1, v_filter_start - 1)
        || substr(v_updated, v_next_filter_start);
    end if;
    if position('v_page_size integer := 20;' in lower(v_definition)) = 0 then
      v_updated := replace(
        v_updated,
        $needle$  v_remaining integer;$needle$,
        $replacement$  v_remaining integer;
    v_page_size integer := 20;
    v_is_unlimited boolean := false;
    v_entitlements jsonb;$replacement$
      );
    end if;
    if position(
      'v_entitlements := public.resolve_subscription_entitlements'
      in lower(v_updated)
    ) = 0 then
      v_updated := regexp_replace(
        v_updated,
        $pattern$begin([[:space:]]+)if not exists \(select 1 from pg_timezone_names where name = p_timezone\) then$pattern$,
        $replacement$begin\1v_entitlements := public.resolve_subscription_entitlements(p_user_id);
  v_is_unlimited := coalesce(
      v_entitlements->'entitlements'->'discovery.explore.likes_mode'->>'status'
        = 'approved'
      and v_entitlements->'entitlements'->'discovery.explore.likes_mode'->>'value'
        = 'fair_use_unlimited',
      false
    );
  if not exists (select 1 from pg_timezone_names where name = p_timezone) then$replacement$,
        'i'
      );
    end if;
    v_updated := replace(
      v_updated,
      $needle$  if p_radius_km is null or p_radius_km not between 5 and 200 then$needle$,
      $replacement$  if p_radius_km is null
      or (p_radius_km <> 0 and (
        p_radius_km not between 5 and 500
        or mod(p_radius_km, 5) <> 0
      )) then$replacement$
    );
    v_updated := replace(
      v_updated,
      $needle$  if p_radius_km is null or p_radius_km not in (0, 5, 10, 25, 50, 100, 200, 500) then$needle$,
      $replacement$  if p_radius_km is null
      or (p_radius_km <> 0 and (
        p_radius_km not between 5 and 500
        or mod(p_radius_km, 5) <> 0
      )) then$replacement$
    );
    v_updated := replace(
      v_updated,
      $needle$Explore radius must be between 5 and 200 km.$needle$,
      $replacement$Explore radius must be 5 to 500 km in 5 km increments or Anywhere.$replacement$
    );
    v_updated := replace(
      v_updated,
      $needle$Explore radius must be 5, 10, 25, 50, 100, 200, 500 km or Anywhere.$needle$,
      $replacement$Explore radius must be 5 to 500 km in 5 km increments or Anywhere.$replacement$
    );
    v_updated := replace(
      v_updated,
      $needle$  select greatest(
      0,
      20 - count(*)::integer
    )
    into v_remaining$needle$,
      $replacement$  select case
      when v_is_unlimited then null
      else greatest(0, 20 - count(*)::integer)
    end
    into v_remaining$replacement$
    );
    v_updated := replace(
      v_updated,
      $needle$date_trunc('day', now() at time zone p_timezone) at time zone p_timezone$needle$,
      $replacement$date_trunc('day', now() at time zone 'Africa/Johannesburg') at time zone 'Africa/Johannesburg'$replacement$
    );
    v_updated := regexp_replace(
      v_updated,
      $pattern$date_trunc\('day', now\(\) at time zone 'Africa/Johannesburg'\)[[:space:]]+at time zone p_timezone$pattern$,
      $replacement$date_trunc('day', now() at time zone 'Africa/Johannesburg') at time zone 'Africa/Johannesburg'$replacement$,
      'g'
    );
    v_updated := replace(
      v_updated,
      $needle$(date_trunc('day', now() at time zone p_timezone) + interval '1 day') at time zone p_timezone$needle$,
      $replacement$(date_trunc('day', now() at time zone 'Africa/Johannesburg') + interval '1 day') at time zone 'Africa/Johannesburg'$replacement$
    );
    v_updated := regexp_replace(
      v_updated,
      $pattern$\(date_trunc\('day', now\(\) at time zone 'Africa/Johannesburg'\)[[:space:]]*\+[[:space:]]*interval '1 day'\)[[:space:]]+at time zone p_timezone$pattern$,
      $replacement$(date_trunc('day', now() at time zone 'Africa/Johannesburg') + interval '1 day') at time zone 'Africa/Johannesburg'$replacement$,
      'g'
    );
    v_updated := regexp_replace(
      v_updated,
      $pattern$(\+ interval '1 day'\)[[:space:]]+at time zone )p_timezone$pattern$,
      $replacement$\1'Africa/Johannesburg'$replacement$,
      'g'
    );
    v_updated := replace(
      v_updated,
      $needle$'remaining_decisions', v_remaining$needle$,
      $replacement$'remaining_decisions',
      case when v_is_unlimited then null else v_remaining end$replacement$
    );
    v_updated := regexp_replace(
      v_updated,
      $pattern$date_trunc\('day', now\(\) at time zone p_timezone\)([[:space:]]*\+[[:space:]]*interval '1 day')$pattern$,
      $replacement$date_trunc('day', now() at time zone 'Africa/Johannesburg')\1$replacement$,
      'g'
    );
    v_updated := replace(
      v_updated,
      $needle$'daily_limit', 20$needle$,
      $replacement$'daily_limit',
      case when v_is_unlimited then null else 20 end$replacement$
    );
    v_updated := replace(
      v_updated,
      $needle$    limit v_remaining$needle$,
      $replacement$    limit case
        when v_is_unlimited then v_page_size
        else v_remaining
      end$replacement$
    );

    if position('v_is_unlimited' in lower(v_updated)) = 0
      or position(
        'v_entitlements := public.resolve_subscription_entitlements'
        in lower(v_updated)
      ) = 0
      or position('v_is_unlimited := coalesce' in lower(v_updated)) = 0
      or position('v_page_size' in lower(v_updated)) = 0
      or position(
        'africa/johannesburg' in lower(v_updated)
      ) = 0
      or position('case when v_is_unlimited then null' in lower(v_updated)) = 0
      or position('p_radius_km <> 0 and' in lower(v_updated)) = 0
      or position(
        'p_radius_km not between 5 and 500'
        in lower(v_updated)
      ) = 0
      or position(
        'mod(p_radius_km, 5) <> 0'
        in lower(v_updated)
      ) = 0
      or position(
        'limit case'
        in lower(v_updated)
      ) = 0
      or position(
        'when v_is_unlimited then v_page_size'
        in lower(v_updated)
      ) = 0
      or position(
        'date_trunc(''day'', now() at time zone p_timezone)'
        in lower(v_updated)
      ) > 0
      or position(
        'date_trunc(''day'', now() at time zone ''africa/johannesburg'') at time zone p_timezone'
        in lower(v_updated)
      ) > 0
      or lower(v_updated) ~
        $pattern$interval '1 day'\)[[:space:]]+at time zone p_timezone$pattern$
      or not (lower(v_updated) ~
        $pattern$interval '1 day'\)[[:space:]]+at time zone 'africa/johannesburg'$pattern$)
      or position(
        'photo.path like candidate.user_id::text' in lower(v_updated)
      ) > 0
    then
      raise exception
        'Could not enforce unlimited Explore access in %', v_signature;
    end if;

    execute v_updated;
    revoke all on function public.get_explore_feed_with_fallback(
      uuid, text, integer, text
    ) from public, anon, authenticated;
    grant execute on function public.get_explore_feed_with_fallback(
      uuid, text, integer, text
    ) to service_role;
  end;
  $migration$;

  do $migration$
  declare
    v_signature regprocedure :=
      'public.record_explore_action(uuid,uuid,text,text,integer,text)'::regprocedure;
    v_definition text;
    v_updated text;
  begin
    v_definition := pg_get_functiondef(v_signature);
    v_updated := v_definition;
    if position('v_is_unlimited boolean := false;' in lower(v_updated)) = 0 then
      v_updated := replace(
        v_updated,
        $needle$  v_action_count integer;$needle$,
        $replacement$  v_action_count integer;
    v_is_unlimited boolean := false;
    v_entitlements jsonb;$replacement$
      );
    end if;
    if position('v_daily_like_count integer' in lower(v_updated)) = 0 then
      v_updated := replace(
        v_updated,
        $needle$  v_entitlements jsonb;$needle$,
        $replacement$  v_entitlements jsonb;
    v_daily_like_count integer;
    v_daily_like_limit integer := 0;
    v_like_limit_configured boolean := false;
    v_daily_like_base_rule jsonb;
    v_daily_like_bonus_rule jsonb;$replacement$
      );
    end if;
    if position(
      'v_entitlements := public.resolve_subscription_entitlements'
      in lower(v_updated)
    ) = 0 then
      v_updated := regexp_replace(
        v_updated,
        $pattern$begin([[:space:]]+)if p_action not in \('like', 'superlike', 'pass'\) then$pattern$,
        $replacement$begin\1v_entitlements := public.resolve_subscription_entitlements(p_user_id);
  v_is_unlimited := coalesce(
      v_entitlements->'entitlements'->'discovery.explore.likes_mode'->>'status'
        = 'approved'
      and v_entitlements->'entitlements'->'discovery.explore.likes_mode'->>'value'
        = 'fair_use_unlimited',
      false
    );
  if p_action not in ('like', 'superlike', 'pass') then$replacement$,
        'i'
      );
    end if;
    v_updated := replace(
      v_updated,
      $needle$  if p_radius_km is null or p_radius_km not between 5 and 200 then$needle$,
      $replacement$  if p_radius_km is null
      or (p_radius_km <> 0 and (
        p_radius_km not between 5 and 500
        or mod(p_radius_km, 5) <> 0
      )) then$replacement$
    );
    v_updated := replace(
      v_updated,
      $needle$  if p_radius_km is null or p_radius_km not in (0, 5, 10, 25, 50, 100, 200, 500) then$needle$,
      $replacement$  if p_radius_km is null
      or (p_radius_km <> 0 and (
        p_radius_km not between 5 and 500
        or mod(p_radius_km, 5) <> 0
      )) then$replacement$
    );
    v_updated := replace(
      v_updated,
      $needle$Explore radius must be between 5 and 200 km.$needle$,
      $replacement$Explore radius must be 5 to 500 km in 5 km increments or Anywhere.$replacement$
    );
    v_updated := replace(
      v_updated,
      $needle$Explore radius must be 5, 10, 25, 50, 100, 200, 500 km or Anywhere.$needle$,
      $replacement$Explore radius must be 5 to 500 km in 5 km increments or Anywhere.$replacement$
    );
    v_updated := replace(
      v_updated,
      $needle$date_trunc('day', now() at time zone p_timezone) at time zone p_timezone$needle$,
      $replacement$date_trunc('day', now() at time zone 'Africa/Johannesburg') at time zone 'Africa/Johannesburg'$replacement$
    );
    v_updated := regexp_replace(
      v_updated,
      $pattern$date_trunc\('day', now\(\) at time zone 'Africa/Johannesburg'\)[[:space:]]+at time zone p_timezone$pattern$,
      $replacement$date_trunc('day', now() at time zone 'Africa/Johannesburg') at time zone 'Africa/Johannesburg'$replacement$,
      'g'
    );
    if position(
      'v_daily_like_count >= v_daily_like_limit' in lower(v_updated)
    ) = 0 then
      v_updated := regexp_replace(
        v_updated,
        $pattern$  if (not v_is_unlimited and )?v_action_count >= 20 then$pattern$,
        $replacement$  if p_action in ('like', 'superlike') and not v_is_unlimited then
      v_daily_like_base_rule :=
        v_entitlements->'entitlements'->'discovery.explore.daily_like_base';
      v_daily_like_bonus_rule :=
        v_entitlements->'entitlements'->'discovery.explore.daily_like_bonus';
      if v_daily_like_base_rule->>'status' = 'approved'
        and v_daily_like_base_rule->>'type' = 'limit'
        and v_daily_like_base_rule->>'value' ~ '^[0-9]+$'
      then
        v_daily_like_limit := (v_daily_like_base_rule->>'value')::integer;
        v_like_limit_configured := true;
      end if;
      if v_daily_like_bonus_rule->>'status' = 'approved'
        and v_daily_like_bonus_rule->>'type' = 'limit_bonus'
        and v_daily_like_bonus_rule->>'value' ~ '^[0-9]+$'
      then
        v_daily_like_limit := v_daily_like_limit
          + (v_daily_like_bonus_rule->>'value')::integer;
        v_like_limit_configured := true;
      end if;
      if not v_like_limit_configured then
        raise exception 'The daily Explore likes allowance is not configured.'
          using errcode = '42501';
      end if;

      select count(*)::integer into v_daily_like_count
      from public.discovery_actions
      where user_id = p_user_id
        and source = 'explore'
        and action in ('like', 'superlike')
        and created_at >= (
          date_trunc('day', now() at time zone 'Africa/Johannesburg')
            at time zone 'Africa/Johannesburg'
        );
      if v_daily_like_count >= v_daily_like_limit then
        raise exception 'You have reached your daily Explore likes allowance.';
      end if;
    end if;
    if not v_is_unlimited and v_action_count >= 20 then$replacement$,
        'i'
      );
    end if;
    v_updated := replace(
      v_updated,
      $needle$'remaining_decisions', 19 - v_action_count$needle$,
      $replacement$'remaining_decisions',
      case
        when v_is_unlimited then null
        else greatest(0, 19 - v_action_count)
      end$replacement$
    );

    if position('v_is_unlimited' in lower(v_updated)) = 0
      or position(
        'v_entitlements := public.resolve_subscription_entitlements'
        in lower(v_updated)
      ) = 0
      or position('v_is_unlimited := coalesce' in lower(v_updated)) = 0
      or position(
        'if not v_is_unlimited and v_action_count >= 20' in lower(v_updated)
      ) = 0
      or position(
        'v_daily_like_bonus_rule' in lower(v_updated)
      ) = 0
      or position(
        'v_daily_like_count >= v_daily_like_limit' in lower(v_updated)
      ) = 0
      or position(
        'africa/johannesburg' in lower(v_updated)
      ) = 0
      or position('p_radius_km <> 0 and' in lower(v_updated)) = 0
      or position(
        'p_radius_km not between 5 and 500'
        in lower(v_updated)
      ) = 0
      or position(
        'mod(p_radius_km, 5) <> 0'
        in lower(v_updated)
      ) = 0
      or position(
        'date_trunc(''day'', now() at time zone p_timezone) at time zone p_timezone'
        in lower(v_updated)
      ) > 0
      or position(
        'date_trunc(''day'', now() at time zone ''africa/johannesburg'') at time zone p_timezone'
        in lower(v_updated)
      ) > 0
      or position(
        'date_trunc(''day'', now() at time zone ''africa/johannesburg'') at time zone ''africa/johannesburg'''
        in lower(v_updated)
      ) = 0
      or position(
        'date_trunc(''day'', now() at time zone ''africa/johannesburg'') at time zone p_timezone'
        in lower(v_updated)
      ) > 0
    then
      raise exception
        'Could not enforce Explore decision access in %', v_signature;
    end if;

    execute v_updated;
    revoke all on function public.record_explore_action(
      uuid, uuid, text, text, integer, text
    ) from public, anon, authenticated;
    grant execute on function public.record_explore_action(
      uuid, uuid, text, text, integer, text
    ) to service_role;
  end;
  $migration$;
