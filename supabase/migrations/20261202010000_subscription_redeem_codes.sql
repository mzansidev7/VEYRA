create extension if not exists pgcrypto with schema extensions;

alter table public.subscriptions
  add column if not exists source text not null default 'free'
    check (source in ('free', 'paystack', 'redeem_code'));

update public.subscriptions as subscription
set source = case when plan.tier = 'free' then 'free' else 'paystack' end
from public.plans as plan
where plan.id = subscription.plan_id;

create table if not exists public.subscription_redeem_code_batches (
  id uuid primary key default gen_random_uuid(),
  campaign_type text not null
    check (campaign_type in (
      'promotional',
      'influencer',
      'partnership',
      'giveaway',
      'gift',
      'compensation'
    )),
  label text,
  plan_id uuid not null references public.plans (id) on delete restrict,
  duration_months integer not null check (duration_months between 1 and 36),
  expires_at timestamptz,
  status text not null default 'active'
    check (status in ('active', 'revoked')),
  created_by uuid not null references auth.users (id) on delete restrict,
  revoked_by uuid references auth.users (id) on delete set null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  constraint subscription_redeem_code_batches_revocation_check check (
    (status = 'active' and revoked_at is null)
    or (status = 'revoked' and revoked_at is not null)
  )
);

create table if not exists public.subscription_redeem_codes (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.subscription_redeem_code_batches (id)
    on delete restrict,
  code_hash text not null unique
    check (code_hash ~ '^[0-9a-f]{64}$'),
  code_suffix text not null check (code_suffix ~ '^[A-HJ-NP-Z2-9]{5}$'),
  status text not null default 'active'
    check (status in ('active', 'redeemed', 'revoked')),
  created_by uuid not null references auth.users (id) on delete restrict,
  redeemed_by uuid references auth.users (id) on delete set null,
  redeemed_at timestamptz,
  revoked_by uuid references auth.users (id) on delete set null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  constraint subscription_redeem_codes_redemption_check check (
    (status = 'redeemed' and redeemed_at is not null)
    or status <> 'redeemed'
  ),
  constraint subscription_redeem_codes_revocation_check check (
    (status = 'revoked' and revoked_at is not null)
    or status <> 'revoked'
  )
);

create index if not exists subscription_redeem_codes_batch_idx
  on public.subscription_redeem_codes (batch_id, created_at);

create table if not exists public.subscription_redeemed_memberships (
  id uuid primary key default gen_random_uuid(),
  code_id uuid not null unique references public.subscription_redeem_codes (id)
    on delete restrict,
  user_id uuid not null references auth.users (id) on delete cascade,
  plan_id uuid not null references public.plans (id) on delete restrict,
  duration_months integer not null check (duration_months between 1 and 36),
  status text not null check (status in ('queued', 'active', 'expired')),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  redeemed_at timestamptz not null default now(),
  activated_at timestamptz,
  created_at timestamptz not null default now(),
  constraint subscription_redeemed_memberships_period_check
    check (ends_at > starts_at),
  constraint subscription_redeemed_memberships_activation_check check (
    (status = 'queued' and activated_at is null)
    or (status in ('active', 'expired') and activated_at is not null)
  ),
  constraint subscription_redeemed_memberships_code_user_key
    unique (code_id, user_id)
);

create index if not exists subscription_redeemed_memberships_user_status_idx
  on public.subscription_redeemed_memberships (user_id, status, starts_at);

create index if not exists subscription_redeemed_memberships_queued_idx
  on public.subscription_redeemed_memberships (starts_at, user_id)
  where status = 'queued';

alter table public.subscription_redeem_code_batches enable row level security;
alter table public.subscription_redeem_codes enable row level security;
alter table public.subscription_redeemed_memberships enable row level security;
revoke all on public.subscription_redeem_code_batches
  from public, anon, authenticated;
revoke all on public.subscription_redeem_codes
  from public, anon, authenticated;
revoke all on public.subscription_redeemed_memberships
  from public, anon, authenticated;
grant all on public.subscription_redeem_code_batches to service_role;
grant all on public.subscription_redeem_codes to service_role;
grant all on public.subscription_redeemed_memberships to service_role;

