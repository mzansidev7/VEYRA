do $migration$
declare
  v_invalid_profile_count bigint;
  v_invalid_discovery_count bigint;
  v_invalid_visibility_count bigint;
begin
  select count(*)
  into v_invalid_profile_count
  from public.dating_profiles
  where explore_radius_km is null
    or (
      explore_radius_km <> 0
      and (
        explore_radius_km not between 5 and 500
        or mod(explore_radius_km, 5) <> 0
      )
    );

  select count(*)
  into v_invalid_discovery_count
  from public.user_privacy_settings
  where discovery_radius_km is null
    or (
      discovery_radius_km <> 0
      and (
        discovery_radius_km not between 5 and 500
        or mod(discovery_radius_km, 5) <> 0
      )
    );

  select count(*)
  into v_invalid_visibility_count
  from public.user_privacy_settings
  where profile_visibility_radius_km is null
    or (
      profile_visibility_radius_km <> 0
      and (
        profile_visibility_radius_km not between 5 and 500
        or mod(profile_visibility_radius_km, 5) <> 0
      )
    );

  raise notice
    'Discovery radius normalization counts: dating_profiles=%, user_privacy_settings.discovery_radius_km=%, user_privacy_settings.profile_visibility_radius_km=%',
    v_invalid_profile_count,
    v_invalid_discovery_count,
    v_invalid_visibility_count;

  alter table public.dating_profiles
    drop constraint if exists dating_profiles_explore_radius_km_check;
  alter table public.user_privacy_settings
    drop constraint if exists user_privacy_discovery_radius_km_check,
    drop constraint if exists user_privacy_profile_visibility_radius_km_check;

  insert into public.user_privacy_settings (
    user_id,
    discovery_radius_km,
    profile_visibility_radius_km
  )
  select
    profile.user_id,
    case
      when profile.explore_radius_km = 0
        or (
          profile.explore_radius_km between 5 and 500
          and mod(profile.explore_radius_km, 5) = 0
        )
        then profile.explore_radius_km
      else 50
    end,
    50
  from public.dating_profiles as profile
  on conflict (user_id) do nothing;

  update public.dating_profiles
  set explore_radius_km = 50
  where explore_radius_km is null
    or (
      explore_radius_km <> 0
      and (
        explore_radius_km not between 5 and 500
        or mod(explore_radius_km, 5) <> 0
      )
    );

  update public.user_privacy_settings as privacy
  set discovery_radius_km = case
    when privacy.discovery_radius_km is null
      and profile.explore_radius_km = 0
      then 0
    when privacy.discovery_radius_km is null
      and profile.explore_radius_km between 5 and 500
      and mod(profile.explore_radius_km, 5) = 0
      then profile.explore_radius_km
    else 50
  end
  from public.dating_profiles as profile
  where privacy.user_id = profile.user_id
    and (
      privacy.discovery_radius_km is null
      or (
        privacy.discovery_radius_km <> 0
        and (
          privacy.discovery_radius_km not between 5 and 500
          or mod(privacy.discovery_radius_km, 5) <> 0
        )
      )
    );

  update public.user_privacy_settings
  set discovery_radius_km = 50
  where discovery_radius_km is null
    or (
      discovery_radius_km <> 0
      and (
        discovery_radius_km not between 5 and 500
        or mod(discovery_radius_km, 5) <> 0
      )
    );

  update public.user_privacy_settings
  set profile_visibility_radius_km = 50
  where profile_visibility_radius_km is null
    or (
      profile_visibility_radius_km <> 0
      and (
        profile_visibility_radius_km not between 5 and 500
        or mod(profile_visibility_radius_km, 5) <> 0
      )
    );

  alter table public.dating_profiles
    alter column explore_radius_km set default 50,
    alter column explore_radius_km set not null,
    add constraint dating_profiles_explore_radius_km_check
      check (
        explore_radius_km = 0
        or (
          explore_radius_km between 5 and 500
          and mod(explore_radius_km, 5) = 0
        )
      );

  alter table public.user_privacy_settings
    alter column discovery_radius_km set default 50,
    alter column discovery_radius_km set not null,
    alter column profile_visibility_radius_km set default 50,
    alter column profile_visibility_radius_km set not null,
    add constraint user_privacy_discovery_radius_km_check
      check (
        discovery_radius_km = 0
        or (
          discovery_radius_km between 5 and 500
          and mod(discovery_radius_km, 5) = 0
        )
      ),
    add constraint user_privacy_profile_visibility_radius_km_check
      check (
        profile_visibility_radius_km = 0
        or (
          profile_visibility_radius_km between 5 and 500
          and mod(profile_visibility_radius_km, 5) = 0
        )
      );
