create table if not exists public.staff_notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  preferences jsonb not null
    default '{
      "new_support_tickets": {"in_app": true, "email": false, "push": true},
      "ticket_assignments": {"in_app": true, "email": false, "push": true},
      "escalations": {"in_app": true, "email": false, "push": true},
      "user_reports": {"in_app": true, "email": false, "push": true},
      "system_announcements": {"in_app": true, "email": false, "push": true}
    }'::jsonb
    check (jsonb_typeof(preferences) = 'object'),
  updated_at timestamptz not null default now()
);

create table if not exists public.staff_notifications (
  id uuid primary key default gen_random_uuid(),
  staff_member_id uuid not null references public.staff_members(id)
    on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  notification_type text not null check (notification_type in (
    'new_support_tickets',
    'ticket_assignments',
    'escalations',
    'user_reports',
    'system_announcements'
  )),
  source_table text not null check (source_table in (
    'support_ticket_events',
    'user_report_events',
    'notification_campaigns',
    'app_release_updates'
  )),
  source_id uuid not null,
  in_app_enabled boolean not null,
  title text not null check (char_length(btrim(title)) between 1 and 100),
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  unique (user_id, notification_type, source_table, source_id)
);

create index if not exists staff_notifications_user_created_idx
  on public.staff_notifications (user_id, created_at desc)
  where in_app_enabled;

create table if not exists public.staff_notification_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  auth_session_id uuid not null
    references public.staff_auth_sessions(auth_session_id) on delete cascade,
  expo_push_token text not null unique
    check (expo_push_token like 'ExponentPushToken[%]'
      or expo_push_token like 'ExpoPushToken[%]'),
  platform text not null check (platform in ('android', 'ios')),
  device_label text not null check (char_length(device_label) between 1 and 160),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists staff_notification_devices_user_session_idx
  on public.staff_notification_devices (user_id, auth_session_id);

alter table public.staff_notification_preferences enable row level security;
alter table public.staff_notifications enable row level security;
alter table public.staff_notification_devices enable row level security;

revoke all on public.staff_notification_preferences,
  public.staff_notifications,
  public.staff_notification_devices
  from public, anon, authenticated;
grant all on public.staff_notification_preferences,
  public.staff_notifications,
  public.staff_notification_devices
  to service_role;

create or replace function public.get_my_staff_notification_preferences()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  if not public.staff_has_permission('dashboard.view') then
    raise exception 'Active staff access with multi-factor authentication is required.'
      using errcode = '42501';
  end if;

  select preferences.preferences
  into result
  from public.staff_notification_preferences as preferences
  where preferences.user_id = (select auth.uid());

  return coalesce(result, '{
    "new_support_tickets": {"in_app": true, "email": false, "push": true},
    "ticket_assignments": {"in_app": true, "email": false, "push": true},
    "escalations": {"in_app": true, "email": false, "push": true},
    "user_reports": {"in_app": true, "email": false, "push": true},
    "system_announcements": {"in_app": true, "email": false, "push": true}
  }'::jsonb);
end;
$$;