create or replace function public.set_subscription_source()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tier text;
begin
  select plan.tier
  into v_tier
  from public.plans as plan
  where plan.id = new.plan_id;

  if v_tier = 'free' then
    new.source := 'free';
  elsif new.source <> 'redeem_code'
    and (
      tg_op = 'INSERT'
      or new.plan_id is distinct from old.plan_id
      or new.current_period_end is distinct from old.current_period_end
    )
  then
    new.source := 'paystack';
  end if;

  return new;
end;
$$;

revoke all on function public.set_subscription_source()
  from public, anon, authenticated;

drop trigger if exists subscriptions_set_source on public.subscriptions;
create trigger subscriptions_set_source
  before insert or update of plan_id, current_period_end, source
  on public.subscriptions
  for each row
  execute function public.set_subscription_source();

create or replace function public.reflow_queued_redeemed_memberships()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tier text;
  v_next_start timestamptz;
  v_membership record;
begin
  select plan.tier
  into v_tier
  from public.plans as plan
  where plan.id = new.plan_id;

  if v_tier <> 'free'
    and new.status in ('active', 'past_due', 'cancelled')
    and new.current_period_end > pg_catalog.now()
  then
    v_next_start := new.current_period_end;
  else
    v_next_start := pg_catalog.now();
  end if;

  for v_membership in
    select membership.id, membership.duration_months
    from public.subscription_redeemed_memberships as membership
    where membership.user_id = new.user_id
      and membership.status = 'queued'
    order by membership.redeemed_at, membership.id
    for update
  loop
    update public.subscription_redeemed_memberships
    set starts_at = v_next_start,
        ends_at = v_next_start
          + pg_catalog.make_interval(months => v_membership.duration_months)
    where id = v_membership.id;

    select membership.ends_at
    into v_next_start
    from public.subscription_redeemed_memberships as membership
    where membership.id = v_membership.id;
  end loop;

  return new;
end;
$$;

revoke all on function public.reflow_queued_redeemed_memberships()
  from public, anon, authenticated;

drop trigger if exists subscriptions_reflow_redeemed_memberships
  on public.subscriptions;
create trigger subscriptions_reflow_redeemed_memberships
  after insert or update of plan_id, current_period_end, status
  on public.subscriptions
  for each row
  execute function public.reflow_queued_redeemed_memberships();