end;
$migration$;

do $migration$
declare
  v_signature regprocedure :=
    'public.get_explore_feed(uuid,text,integer,text)'::regprocedure;
  v_definition text;
  v_updated text;
  v_old text :=
    'if p_radius_km is null or p_radius_km not in (0, 5, 10, 25, 50, 100, 200, 500) then';
  v_old_error text :=
    'Explore radius must be 5, 10, 25, 50, 100, 200, 500 km or Anywhere.';
begin
  v_definition := pg_get_functiondef(v_signature);
  if position(v_old in v_definition) = 0
    or position(v_old_error in v_definition) = 0
  then
    raise exception
      'Unexpected definition for %; refusing to alter the Explore radius validator.',
      v_signature;
  end if;

  v_updated := replace(
    v_definition,
    v_old,
    'if p_radius_km is null or (p_radius_km <> 0 and (p_radius_km not between 5 and 500 or mod(p_radius_km, 5) <> 0)) then'
  );
  v_updated := replace(
    v_updated,
    v_old_error,
    'Explore radius must be Anywhere or a 5 km increment between 5 and 500 km.'
  );
  if v_updated = v_definition
    or position(v_old in v_updated) > 0
    or position(v_old_error in v_updated) > 0
  then
    raise exception
      'Failed to update the Explore radius validator in %.',
      v_signature;
  end if;

  execute v_updated;
end;
$migration$;

do $migration$
declare
  v_signature regprocedure :=
    'public.is_mutually_discoverable(uuid,uuid)'::regprocedure;
  v_definition text;
  v_updated text;
  v_old text :=
    'coalesce(viewer_privacy.discovery_radius_km, viewer_profile.explore_radius_km, 50)';
begin
  v_definition := pg_get_functiondef(v_signature);
  if (
    length(v_definition) - length(replace(v_definition, v_old, ''))
  ) / length(v_old) <> 2
  then
    raise exception
      'Unexpected definition for %; expected exactly two legacy radius fallbacks.',
      v_signature;
  end if;

  v_updated := replace(
    v_definition,
    v_old,
    'coalesce(viewer_privacy.discovery_radius_km, 50)'
  );
  if position('viewer_profile.explore_radius_km' in v_updated) > 0 then
    raise exception
      'Legacy discovery radius remains in %.',
      v_signature;
  end if;

  execute v_updated;
end;
$migration$;