create or replace function public.save_my_staff_notification_preferences(
  p_preferences jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  preference_item record;
  preference_key text;
  channels text[] := array['in_app', 'email', 'push'];
begin
  if current_user_id is null
    or not public.staff_has_permission('dashboard.view')
  then
    raise exception 'Active staff access with multi-factor authentication is required.'
      using errcode = '42501';
  end if;

  if p_preferences is null
    or jsonb_typeof(p_preferences) <> 'object'
    or jsonb_object_length(p_preferences) <> 5
  then
    raise exception 'Notification preferences must include all five categories.'
      using errcode = '22023';
  end if;

  for preference_item in
    select key, value from jsonb_each(p_preferences)
  loop
    preference_key := preference_item.key;
    if preference_key not in (
      'new_support_tickets',
      'ticket_assignments',
      'escalations',
      'user_reports',
      'system_announcements'
    )
      or jsonb_typeof(preference_item.value) <> 'object'
      or jsonb_object_length(preference_item.value) <> 3
      or not (preference_item.value ?& channels)
      or jsonb_typeof(preference_item.value -> 'in_app') <> 'boolean'
      or jsonb_typeof(preference_item.value -> 'email') <> 'boolean'
      or jsonb_typeof(preference_item.value -> 'push') <> 'boolean'
    then
      raise exception 'Notification preference data is invalid.'
        using errcode = '22023';
    end if;
  end loop;

  insert into public.staff_notification_preferences (
    user_id,
    preferences,
    updated_at
  )
  values (current_user_id, p_preferences, now())
  on conflict (user_id) do update
  set preferences = excluded.preferences,
      updated_at = excluded.updated_at;

  return p_preferences;
end;
$$;

create or replace function public.get_my_staff_notifications(
  p_limit integer default 30
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.staff_has_permission('dashboard.view') then
    raise exception 'Active staff access with multi-factor authentication is required.'
      using errcode = '42501';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'The notification limit must be between 1 and 100.'
      using errcode = '22023';
  end if;

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', notification.id,
        'notification_type', notification.notification_type,
        'title', notification.title,
        'body', notification.body,
        'created_at', notification.created_at,
        'read_at', notification.read_at
      )
      order by notification.created_at desc
    )
    from (
      select id, notification_type, title, body, created_at, read_at
      from public.staff_notifications
      where user_id = (select auth.uid())
        and in_app_enabled
      order by created_at desc
      limit p_limit
    ) as notification
  ), '[]'::jsonb);
end;
$$;