create or replace function public.create_subscription_redeem_code_batch(
  p_plan_tier text,
  p_duration_months integer,
  p_campaign_type text,
  p_label text,
  p_expires_at timestamptz,
  p_codes jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_plan_id uuid;
  v_batch_id uuid;
  v_code_count integer;
begin
  if v_user_id is null
    or not public.staff_has_permission('subscriptions.manage')
  then
    raise exception 'Subscription management permission is required.'
      using errcode = '42501';
  end if;
  if p_plan_tier is null
    or p_plan_tier not in ('plus', 'premium', 'elite')
    or p_duration_months is null
    or p_duration_months not between 1 and 36
    or p_campaign_type is null
    or p_campaign_type not in (
      'promotional',
      'influencer',
      'partnership',
      'giveaway',
      'gift',
      'compensation'
    )
    or (p_label is not null and pg_catalog.length(pg_catalog.btrim(p_label)) > 120)
    or (p_expires_at is not null and p_expires_at <= pg_catalog.now())
    or p_codes is null
    or pg_catalog.jsonb_typeof(p_codes) <> 'array'
    or pg_catalog.jsonb_array_length(p_codes) not between 1 and 500
  then
    raise exception 'The redeem code batch details are invalid.'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from pg_catalog.jsonb_array_elements(p_codes) as entry(value)
    where pg_catalog.jsonb_typeof(entry.value) <> 'object'
      or entry.value->>'hash' is null
      or entry.value->>'hash' !~ '^[0-9a-f]{64}$'
      or entry.value->>'suffix' is null
      or entry.value->>'suffix' !~ '^[A-HJ-NP-Z2-9]{5}$'
  ) or (
    select count(distinct entry.value->>'hash')
    from pg_catalog.jsonb_array_elements(p_codes) as entry(value)
  ) <> pg_catalog.jsonb_array_length(p_codes)
  then
    raise exception 'The generated redeem codes are invalid.'
      using errcode = '22023';
  end if;

  select plan.id
  into v_plan_id
  from public.plans as plan
  where plan.tier = p_plan_tier
    and plan.billing_interval = 'monthly'
    and plan.is_active
  order by plan.sort_order
  limit 1;

  if v_plan_id is null then
    raise exception 'The selected monthly plan is unavailable.'
      using errcode = 'P0002';
  end if;

  v_code_count := pg_catalog.jsonb_array_length(p_codes);
  insert into public.subscription_redeem_code_batches (
    campaign_type,
    label,
    plan_id,
    duration_months,
    expires_at,
    created_by
  )
  values (
    p_campaign_type,
    nullif(pg_catalog.btrim(p_label), ''),
    v_plan_id,
    p_duration_months,
    p_expires_at,
    v_user_id
  )
  returning id into v_batch_id;

  insert into public.subscription_redeem_codes (
    batch_id,
    code_hash,
    code_suffix,
    created_by
  )
  select
    v_batch_id,
    entry.value->>'hash',
    entry.value->>'suffix',
    v_user_id
  from pg_catalog.jsonb_array_elements(p_codes) as entry(value);

  insert into public.staff_audit_logs (
    actor_user_id,
    action,
    details
  )
  values (
    v_user_id,
    'subscription.redeem_codes.created',
    pg_catalog.jsonb_build_object(
      'batch_id', v_batch_id,
      'campaign_type', p_campaign_type,
      'plan_tier', p_plan_tier,
      'duration_months', p_duration_months,
      'code_count', v_code_count
    )
  );

  return pg_catalog.jsonb_build_object(
    'batchId', v_batch_id,
    'codeCount', v_code_count
  );
end;
$$;

revoke all on function public.create_subscription_redeem_code_batch(
  text,
  integer,
  text,
  text,
  timestamptz,
  jsonb
) from public, anon;
grant execute on function public.create_subscription_redeem_code_batch(
  text,
  integer,
  text,
  text,
  timestamptz,
  jsonb
) to authenticated;

create or replace function public.get_subscription_redeem_code_batches()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if auth.uid() is null
    or not public.staff_has_permission('subscriptions.manage')
  then
    raise exception 'Subscription management permission is required.'
      using errcode = '42501';
  end if;

  select coalesce(
    pg_catalog.jsonb_agg(recent.batch order by recent.created_at desc),
    '[]'::jsonb
  )
  into v_result
  from (
    select
      batch.created_at,
      pg_catalog.jsonb_build_object(
        'id', batch.id,
        'campaignType', batch.campaign_type,
        'label', batch.label,
        'planName', plan.name,
        'planTier', plan.tier,
        'durationMonths', batch.duration_months,
        'expiresAt', batch.expires_at,
        'status', case
          when batch.status = 'revoked' then 'revoked'
          when batch.expires_at <= pg_catalog.now() then 'expired'
          else 'active'
        end,
        'createdBy', batch.created_by,
        'createdAt', batch.created_at,
        'revokedBy', batch.revoked_by,
        'revokedAt', batch.revoked_at,
        'codes', coalesce(code_list.codes, '[]'::jsonb)
      ) as batch
    from public.subscription_redeem_code_batches as batch
    join public.plans as plan on plan.id = batch.plan_id
    left join lateral (
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', code.id,
          'suffix', code.code_suffix,
          'status', case
            when code.status = 'active'
              and batch.status = 'revoked' then 'revoked'
            when code.status = 'active'
              and batch.expires_at <= pg_catalog.now() then 'expired'
            else code.status
          end,
          'createdBy', code.created_by,
          'redeemedBy', code.redeemed_by,
          'redeemedByName', nullif(
            pg_catalog.btrim(profile.profile->'profile'->>'nickname'),
            ''
          ),
          'redeemedAt', code.redeemed_at,
          'revokedBy', code.revoked_by,
          'revokedAt', code.revoked_at,
          'createdAt', code.created_at
        )
        order by code.created_at
      ) as codes
      from public.subscription_redeem_codes as code
      left join public.subscription_redeemed_memberships as redemption
        on redemption.code_id = code.id
      left join public.dating_profiles as profile
        on profile.user_id = redemption.user_id
      where code.batch_id = batch.id
    ) as code_list on true
    order by batch.created_at desc
    limit 30
  ) as recent;

  return v_result;
