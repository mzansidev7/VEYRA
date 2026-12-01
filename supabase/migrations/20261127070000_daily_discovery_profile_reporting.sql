create or replace function public.report_discovery_profile(
  p_reported_user_id uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_reporter_id uuid := auth.uid();
begin
  if v_reporter_id is null then
    raise exception 'Sign in to report this profile.';
  end if;
  if p_reported_user_id is null or p_reported_user_id = v_reporter_id then
    raise exception 'Choose a valid profile to report.';
  end if;
  if p_reason is null or p_reason not in (
    'inappropriate',
    'harassment',
    'spam',
    'fake_profile',
    'other'
  ) then
    raise exception 'Choose a valid reason for reporting this profile.';
  end if;
  if not exists (
    select 1
    from public.dating_profiles as profile
    where profile.user_id = p_reported_user_id
  ) then
    raise exception 'This profile is no longer available.';
  end if;

  insert into public.user_reports (
    reporter_id,
    reported_user_id,
    reason,
    content_type
  )
  values (
    v_reporter_id,
    p_reported_user_id,
    p_reason,
    'member'
  );

  insert into public.blocked_users (blocker_id, blocked_id)
  values (v_reporter_id::text, p_reported_user_id::text)
  on conflict (blocker_id, blocked_id) do nothing;
end;
$$;

revoke all on function public.report_discovery_profile(uuid, text)
  from public, anon, authenticated;
grant execute on function public.report_discovery_profile(uuid, text)
  to authenticated;