create or replace function public.mark_my_staff_notification_read(
  p_notification_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.staff_has_permission('dashboard.view') then
    raise exception 'Active staff access with multi-factor authentication is required.'
      using errcode = '42501';
  end if;

  update public.staff_notifications
  set read_at = coalesce(read_at, now())
  where id = p_notification_id
    and user_id = (select auth.uid())
    and in_app_enabled;
end;
$$;

create or replace function public.register_my_staff_notification_device(
  p_expo_push_token text,
  p_platform text,
  p_device_label text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  current_session_id uuid := nullif(
    (select auth.jwt()) ->> 'session_id',
    ''
  )::uuid;
begin
  if current_user_id is null
    or not public.staff_has_permission('dashboard.view')
  then
    raise exception 'Active staff access with multi-factor authentication is required.'
      using errcode = '42501';
  end if;
  if p_expo_push_token is null
    or p_expo_push_token !~ '^Expo(nent)?PushToken\[[^]]+\]$'
    or p_platform not in ('android', 'ios')
    or p_device_label is null
    or char_length(btrim(p_device_label)) not between 1 and 160
    or p_device_label ~ '[[:cntrl:]]'
  then
    raise exception 'A valid mobile push device is required.'
      using errcode = '22023';
  end if;
  if current_session_id is null or not exists (
    select 1
    from public.staff_auth_sessions as session
    where session.auth_session_id = current_session_id
      and session.user_id = current_user_id
      and session.signed_out_at is null
      and session.revoked_at is null
  ) then
    raise exception 'The current staff session has not been registered.'
      using errcode = '42501';
  end if;

  insert into public.staff_notification_devices (
    user_id,
    auth_session_id,
    expo_push_token,
    platform,
    device_label,
    updated_at
  )
  values (
    current_user_id,
    current_session_id,
    p_expo_push_token,
    p_platform,
    btrim(p_device_label),
    now()
  )
  on conflict (expo_push_token) do update
  set user_id = excluded.user_id,
      auth_session_id = excluded.auth_session_id,
      platform = excluded.platform,
      device_label = excluded.device_label,
      updated_at = excluded.updated_at;
end;
$$;

create or replace function public.create_staff_notification(
  p_notification_type text,
  p_source_table text,
  p_source_id uuid,
  p_title text,
  p_body text,
  p_required_permission text default null,
  p_target_staff_member_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  recipient record;
  device record;
  notification_id uuid;
  inserted_notification_id uuid;
  in_app_enabled boolean;
  push_enabled boolean;
  push_payload jsonb;
begin
  if p_notification_type not in (
    'new_support_tickets',
    'ticket_assignments',
    'escalations',
    'user_reports',
    'system_announcements'
  )
    or p_source_table not in (
      'support_ticket_events',
      'user_report_events',
      'notification_campaigns',
      'app_release_updates'
    )
    or p_source_id is null
    or p_title is null
    or char_length(btrim(p_title)) not between 1 and 100
    or p_body is null
    or char_length(btrim(p_body)) not between 1 and 1000
  then
    raise exception 'Staff notification data is invalid.'
      using errcode = '22023';
  end if;

  for recipient in
    select distinct member.id, member.user_id,
      coalesce(
        (preferences.preferences -> p_notification_type ->> 'in_app')::boolean,
        true
      ) as wants_in_app,
      coalesce(
        (preferences.preferences -> p_notification_type ->> 'push')::boolean,
        true
      ) as wants_push
    from public.staff_members as member
    left join public.staff_notification_preferences as preferences
      on preferences.user_id = member.user_id
    where member.status = 'active'
      and (
        member.id = p_target_staff_member_id
        or (
          p_required_permission is not null
          and exists (
            select 1
            from public.staff_role_assignments as assignment
            join public.staff_role_permissions as role_permission
              on role_permission.role_code = assignment.role_code
            where assignment.staff_member_id = member.id
              and assignment.revoked_at is null
              and role_permission.permission_code = p_required_permission
          )
        )
        or (
          p_target_staff_member_id is null
          and p_required_permission is null
        )
      )
  loop
    notification_id := gen_random_uuid();
    in_app_enabled := recipient.wants_in_app;
    push_enabled := recipient.wants_push;
    inserted_notification_id := null;
    insert into public.staff_notifications (
      id,
      staff_member_id,
      user_id,
      notification_type,
      source_table,
      source_id,
      in_app_enabled,
      title,
      body
    )
    values (
      notification_id,
      recipient.id,
      recipient.user_id,
      p_notification_type,
      p_source_table,
      p_source_id,
      in_app_enabled,
      btrim(p_title),
      btrim(p_body)
    )
    on conflict (user_id, notification_type, source_table, source_id)
    do nothing
    returning id into inserted_notification_id;

    if inserted_notification_id is null or not push_enabled then
      continue;
    end if;

    for device in
      select notification_device.expo_push_token,
        notification_device.platform
      from public.staff_notification_devices as notification_device
      join public.staff_auth_sessions as session
        on session.auth_session_id = notification_device.auth_session_id
        and session.user_id = notification_device.user_id
      where notification_device.user_id = recipient.user_id
        and session.signed_out_at is null
        and session.revoked_at is null
        and session.last_seen_at >= now() - interval '30 days'
    loop
      push_payload := jsonb_build_object(
        'to', device.expo_push_token,
        'title', left(btrim(p_title), 100),
        'body', left(btrim(p_body), 1000),
        'sound', 'default',
        'priority', 'high',
        'channelId', 'veyra_staff',
        'data', jsonb_build_object(
          'type', 'staff_notification',
          'notificationId', notification_id,
          'notificationType', p_notification_type
        )
      );
      perform net.http_post(
        url := 'https://exp.host/--/api/v2/push/send',
        body := push_payload,
        headers := '{"Content-Type":"application/json"}'::jsonb,
        timeout_milliseconds := 2000
      );
    end loop;
  end loop;
end;
$$;

create or replace function public.notify_staff_support_ticket_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.action = 'created' then
    perform public.create_staff_notification(
      'new_support_tickets',
      'support_ticket_events',
      new.id,
      'New support ticket',
      'A new support request needs attention.',
      'support.view'
    );
  elsif new.action = 'assigned'
    and new.new_assigned_staff_member_id is not null
  then
    perform public.create_staff_notification(
      'ticket_assignments',
      'support_ticket_events',
      new.id,
      'Ticket assigned to you',
      'A support ticket was assigned to you.',
      null,
      new.new_assigned_staff_member_id
    );
  elsif new.action = 'escalated' then
    perform public.create_staff_notification(
      'escalations',
      'support_ticket_events',
      new.id,
      'Support ticket escalated',
      'An open support ticket was escalated for senior review.',
      'support.manage',
      new.new_assigned_staff_member_id
    );
  end if;
  return new;
end;
$$;

create or replace function public.notify_staff_user_report_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.action = 'submitted' then
    perform public.create_staff_notification(
      'user_reports',
      'user_report_events',
      new.id,
      'New user report',
      'A new report is waiting for review.',
      'moderation.view'
    );
  elsif new.action = 'escalated' then
    perform public.create_staff_notification(
      'escalations',
      'user_report_events',
      new.id,
      'User report escalated',
      'A user report was escalated for senior review.',
      'moderation.manage'
    );
  end if;
  return new;
end;
$$;

create or replace function public.notify_staff_announcement_campaign()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.campaign_type = 'announcement'
    and new.status = 'sent'
    and old.status is distinct from new.status
  then
    perform public.create_staff_notification(
      'system_announcements',
      'notification_campaigns',
      new.id,
      new.title,
      'A new VEYRA system announcement is available.',
      null
    );
  end if;
  return new;
end;
$$;

create or replace function public.notify_staff_app_release()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.create_staff_notification(
    'system_announcements',
    'app_release_updates',
    new.id,
    left('New VEYRA release: ' || new.version, 100),
    left(new.description, 1000),
    null
  );
  return new;
end;
$$;

drop trigger if exists staff_notification_on_support_ticket_event
  on public.support_ticket_events;
create trigger staff_notification_on_support_ticket_event
  after insert on public.support_ticket_events
  for each row execute function public.notify_staff_support_ticket_event();

drop trigger if exists staff_notification_on_user_report_event
  on public.user_report_events;
create trigger staff_notification_on_user_report_event
  after insert on public.user_report_events
  for each row execute function public.notify_staff_user_report_event();

drop trigger if exists staff_notification_on_announcement_campaign
  on public.notification_campaigns;
create trigger staff_notification_on_announcement_campaign
  after update of status on public.notification_campaigns
  for each row execute function public.notify_staff_announcement_campaign();

drop trigger if exists staff_notification_on_app_release
  on public.app_release_updates;
create trigger staff_notification_on_app_release
  after insert on public.app_release_updates
  for each row execute function public.notify_staff_app_release();

revoke all on function public.get_my_staff_notification_preferences()
  from public, anon;
revoke all on function public.save_my_staff_notification_preferences(jsonb)
  from public, anon;
revoke all on function public.get_my_staff_notifications(integer)
  from public, anon;
revoke all on function public.mark_my_staff_notification_read(uuid)
  from public, anon;
revoke all on function public.register_my_staff_notification_device(
  text, text, text
) from public, anon;
revoke all on function public.create_staff_notification(
  text, text, uuid, text, text, text, uuid
) from public, anon, authenticated;
revoke all on function public.notify_staff_support_ticket_event()
  from public, anon, authenticated;
revoke all on function public.notify_staff_user_report_event()
  from public, anon, authenticated;
revoke all on function public.notify_staff_announcement_campaign()
  from public, anon, authenticated;
revoke all on function public.notify_staff_app_release()
  from public, anon, authenticated;

grant execute on function public.get_my_staff_notification_preferences()
  to authenticated;
grant execute on function public.save_my_staff_notification_preferences(jsonb)
  to authenticated;
grant execute on function public.get_my_staff_notifications(integer)
  to authenticated;
grant execute on function public.mark_my_staff_notification_read(uuid)
  to authenticated;
grant execute on function public.register_my_staff_notification_device(
  text, text, text
) to authenticated;