end;
$$;

revoke all on function public.get_subscription_redeem_code_batches()
  from public, anon;
grant execute on function public.get_subscription_redeem_code_batches()
  to authenticated;

create or replace function public.revoke_subscription_redeem_code(
  p_code_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null
    or not public.staff_has_permission('subscriptions.manage')
  then
    raise exception 'Subscription management permission is required.'
      using errcode = '42501';
  end if;

  update public.subscription_redeem_codes as code
  set status = 'revoked',
      revoked_by = v_user_id,
      revoked_at = pg_catalog.now()
  from public.subscription_redeem_code_batches as batch
  where code.id = p_code_id
    and code.batch_id = batch.id
    and code.status = 'active'
    and batch.status = 'active'
    and (batch.expires_at is null or batch.expires_at > pg_catalog.now());

  if found then
    insert into public.staff_audit_logs (
      actor_user_id,
      action,
      details
    )
    values (
      v_user_id,
      'subscription.redeem_code.revoked',
      pg_catalog.jsonb_build_object('code_id', p_code_id)
    );
  end if;

  return found;
end;
$$;

revoke all on function public.revoke_subscription_redeem_code(uuid)
  from public, anon;
grant execute on function public.revoke_subscription_redeem_code(uuid)
  to authenticated;

create or replace function public.revoke_subscription_redeem_code_batch(
  p_batch_id uuid
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_revoked_count integer;
begin
  if v_user_id is null
    or not public.staff_has_permission('subscriptions.manage')
  then
    raise exception 'Subscription management permission is required.'
      using errcode = '42501';
  end if;

  update public.subscription_redeem_code_batches
  set status = 'revoked',
      revoked_by = v_user_id,
      revoked_at = pg_catalog.now()
  where id = p_batch_id
    and status = 'active';

  if not found then
    return 0;
  end if;

  update public.subscription_redeem_codes
  set status = 'revoked',
      revoked_by = v_user_id,
      revoked_at = pg_catalog.now()
  where batch_id = p_batch_id
    and status = 'active';
  get diagnostics v_revoked_count = row_count;

  insert into public.staff_audit_logs (
    actor_user_id,
    action,
    details
  )
  values (
    v_user_id,
    'subscription.redeem_code_batch.revoked',
    pg_catalog.jsonb_build_object(
      'batch_id', p_batch_id,
      'code_count', v_revoked_count
    )
  );

  return v_revoked_count;
end;
$$;

revoke all on function public.revoke_subscription_redeem_code_batch(uuid)
  from public, anon;
grant execute on function public.revoke_subscription_redeem_code_batch(uuid)
  to authenticated;

create or replace function public.process_redeemed_memberships(
  p_user_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_free_plan_id uuid;
  v_subscription record;
  v_membership public.subscription_redeemed_memberships%rowtype;
  v_period_start timestamptz;
  v_period_end timestamptz;
begin
  select plan.id
  into v_free_plan_id
  from public.plans as plan
  where plan.slug = 'free'
    and plan.tier = 'free'
    and plan.billing_interval = 'free'
  limit 1;

  if v_free_plan_id is null then
    raise exception 'The Free plan is not configured.'
      using errcode = 'P0001';
  end if;

  update public.subscription_redeemed_memberships as membership
  set status = 'expired'
  where membership.status = 'active'
    and membership.ends_at <= pg_catalog.now()
    and (p_user_id is null or membership.user_id = p_user_id);

  update public.subscriptions as subscription
  set plan_id = v_free_plan_id,
      status = 'active',
      current_period_start = null,
      current_period_end = null,
      cancel_at_period_end = false,
      cancelled_at = null,
      source = 'free'
  from public.plans as plan
  where plan.id = subscription.plan_id
    and subscription.source = 'redeem_code'
    and plan.tier <> 'free'
    and subscription.status in (
      'active',
      'past_due',
      'cancelled',
      'expired'
    )
    and subscription.current_period_end <= pg_catalog.now()
    and (p_user_id is null or subscription.user_id = p_user_id);

  for v_subscription in
    select subscription.id, subscription.user_id
    from public.subscriptions as subscription
    where (p_user_id is null or subscription.user_id = p_user_id)
      and not exists (
        select 1
        from public.plans as plan
        where plan.id = subscription.plan_id
          and plan.tier <> 'free'
          and subscription.status in ('active', 'past_due', 'cancelled')
          and subscription.current_period_end > pg_catalog.now()
      )
      and not (
        subscription.source = 'paystack'
        and not subscription.cancel_at_period_end
        and exists (
          select 1
          from public.paystack_subscription_credentials as credentials
          where credentials.user_id = subscription.user_id
            and credentials.provider_status in ('active', 'attention')
        )
      )
      and exists (
        select 1
        from public.subscription_redeemed_memberships as membership
        where membership.user_id = subscription.user_id
          and membership.status = 'queued'
          and membership.starts_at <= pg_catalog.now()
      )
    order by subscription.user_id
    for update of subscription skip locked
  loop
    select membership.*
    into v_membership
    from public.subscription_redeemed_memberships as membership
    where membership.user_id = v_subscription.user_id
      and membership.status = 'queued'
      and membership.starts_at <= pg_catalog.now()
    order by membership.starts_at, membership.redeemed_at, membership.id
    limit 1
    for update skip locked;

    if found then
      v_period_start := pg_catalog.now();
      v_period_end := v_period_start
        + pg_catalog.make_interval(months => v_membership.duration_months);

      update public.subscription_redeemed_memberships
      set status = 'active',
          starts_at = v_period_start,
          ends_at = v_period_end,
          activated_at = v_period_start
      where id = v_membership.id;

      update public.subscriptions
      set plan_id = v_membership.plan_id,
          status = 'active',
          current_period_start = v_period_start,
          current_period_end = v_period_end,
          cancel_at_period_end = false,
          cancelled_at = null,
          source = 'redeem_code'
      where id = v_subscription.id;
    end if;
  end loop;
end;
$$;

revoke all on function public.process_redeemed_memberships(uuid)
  from public, anon, authenticated;
grant execute on function public.process_redeemed_memberships(uuid)
  to service_role;

create or replace function public.redeem_subscription_code(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_normalized_code text;
  v_code_hash text;
  v_code_id uuid;
  v_batch_id uuid;
  v_code public.subscription_redeem_codes%rowtype;
  v_batch public.subscription_redeem_code_batches%rowtype;
  v_plan public.plans%rowtype;
  v_subscription public.subscriptions%rowtype;
  v_current_plan_tier text;
  v_queued_end timestamptz;
  v_is_membership_active boolean;
  v_is_queued boolean;
  v_period_start timestamptz;
  v_period_end timestamptz;
  v_redemption_id uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication is required.'
      using errcode = '42501';
  end if;
  if p_code is null or pg_catalog.length(pg_catalog.btrim(p_code)) > 64 then
    return pg_catalog.jsonb_build_object('outcome', 'invalid');
  end if;

  v_normalized_code := pg_catalog.upper(
    pg_catalog.regexp_replace(
      pg_catalog.btrim(p_code),
      '[^A-Za-z0-9]',
      '',
      'g'
    )
  );
  if v_normalized_code !~ '^VEYRA[A-HJ-NP-Z2-9]{20}$' then
    return pg_catalog.jsonb_build_object('outcome', 'invalid');
  end if;

  v_code_hash := pg_catalog.encode(
    extensions.digest(
      pg_catalog.convert_to(v_normalized_code, 'UTF8'),
      'sha256'
    ),
    'hex'
  );

  select code.id, code.batch_id
  into v_code_id, v_batch_id
  from public.subscription_redeem_codes as code
  where code.code_hash = v_code_hash;

  if v_code_id is null then
    return pg_catalog.jsonb_build_object('outcome', 'invalid');
  end if;

  perform public.process_redeemed_memberships(v_user_id);

  select subscription.*
  into v_subscription
  from public.subscriptions as subscription
  where subscription.user_id = v_user_id
  for update;

  if not found then
    raise exception 'Your subscription membership is not configured.'
      using errcode = 'P0001';
  end if;

  select batch.*
  into v_batch
  from public.subscription_redeem_code_batches as batch
  where batch.id = v_batch_id
  for update;

  select code.*
  into v_code
  from public.subscription_redeem_codes as code
  where code.id = v_code_id
  for update;

  if v_batch.status <> 'active' then
    return pg_catalog.jsonb_build_object('outcome', 'revoked');
  end if;
  if v_batch.expires_at is not null
    and v_batch.expires_at <= pg_catalog.now()
  then
    return pg_catalog.jsonb_build_object('outcome', 'expired');
  end if;
  if v_code.status = 'redeemed' then
    return pg_catalog.jsonb_build_object(
      'outcome',
      case when v_code.redeemed_by = v_user_id
        then 'already_redeemed'
        else 'used'
      end
    );
  end if;
  if v_code.status = 'revoked' then
    return pg_catalog.jsonb_build_object('outcome', 'revoked');
  end if;
  if v_code.status <> 'active' then
    return pg_catalog.jsonb_build_object('outcome', 'invalid');
  end if;

  select plan.*
  into v_plan
  from public.plans as plan
  where plan.id = v_batch.plan_id;

  if not found or v_plan.tier not in ('plus', 'premium', 'elite') then
    raise exception 'The redeem code plan is not configured.'
      using errcode = 'P0001';
  end if;

  select plan.tier
  into v_current_plan_tier
  from public.plans as plan
  where plan.id = v_subscription.plan_id;

  v_is_membership_active := coalesce(
    v_current_plan_tier <> 'free'
      and v_subscription.status in ('active', 'past_due', 'cancelled')
      and v_subscription.current_period_end > pg_catalog.now(),
    false
  ) or (
    v_subscription.source = 'paystack'
    and not v_subscription.cancel_at_period_end
    and exists (
      select 1
      from public.paystack_subscription_credentials as credentials
      where credentials.user_id = v_user_id
        and credentials.provider_status in ('active', 'attention')
    )
  );

  select max(membership.ends_at)
  into v_queued_end
  from public.subscription_redeemed_memberships as membership
  where membership.user_id = v_user_id
    and membership.status = 'queued';

  v_is_queued := v_is_membership_active or v_queued_end is not null;
  v_period_start := case
    when v_is_queued then greatest(
      coalesce(v_subscription.current_period_end, pg_catalog.now()),
      coalesce(v_queued_end, pg_catalog.now()),
      pg_catalog.now()
    )
    else pg_catalog.now()
  end;
  v_period_end := v_period_start
    + pg_catalog.make_interval(months => v_batch.duration_months);

  insert into public.subscription_redeemed_memberships (
    code_id,
    user_id,
    plan_id,
    duration_months,
    status,
    starts_at,
    ends_at,
    activated_at
  )
  values (
    v_code.id,
    v_user_id,
    v_plan.id,
    v_batch.duration_months,
    case when v_is_queued then 'queued' else 'active' end,
    v_period_start,
    v_period_end,
    case when v_is_queued then null else v_period_start end
  )
  returning id into v_redemption_id;

  update public.subscription_redeem_codes
  set status = 'redeemed',
      redeemed_by = v_user_id,
      redeemed_at = pg_catalog.now()
  where id = v_code.id;

  if not v_is_queued then
    update public.subscriptions
    set plan_id = v_plan.id,
        status = 'active',
        current_period_start = v_period_start,
        current_period_end = v_period_end,
        cancel_at_period_end = false,
        cancelled_at = null,
        source = 'redeem_code'
    where id = v_subscription.id;
  end if;

  return pg_catalog.jsonb_build_object(
    'outcome', case when v_is_queued then 'queued' else 'active' end,
    'redemptionId', v_redemption_id,
    'planName', v_plan.name,
    'durationMonths', v_batch.duration_months,
    'startsAt', v_period_start,
    'endsAt', v_period_end
  );
end;
$$;

revoke all on function public.redeem_subscription_code(text)
  from public, anon;
grant execute on function public.redeem_subscription_code(text)
  to authenticated;

create or replace function public.get_my_redeemed_memberships()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_result jsonb;
begin
  if v_user_id is null then
    raise exception 'Authentication is required.'
      using errcode = '42501';
  end if;

  perform public.process_redeemed_memberships(v_user_id);

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', membership.id,
        'planName', plan.name,
        'planTier', plan.tier,
        'durationMonths', membership.duration_months,
        'status', membership.status,
        'startsAt', membership.starts_at,
        'endsAt', membership.ends_at,
        'redeemedAt', membership.redeemed_at
      )
      order by membership.redeemed_at desc
    ),
    '[]'::jsonb
  )
  into v_result
  from public.subscription_redeemed_memberships as membership
  join public.plans as plan on plan.id = membership.plan_id
  where membership.user_id = v_user_id;

  return v_result;
end;
$$;

revoke all on function public.get_my_redeemed_memberships()
  from public, anon;
grant execute on function public.get_my_redeemed_memberships()
  to authenticated;

create or replace function public.get_my_subscription_entitlements()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_result jsonb;
begin
  if v_user_id is null then
    raise exception 'Authentication is required.'
      using errcode = '42501';
  end if;

  perform public.process_redeemed_memberships(v_user_id);

  select pg_catalog.jsonb_build_object(
    'planSlug', plan.slug,
    'planName', plan.name,
    'tier', plan.tier,
    'status', case
      when plan.tier = 'free' then 'active'
      when plan.tier <> 'free'
        and subscription.status in ('active', 'past_due', 'cancelled')
        and subscription.current_period_end <= pg_catalog.now()
        then 'expired'
      else coalesce(subscription.status, 'active')
    end,
    'hasPaidAccess', coalesce(
      plan.tier <> 'free'
      and subscription.status in ('active', 'past_due', 'cancelled')
      and subscription.current_period_start <= pg_catalog.now()
      and subscription.current_period_end > pg_catalog.now(),
      false
    ),
    'billingInterval', plan.billing_interval,
    'currentPeriodStart', subscription.current_period_start,
    'currentPeriodEnd', subscription.current_period_end,
    'cancelAtPeriodEnd', coalesce(subscription.cancel_at_period_end, false),
    'cancelledAt', subscription.cancelled_at,
    'source', case
      when plan.tier = 'free' then 'free'
      else coalesce(subscription.source, 'free')
    end
  )
  into v_result
  from public.plans as free_plan
  left join public.subscriptions as subscription
    on subscription.user_id = v_user_id
  join public.plans as plan
    on plan.id = case
      when subscription.current_period_end is not null
        and subscription.current_period_end <= pg_catalog.now()
        then free_plan.id
      else coalesce(subscription.plan_id, free_plan.id)
    end
  where free_plan.slug = 'free'
    and free_plan.tier = 'free'
    and free_plan.billing_interval = 'free';

  if v_result is null then
    raise exception 'The Free plan is not configured.'
      using errcode = 'P0001';
  end if;

  return v_result;
end;
$$;

revoke all on function public.get_my_subscription_entitlements()
  from public, anon, authenticated;
grant execute on function public.get_my_subscription_entitlements()
  to authenticated;

create extension if not exists pg_cron with schema pg_catalog;

do $$
declare
  v_job_id bigint;
begin
  for v_job_id in
    select jobid
    from cron.job
    where jobname = 'veyra-redeemed-membership-activation'
  loop
    perform cron.unschedule(v_job_id);
  end loop;

  perform cron.schedule(
    'veyra-redeemed-membership-activation',
    '* * * * *',
    'select public.process_redeemed_memberships();'
  );
end;
$$;
