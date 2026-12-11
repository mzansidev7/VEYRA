alter table public.user_privacy_settings
  add column if not exists discovery_radius_km integer,
  add column if not exists profile_visibility_radius_km integer;

alter table public.dating_profiles
  drop constraint if exists dating_profiles_explore_radius_km_check,
  add constraint dating_profiles_explore_radius_km_check
    check (explore_radius_km in (0, 5, 10, 25, 50, 100, 200, 500));

update public.user_privacy_settings as privacy
set discovery_radius_km = case
  when dating_profile.explore_radius_km in (0, 5, 10, 25, 50, 100, 200, 500)
    then dating_profile.explore_radius_km
  else 50
end
from public.dating_profiles as dating_profile
where privacy.user_id = dating_profile.user_id
  and privacy.discovery_radius_km is null;

update public.user_privacy_settings
set discovery_radius_km = 50
where discovery_radius_km is null;

update public.user_privacy_settings
set profile_visibility_radius_km = 50
where profile_visibility_radius_km is null;

alter table public.user_privacy_settings
  alter column discovery_radius_km set default 50,
  alter column discovery_radius_km set not null,
  alter column profile_visibility_radius_km set default 50,
  alter column profile_visibility_radius_km set not null;

alter table public.user_privacy_settings
  drop constraint if exists user_privacy_discovery_radius_km_check,
  add constraint user_privacy_discovery_radius_km_check
    check (
      discovery_radius_km = 0
      or (
        discovery_radius_km between 5 and 500
        and mod(discovery_radius_km, 5) = 0
      )
    );

alter table public.user_privacy_settings
  drop constraint if exists user_privacy_profile_visibility_radius_km_check,
  add constraint user_privacy_profile_visibility_radius_km_check
    check (
      profile_visibility_radius_km = 0
      or (
        profile_visibility_radius_km between 5 and 500
        and mod(profile_visibility_radius_km, 5) = 0
      )
    );

insert into public.user_privacy_settings (
  user_id,
  discovery_radius_km,
  profile_visibility_radius_km
)
select
  profile.user_id,
  coalesce(profile.explore_radius_km, 50),
  50
from public.dating_profiles as profile
where not exists (
  select 1
  from public.user_privacy_settings as privacy
  where privacy.user_id = profile.user_id
)
on conflict (user_id) do nothing;

create or replace function public.is_mutually_discoverable(
  p_viewer_user_id uuid,
  p_candidate_user_id uuid
)
returns boolean
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  select
    viewer.latitude is not null
    and viewer.longitude is not null
    and candidate.latitude is not null
    and candidate.longitude is not null
    and (
      coalesce(viewer_privacy.discovery_radius_km, viewer_profile.explore_radius_km, 50) = 0
      or 6371 * 2 * asin(least(1, sqrt(
        power(sin(radians(candidate.latitude - viewer.latitude) / 2), 2)
        + cos(radians(viewer.latitude))
          * cos(radians(candidate.latitude))
          * power(sin(radians(candidate.longitude - viewer.longitude) / 2), 2)
      ))) <= coalesce(viewer_privacy.discovery_radius_km, viewer_profile.explore_radius_km, 50)
    )
    and (
      coalesce(candidate_privacy.profile_visibility_radius_km, 50) = 0
      or 6371 * 2 * asin(least(1, sqrt(
        power(sin(radians(candidate.latitude - viewer.latitude) / 2), 2)
        + cos(radians(viewer.latitude))
          * cos(radians(candidate.latitude))
          * power(sin(radians(candidate.longitude - viewer.longitude) / 2), 2)
      ))) <= coalesce(candidate_privacy.profile_visibility_radius_km, 50)
    )
  from public.dating_profiles as viewer
  join public.dating_profiles as candidate
    on candidate.user_id = p_candidate_user_id
  left join public.dating_profiles as viewer_profile
    on viewer_profile.user_id = p_viewer_user_id
  left join public.user_privacy_settings as viewer_privacy
    on viewer_privacy.user_id = p_viewer_user_id
  left join public.user_privacy_settings as candidate_privacy
    on candidate_privacy.user_id = p_candidate_user_id
  where viewer.user_id = p_viewer_user_id;
$$;

revoke all on function public.is_mutually_discoverable(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.is_mutually_discoverable(uuid, uuid) to service_role;

create or replace function public.expire_discovery_sets_for_distance_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.discovery_radius_km is distinct from old.discovery_radius_km then
    update public.daily_recommendation_sets
    set expires_at = now()
    where user_id = new.user_id
      and expires_at > now();
  end if;

  if new.profile_visibility_radius_km is distinct from old.profile_visibility_radius_km then
    update public.daily_recommendation_sets as recommendation_set
    set expires_at = now()
    from public.daily_recommendations as recommendation
    where recommendation.set_id = recommendation_set.id
      and recommendation.recommended_user_id = new.user_id
      and recommendation_set.expires_at > now();
  end if;

  return new;
end;
$$;

drop trigger if exists expire_discovery_sets_for_distance_change
  on public.user_privacy_settings;
create trigger expire_discovery_sets_for_distance_change
after update of discovery_radius_km, profile_visibility_radius_km
on public.user_privacy_settings
for each row
execute function public.expire_discovery_sets_for_distance_change();

do $migration$
declare
  v_signature regprocedure;
  v_definition text;
  v_updated text;
  v_signatures regprocedure[] := array[
    'public.ensure_daily_five(uuid,text)'::regprocedure,
    'public.get_daily_five_feed(uuid,text)'::regprocedure,
    'public.get_explore_feed(uuid,text,integer,text)'::regprocedure,
    'public.get_explore_feed_with_fallback(uuid,text,integer,text)'::regprocedure,
    'public.record_explore_action(uuid,uuid,text,text,integer,text)'::regprocedure
  ];
begin
  foreach v_signature in array v_signatures loop
    v_definition := pg_get_functiondef(v_signature);
    v_updated := v_definition;

    v_updated := replace(
      v_updated,
      'and coalesce(candidate_privacy.show_in_daily_five, true)',
      'and coalesce(candidate_privacy.show_in_daily_five, true)
      and public.is_mutually_discoverable(p_user_id, candidate.user_id)'
    );
    v_updated := replace(
      v_updated,
      'and coalesce(candidate_privacy.show_in_explore, true)',
      'and coalesce(candidate_privacy.show_in_explore, true)
      and public.is_mutually_discoverable(p_user_id, candidate.user_id)'
    );
    v_updated := replace(
      v_updated,
      'if p_radius_km is null or p_radius_km not between 5 and 200 then',
      'if p_radius_km is null or p_radius_km not in (0, 5, 10, 25, 50, 100, 200, 500) then'
    );
    v_updated := replace(
      v_updated,
      'Explore radius must be between 5 and 200 km.',
      'Explore radius must be 5, 10, 25, 50, 100, 200, 500 km or Anywhere.'
    );

    if v_updated <> v_definition then
      execute v_updated;
    end if;
  end loop;
end;
$migration$;