do $migration$
declare
  v_signature regprocedure :=
    'public.ensure_daily_five(uuid,text)'::regprocedure;
  v_definition text;
  v_updated text;
  v_old_viewer text := $old$
  with viewer as (
    select
      profile,
      latitude,
      longitude,
      explore_radius_km,
      (profile->'profile'->>'gender') as gender,
      (profile->'preferences'->>'minAge')::integer as min_age,
      (profile->'preferences'->>'maxAge')::integer as max_age,
      (profile->'profile'->>'birthday')::date as birthday
    from public.dating_profiles
    where user_id = p_user_id
  $old$;
  v_new_viewer text := $new$
  with viewer as (
    select
      dating_profile.profile,
      dating_profile.latitude,
      dating_profile.longitude,
      coalesce(viewer_privacy.discovery_radius_km, 50) as discovery_radius_km,
      (dating_profile.profile->'profile'->>'gender') as gender,
      (dating_profile.profile->'preferences'->>'minAge')::integer as min_age,
      (dating_profile.profile->'preferences'->>'maxAge')::integer as max_age,
      (dating_profile.profile->'profile'->>'birthday')::date as birthday
    from public.dating_profiles as dating_profile
    left join public.user_privacy_settings as viewer_privacy
      on viewer_privacy.user_id = dating_profile.user_id
    where dating_profile.user_id = p_user_id
  $new$;
  v_old_radius text := $old$
      and 6371 * 2 * asin(least(1, sqrt(
        power(sin(radians(candidate.latitude - viewer.latitude) / 2), 2)
        + cos(radians(viewer.latitude))
          * cos(radians(candidate.latitude))
          * power(sin(radians(candidate.longitude - viewer.longitude) / 2), 2)
      ))) <= viewer.explore_radius_km
  $old$;
  v_new_radius text := $new$
      and (
        viewer.discovery_radius_km = 0
        or 6371 * 2 * asin(least(1, sqrt(
          power(sin(radians(candidate.latitude - viewer.latitude) / 2), 2)
          + cos(radians(viewer.latitude))
            * cos(radians(candidate.latitude))
            * power(sin(radians(candidate.longitude - viewer.longitude) / 2), 2)
        ))) <= viewer.discovery_radius_km
      )
  $new$;
begin
  v_definition := pg_get_functiondef(v_signature);
  if position(v_old_viewer in v_definition) = 0
    or position(v_old_radius in v_definition) = 0
  then
    raise exception
      'Unexpected definition for %; refusing to alter Daily Five radius filtering.',
      v_signature;
  end if;

  v_updated := replace(v_definition, v_old_viewer, v_new_viewer);
  v_updated := replace(v_updated, v_old_radius, v_new_radius);
  if v_updated = v_definition
    or position('explore_radius_km' in v_updated) > 0
    or position('viewer.discovery_radius_km = 0' in v_updated) = 0
  then
    raise exception
      'Failed to update the Daily Five radius filtering in %.',
      v_signature;
  end if;

  execute v_updated;
end;
$migration$;

do $migration$
declare
  v_signature regprocedure :=
    'public.video_discovery_pair_is_eligible(uuid,uuid,text)'::regprocedure;
  v_definition text;
  v_updated text;
  v_old text := $old$
      and pair_data.distance_km is not null
      and pair_data.distance_km <= least(
        200,
        coalesce(viewer.explore_radius_km, 200),
        coalesce(candidate.explore_radius_km, 200)
      )
  $old$;
  v_new text := $new$
      and public.is_mutually_discoverable(p_user_id, p_candidate_id)
      and public.is_mutually_discoverable(p_candidate_id, p_user_id)
  $new$;
begin
  v_definition := pg_get_functiondef(v_signature);
  if position(v_old in v_definition) = 0 then
    raise exception
      'Unexpected definition for %; refusing to alter video-discovery radius filtering.',
      v_signature;
  end if;

  v_updated := replace(v_definition, v_old, v_new);
  if position('explore_radius_km' in v_updated) > 0
    or position('is_mutually_discoverable(p_candidate_id, p_user_id)' in v_updated) = 0
  then
    raise exception
      'Failed to update video-discovery radius filtering in %.',
      v_signature;
  end if;

  execute v_updated;
end;
$migration$;

do $migration$
declare
  v_signature regprocedure :=
    'public.can_view_online_presence(uuid)'::regprocedure;
  v_definition text;
  v_updated text;
  v_old text := $old$
              or 6371 * 2 * asin(least(1, sqrt(
                power(
                  sin(radians(candidate.latitude - viewer.latitude) / 2),
                  2
                )
                + cos(radians(viewer.latitude))
                  * cos(radians(candidate.latitude))
                  * power(
                    sin(radians(candidate.longitude - viewer.longitude) / 2),
                    2
                  )
              ))) <= least(
                coalesce(viewer.explore_radius_km, 50),
                coalesce(candidate.explore_radius_km, 50)
              )
  $old$;
  v_new text := $new$
              or (
                (
                  coalesce(viewer_privacy.discovery_radius_km, 50) = 0
                  or 6371 * 2 * asin(least(1, sqrt(
                    power(
                      sin(radians(candidate.latitude - viewer.latitude) / 2),
                      2
                    )
                    + cos(radians(viewer.latitude))
                      * cos(radians(candidate.latitude))
                      * power(
                        sin(radians(candidate.longitude - viewer.longitude) / 2),
                        2
                      )
                  ))) <= coalesce(viewer_privacy.discovery_radius_km, 50)
                )
                and (
                  coalesce(candidate_privacy.discovery_radius_km, 50) = 0
                  or 6371 * 2 * asin(least(1, sqrt(
                    power(
                      sin(radians(candidate.latitude - viewer.latitude) / 2),
                      2
                    )
                    + cos(radians(viewer.latitude))
                      * cos(radians(candidate.latitude))
                      * power(
                        sin(radians(candidate.longitude - viewer.longitude) / 2),
                        2
                      )
                  ))) <= coalesce(candidate_privacy.discovery_radius_km, 50)
                )
              )
  $new$;
begin
  v_definition := pg_get_functiondef(v_signature);
  if position(v_old in v_definition) = 0 then
    raise exception
      'Unexpected definition for %; refusing to alter online-presence radius filtering.',
      v_signature;
  end if;

  v_updated := replace(v_definition, v_old, v_new);
  if position('explore_radius_km' in v_updated) > 0 then
    raise exception
      'Legacy radius remains in %.',
      v_signature;
  end if;

  execute v_updated;
end;
$migration$;
