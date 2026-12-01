do $migration$
declare
  v_ensure_signature regprocedure :=
    'public.ensure_daily_five(uuid,text)'::regprocedure;
  v_ensure_definition text;
  v_updated_ensure_definition text;
  v_photo_filter constant text := $photo_filter$      and jsonb_typeof(candidate.profile->'profile'->'photos') = 'array'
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
        from auth.users as test_user
        where test_user.id = candidate.user_id
          and test_user.raw_app_meta_data->>'veyra_test_user' = 'true'
      )
$photo_filter$;
  v_test_photo_filter constant text := $test_photo_filter$      and (
        exists (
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
        or exists (
          select 1
          from auth.users as test_user
          where test_user.id = candidate.user_id
            and test_user.raw_app_meta_data->>'veyra_test_user' = 'true'
        )
      )
$test_photo_filter$;
  v_action_filter constant text := $action_filter$      and not exists (
        select 1
        from public.discovery_actions as action
        where action.user_id = p_user_id
          and action.target_user_id = candidate.user_id
      )
$action_filter$;
  v_test_action_filter constant text := $test_action_filter$      and not exists (
        select 1
        from public.discovery_actions as action
        where action.user_id = p_user_id
          and action.target_user_id = candidate.user_id
          and (
            action.action in ('like', 'superlike')
            or not exists (
              select 1
              from auth.users as test_user
              where test_user.id = candidate.user_id
                and test_user.raw_app_meta_data->>'veyra_test_user' = 'true'
            )
          )
      )
$test_action_filter$;
  v_ranked_block constant text := $ranked_block$  ranked as (
    select
      user_id,
      compatibility,
      floor(((compatibility->>'score')::numeric + 2.5) / 5) as score_band,
      gen_random_uuid() as variety_order
    from eligible
    where compatibility->>'score' is not null
  ),
  selected as (
    select
      user_id,
      compatibility,
      row_number() over (
        order by score_band desc, variety_order
      )::smallint as position
    from ranked
    order by score_band desc, variety_order
    limit 5
  )
$ranked_block$;
  v_test_ranked_block constant text := $test_ranked_block$  ranked as (
    select
      eligible.user_id,
      eligible.compatibility,
      case when exists (
        select 1
        from public.discovery_actions as action
        where action.user_id = p_user_id
          and action.target_user_id = eligible.user_id
          and action.action = 'pass'
      ) then 1 else 0 end as previously_passed,
      floor(((eligible.compatibility->>'score')::numeric + 2.5) / 5) as score_band,
      gen_random_uuid() as variety_order
    from eligible
    where eligible.compatibility->>'score' is not null
  ),
  selected as (
    select
      user_id,
      compatibility,
      row_number() over (
        order by previously_passed, score_band desc, variety_order
      )::smallint as position
    from ranked
    order by previously_passed, score_band desc, variety_order
    limit 5
  )
$test_ranked_block$;
  v_cycle_test constant text := $cycle_test$  v_local_now := now() at time zone p_timezone;
  v_cycle_date := case
    when v_local_now::time >= time '05:00'
      then v_local_now::date
    else v_local_now::date - 1
  end;
$cycle_test$;
  v_cycle_midnight constant text := $cycle_midnight$  v_local_now := now() at time zone 'Africa/Johannesburg';
  v_cycle_date := v_local_now::date;
$cycle_midnight$;
  v_expiry_test constant text :=
    $expiry_test$  v_expires_at := now() + interval '5 minutes';$expiry_test$;
  v_expiry_midnight constant text := $expiry_midnight$  v_expires_at :=
    ((v_cycle_date + 1)::timestamp) at time zone 'Africa/Johannesburg';$expiry_midnight$;
  v_action_signature regprocedure :=
    'public.record_daily_five_action(uuid,uuid,text)'::regprocedure;
  v_action_definition text;
  v_updated_action_definition text;
  v_base_action_branch constant text := $base_action_branch$  if v_existing_action is not null then
    if v_existing_action <> p_action then
      raise exception 'A different action was already recorded for this profile.';
    end if;
    return jsonb_build_object('success', true, 'action', v_existing_action);
  end if;
$base_action_branch$;
  v_test_action_branch constant text := $test_action_branch$  if v_existing_action is not null then
    if v_existing_action <> p_action then
      if v_existing_action <> 'pass'
        or p_action not in ('like', 'superlike')
        or not exists (
          select 1
          from public.daily_recommendations as recommendation
          join public.daily_recommendation_sets as recommendation_set
            on recommendation_set.id = recommendation.set_id
          join auth.users as test_user
            on test_user.id = recommendation.recommended_user_id
          where recommendation.id = p_recommendation_id
            and recommendation.user_id = p_user_id
            and recommendation.status = 'pending'
            and recommendation_set.expires_at > now()
            and test_user.raw_app_meta_data->>'veyra_test_user' = 'true'
        ) then
        raise exception 'A different action was already recorded for this profile.';
      end if;

      if exists (
        select 1
        from public.hidden_profiles as hidden
        where hidden.user_id = p_user_id::text
          and hidden.hidden_user_id = (
            select recommendation.recommended_user_id::text
            from public.daily_recommendations as recommendation
            where recommendation.id = p_recommendation_id
              and recommendation.user_id = p_user_id
          )
      ) or exists (
        select 1
        from public.blocked_users as blocked
        where
          (blocked.blocker_id = p_user_id::text
            and blocked.blocked_id = (
              select recommendation.recommended_user_id::text
              from public.daily_recommendations as recommendation
              where recommendation.id = p_recommendation_id
                and recommendation.user_id = p_user_id
            ))
          or
          (blocked.blocker_id = (
            select recommendation.recommended_user_id::text
            from public.daily_recommendations as recommendation
            where recommendation.id = p_recommendation_id
              and recommendation.user_id = p_user_id
          )
            and blocked.blocked_id = p_user_id::text)
      ) or exists (
        select 1
        from public.user_privacy_settings as privacy
        where privacy.user_id = (
          select recommendation.recommended_user_id
          from public.daily_recommendations as recommendation
          where recommendation.id = p_recommendation_id
            and recommendation.user_id = p_user_id
        )
          and (
            not privacy.discoverable
            or not privacy.show_in_daily_five
          )
      ) then
        raise exception 'This profile is no longer available.';
      end if;

      update public.daily_recommendations as recommendation
      set
        status = case p_action
          when 'like' then 'liked'
          else 'superliked'
        end,
        decided_at = now()
      from public.daily_recommendation_sets as recommendation_set
      where recommendation.id = p_recommendation_id
        and recommendation.user_id = p_user_id
        and recommendation.status = 'pending'
        and recommendation.set_id = recommendation_set.id
        and recommendation_set.expires_at > now()
        and exists (
          select 1
          from auth.users as test_user
          where test_user.id = recommendation.recommended_user_id
            and test_user.raw_app_meta_data->>'veyra_test_user' = 'true'
        );

      if not found then
        raise exception 'This Daily 5 profile is no longer available.';
      end if;

      update public.discovery_actions
      set action = p_action, created_at = now()
      where user_id = p_user_id
        and target_user_id = (
          select recommendation.recommended_user_id
          from public.daily_recommendations as recommendation
          where recommendation.id = p_recommendation_id
            and recommendation.user_id = p_user_id
        )
        and action = 'pass';

      if not found then
        raise exception 'This profile action has already changed.';
      end if;

      return jsonb_build_object('success', true, 'action', p_action);
    end if;

    if v_existing_action = 'pass' and exists (
      select 1
      from public.daily_recommendations as recommendation
      join auth.users as test_user
        on test_user.id = recommendation.recommended_user_id
      where recommendation.id = p_recommendation_id
        and recommendation.user_id = p_user_id
        and test_user.raw_app_meta_data->>'veyra_test_user' = 'true'
    ) then
      update public.daily_recommendations as recommendation
      set status = 'passed', decided_at = now()
      from public.daily_recommendation_sets as recommendation_set
      where recommendation.id = p_recommendation_id
        and recommendation.user_id = p_user_id
        and recommendation.status = 'pending'
        and recommendation.set_id = recommendation_set.id
        and recommendation_set.expires_at > now()
        and exists (
          select 1
          from auth.users as test_user
          where test_user.id = recommendation.recommended_user_id
            and test_user.raw_app_meta_data->>'veyra_test_user' = 'true'
        );

      if not found then
        raise exception 'This Daily 5 profile is no longer available.';
      end if;
    end if;

    return jsonb_build_object('success', true, 'action', v_existing_action);
  end if;
$test_action_branch$;
  v_explore_signatures regprocedure[] := array[
    'public.get_explore_feed(uuid,text,integer,text)'::regprocedure,
    'public.get_explore_feed_with_fallback(uuid,text,integer,text)'::regprocedure
  ];
  v_explore_signature regprocedure;
  v_explore_definition text;
  v_updated_explore_definition text;
  v_ten_minute_window constant text :=
    'date_bin(''10 minutes'', now(), ''epoch''::timestamptz)';
  v_daily_window constant text :=
    'date_trunc(''day'', now() at time zone p_timezone) at time zone p_timezone';
  v_daily_reset constant text :=
    '(date_trunc(''day'', now() at time zone p_timezone) + interval ''1 day'') at time zone p_timezone';
  v_record_explore_signature regprocedure :=
    'public.record_explore_action(uuid,uuid,text,text,integer,text)'::regprocedure;
  v_record_explore_definition text;
  v_updated_record_explore_definition text;
  v_ten_minute_message constant text :=
    'You’ve reached the Explore limit for this 10-minute window. Try again after it resets.';
  v_daily_message constant text :=
    'You’ve reached today’s Explore limit. Come back tomorrow.';
begin
  v_ensure_definition := pg_get_functiondef(v_ensure_signature);
  v_updated_ensure_definition := v_ensure_definition;

  if position(v_test_photo_filter in v_updated_ensure_definition) > 0 then
    v_updated_ensure_definition := replace(
      v_updated_ensure_definition,
      v_test_photo_filter,
      v_photo_filter
    );
  elsif position(v_photo_filter in v_updated_ensure_definition) = 0 then
    raise exception 'Could not restore the production Daily 5 photo filter.';
  end if;

  if position(v_test_action_filter in v_updated_ensure_definition) > 0 then
    v_updated_ensure_definition := replace(
      v_updated_ensure_definition,
      v_test_action_filter,
      v_action_filter
    );
  elsif position(v_action_filter in v_updated_ensure_definition) = 0 then
    raise exception 'Could not restore the production Daily 5 action filter.';
  end if;

  if position(v_test_ranked_block in v_updated_ensure_definition) > 0 then
    v_updated_ensure_definition := replace(
      v_updated_ensure_definition,
      v_test_ranked_block,
      v_ranked_block
    );
  elsif position(v_ranked_block in v_updated_ensure_definition) = 0 then
    raise exception 'Could not restore the production Daily 5 ranking.';
  end if;

  if position(v_cycle_test in v_updated_ensure_definition) > 0 then
    v_updated_ensure_definition := replace(
      v_updated_ensure_definition,
      v_cycle_test,
      v_cycle_midnight
    );
  elsif position(v_cycle_midnight in v_updated_ensure_definition) = 0 then
    raise exception 'Could not restore the SAST Daily 5 cycle date.';
  end if;

  if position(v_expiry_test in v_updated_ensure_definition) > 0 then
    v_updated_ensure_definition := replace(
      v_updated_ensure_definition,
      v_expiry_test,
      v_expiry_midnight
    );
  elsif position(v_expiry_midnight in v_updated_ensure_definition) = 0 then
    raise exception 'Could not restore the SAST Daily 5 expiry.';
  end if;

  if v_updated_ensure_definition <> v_ensure_definition then
    execute v_updated_ensure_definition;
  end if;

  v_action_definition := pg_get_functiondef(v_action_signature);
  if position(v_test_action_branch in v_action_definition) > 0 then
    v_updated_action_definition := replace(
      v_action_definition,
      v_test_action_branch,
      v_base_action_branch
    );
    execute v_updated_action_definition;
  elsif position(v_base_action_branch in v_action_definition) = 0 then
    raise exception 'Could not restore the production Daily 5 action handler.';
  end if;

  foreach v_explore_signature in array v_explore_signatures loop
    v_explore_definition := pg_get_functiondef(v_explore_signature);
    v_updated_explore_definition := regexp_replace(
      v_explore_definition,
      $$('reset_at',\s*)date_bin\('10 minutes', now\(\), 'epoch'::timestamptz\)\s*\+\s*interval '10 minutes'$$,
      $$\1$$ || v_daily_reset,
      'g'
    );
    v_updated_explore_definition := replace(
      v_updated_explore_definition,
      v_ten_minute_window,
      v_daily_window
    );
    if position(v_daily_window in v_updated_explore_definition) = 0
      or position(v_daily_reset in v_updated_explore_definition) = 0
      or v_updated_explore_definition ~
        $$'reset_at',\s*(date_trunc\('day', now\(\) at time zone p_timezone\) at time zone p_timezone|date_bin\('10 minutes', now\(\), 'epoch'::timestamptz\))\s*\+\s*interval '10 minutes'$$ then
      raise exception
        'Could not restore the daily Explore limit and reset time for %.',
        v_explore_signature;
    end if;
    if v_updated_explore_definition <> v_explore_definition then
      execute v_updated_explore_definition;
    end if;
  end loop;

  v_record_explore_definition :=
    pg_get_functiondef(v_record_explore_signature);
  v_updated_record_explore_definition := replace(
    v_record_explore_definition,
    v_ten_minute_window,
    v_daily_window
  );
  v_updated_record_explore_definition := replace(
    v_updated_record_explore_definition,
    v_ten_minute_message,
    v_daily_message
  );
  if position(v_daily_window in v_updated_record_explore_definition) = 0
    or position(v_daily_message in v_updated_record_explore_definition) = 0 then
    raise exception 'Could not restore the daily Explore decision limit.';
  end if;
  if v_updated_record_explore_definition <> v_record_explore_definition then
    execute v_updated_record_explore_definition;
  end if;
end;
$migration$;

create or replace function public.refresh_daily_five()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user record;
  v_processed integer := 0;
begin
  for v_user in
    select profile.user_id, privacy.timezone
    from public.user_privacy_settings as privacy
    join public.dating_profiles as profile
      on profile.user_id = privacy.user_id
    where (now() at time zone 'Africa/Johannesburg')::time >= time '00:00'
      and (now() at time zone 'Africa/Johannesburg')::time < time '00:15'
  loop
    perform public.ensure_daily_five(v_user.user_id, v_user.timezone);
    v_processed := v_processed + 1;
  end loop;

  return v_processed;
end;
$$;

revoke all on function public.refresh_daily_five()
  from public, anon, authenticated;
grant execute on function public.refresh_daily_five()
  to service_role;

update public.daily_recommendation_sets
set expires_at =
  (((now() at time zone 'Africa/Johannesburg')::date + 1)::timestamp)
    at time zone 'Africa/Johannesburg'
where expires_at > now();

update public.daily_recommendation_sets as recommendation_set
set expires_at = now()
where recommendation_set.expires_at > now()
  and exists (
    select 1
    from public.daily_recommendations as recommendation
    join auth.users as test_user
      on test_user.id = recommendation.recommended_user_id
    where recommendation.set_id = recommendation_set.id
      and test_user.raw_app_meta_data->>'veyra_test_user' = 'true'
  );
