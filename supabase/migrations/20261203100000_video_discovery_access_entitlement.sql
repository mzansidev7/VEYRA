-- Queue access follows the approved access entitlement only. Daily opportunity
-- quotas remain pending product approval and are intentionally not enforced.
create or replace function public.join_video_discovery_queue(
  p_user_id uuid,
  p_timezone text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_queue_id uuid;
  v_candidate_queue_id uuid;
  v_candidate_id uuid;
  v_session_id uuid;
  v_user_one_id uuid;
  v_user_two_id uuid;
  v_session_status text;
  v_expires_at timestamptz;
  v_entitlements jsonb;
begin
  if p_user_id is null then
    raise exception 'A user is required to join Video Discovery.';
  end if;
  if not exists (
    select 1 from pg_timezone_names where name = p_timezone
  ) then
    raise exception 'A valid IANA timezone is required.';
  end if;

  v_entitlements := public.resolve_subscription_entitlements(p_user_id);
  if not coalesce(
    v_entitlements->'entitlements'->'video_discovery.access'->>'status'
      = 'approved'
    and v_entitlements->'entitlements'->'video_discovery.access'->>'type'
      = 'boolean'
    and v_entitlements->'entitlements'->'video_discovery.access'->>'value'
      = 'true',
    false
  ) then
    raise exception 'Video Discovery is not included in your subscription.'
      using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtext('veyra-video-discovery-queue'));

  update public.video_discovery_queue
  set status = 'expired', session_id = null, updated_at = now()
  where status = 'searching'
    and expires_at <= now();

  update public.video_discovery_sessions
  set status = 'expired', end_reason = 'expired', ended_at = now()
  where status in ('pending_acceptance', 'accepted')
    and expires_at <= now();

  update public.video_discovery_queue
  set status = 'expired', session_id = null, updated_at = now()
  where status = 'matched'
    and session_id in (
      select id
      from public.video_discovery_sessions
      where status = 'expired'
    );

  if not exists (
    select 1
    from public.dating_profiles as profile
    join public.user_privacy_settings as privacy
      on privacy.user_id = profile.user_id
    where profile.user_id = p_user_id
      and privacy.video_discovery_enabled
      and privacy.discoverable
      and privacy.show_in_explore
      and public.video_discovery_profile_age(profile.profile, p_timezone) >= 18
      and public.video_discovery_profile_has_photo(profile.profile, p_user_id)
  ) then
    raise exception
      'Enable Video Discovery and make sure your eligible adult profile is discoverable before searching.';
  end if;

  select session.id, session.status,
    case
      when session.user_one_id = p_user_id then session.user_two_id
      else session.user_one_id
    end
  into v_session_id, v_session_status, v_candidate_id
  from public.video_discovery_sessions as session
  where p_user_id in (session.user_one_id, session.user_two_id)
    and session.status in ('pending_acceptance', 'accepted', 'connected')
  order by session.created_at desc
  limit 1;

  if v_session_id is not null then
    return jsonb_build_object(
      'state', 'session',
      'session_id', v_session_id,
      'status', v_session_status,
      'other_user_id', v_candidate_id
    );
  end if;

  insert into public.video_discovery_queue (user_id)
  values (p_user_id)
  on conflict (user_id) where status = 'searching' do nothing;

  select id, expires_at into v_queue_id, v_expires_at
  from public.video_discovery_queue
  where user_id = p_user_id
    and status = 'searching'
    and expires_at > now();

  if v_queue_id is null then
    raise exception 'Could not add you to Video Discovery. Please try again.';
  end if;

  select candidate_queue.id, candidate.user_id
  into v_candidate_queue_id, v_candidate_id
  from public.dating_profiles as viewer
  join public.dating_profiles as candidate
    on candidate.user_id <> p_user_id
  left join public.video_discovery_queue as candidate_queue
    on candidate_queue.user_id = candidate.user_id
    and candidate_queue.status = 'searching'
    and candidate_queue.expires_at > now()
  where viewer.user_id = p_user_id
    and public.video_discovery_pair_is_eligible(
      p_user_id,
      candidate.user_id,
      p_timezone
    )
    and not exists (
      select 1
      from public.video_discovery_sessions as active_session
      where active_session.status in (
          'pending_acceptance',
          'accepted',
          'connected'
        )
        and (
          active_session.user_one_id in (p_user_id, candidate.user_id)
          or active_session.user_two_id in (p_user_id, candidate.user_id)
        )
    )
  order by
    (public.daily_five_compatibility(viewer.profile, candidate.profile)
      ->>'score')::integer desc nulls last,
    candidate_queue.queued_at asc nulls last,
    candidate.user_id
  limit 1;

  if v_candidate_id is null then
    return jsonb_build_object(
      'state', 'searching',
      'queue_id', v_queue_id,
      'expires_at', v_expires_at
    );
  end if;

  v_user_one_id := least(p_user_id, v_candidate_id);
  v_user_two_id := greatest(p_user_id, v_candidate_id);

  insert into public.video_discovery_sessions (
    user_one_id,
    user_two_id,
    initiated_by,
    source,
    expires_at
  )
  values (
    v_user_one_id,
    v_user_two_id,
    p_user_id,
    'discovery',
    now() + interval '45 seconds'
  )
  returning id, expires_at into v_session_id, v_expires_at;

  update public.video_discovery_queue
  set status = 'matched',
      session_id = v_session_id,
      expires_at = v_expires_at,
      updated_at = now()
  where id in (v_queue_id, v_candidate_queue_id);

  return jsonb_build_object(
    'state', 'session',
    'session_id', v_session_id,
    'status', 'pending_acceptance',
    'other_user_id', v_candidate_id,
    'expires_at', v_expires_at
  );
end;
$$;

revoke all on function public.join_video_discovery_queue(uuid, text)
  from public, anon, authenticated;
grant execute on function public.join_video_discovery_queue(uuid, text)
  to service_role;
