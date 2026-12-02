create table if not exists public.paystack_subscription_credentials (
  user_id uuid primary key references auth.users (id) on delete cascade,
  subscription_code text not null unique,
  email_token text not null,
  provider_status text not null default 'active'
    check (provider_status in (
      'active',
      'non-renewing',
      'attention',
      'completed',
      'cancelled'
    )),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.paystack_subscription_credentials enable row level security;
revoke all on public.paystack_subscription_credentials
  from public, anon, authenticated;
grant all on public.paystack_subscription_credentials to service_role;

create or replace function public.record_paystack_subscription_credentials(
  p_customer_code text,
  p_subscription_code text,
  p_email_token text,
  p_plan_code text,
  p_provider_status text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_plan_id uuid;
  v_subscription public.subscriptions%rowtype;
  v_existing_code text;
begin
  if p_customer_code is null
    or p_customer_code !~ '^CUS_[A-Za-z0-9]+$'
    or p_subscription_code is null
    or p_subscription_code !~ '^SUB_[A-Za-z0-9]+$'
    or p_email_token is null
    or pg_catalog.length(p_email_token) not between 1 and 256
    or p_email_token <> pg_catalog.btrim(p_email_token)
    or p_plan_code is null
    or p_provider_status is null
    or p_provider_status not in (
      'active',
      'non-renewing',
      'attention',
      'completed',
      'cancelled'
    )
  then
    raise exception 'The Paystack subscription details are invalid.'
      using errcode = '22023';
  end if;

  select customer.user_id
  into v_user_id
  from public.paystack_customers as customer
  where customer.customer_code = p_customer_code;

  select plan.id
  into v_plan_id
  from public.plans as plan
  where plan.paystack_plan_code = p_plan_code
    and plan.is_active
    and plan.tier <> 'free';

  if v_user_id is null or v_plan_id is null or not exists (
    select 1
    from public.payment_transactions as payment
    where payment.user_id = v_user_id
      and payment.plan_id = v_plan_id
      and payment.provider = 'paystack'
      and payment.status in ('pending', 'succeeded')
  ) then
    return jsonb_build_object('outcome', 'unmatched');
  end if;

  select subscription.*
  into v_subscription
  from public.subscriptions as subscription
  where subscription.user_id = v_user_id
  for update;

  if not found then
    return jsonb_build_object('outcome', 'unmatched');
  end if;

  select credentials.subscription_code
  into v_existing_code
  from public.paystack_subscription_credentials as credentials
  where credentials.user_id = v_user_id
  for update;

  if exists (
    select 1
    from public.paystack_subscription_credentials as credentials
    where credentials.subscription_code = p_subscription_code
      and credentials.user_id <> v_user_id
  ) or (
    v_existing_code is not null
    and v_existing_code <> p_subscription_code
    and v_subscription.status not in ('cancelled', 'expired')
    and v_subscription.current_period_end > pg_catalog.now()
  ) then
    return jsonb_build_object('outcome', 'conflict');
  end if;

  insert into public.paystack_subscription_credentials (
    user_id,
    subscription_code,
    email_token,
    provider_status
  )
  values (
    v_user_id,
    p_subscription_code,
    p_email_token,
    p_provider_status
  )
  on conflict (user_id) do update
  set subscription_code = excluded.subscription_code,
      email_token = excluded.email_token,
      provider_status = excluded.provider_status,
      updated_at = pg_catalog.now();

  return jsonb_build_object('outcome', 'recorded');
end;
$$;

revoke all on function public.record_paystack_subscription_credentials(
  text,
  text,
  text,
  text,
  text
) from public, anon, authenticated;
grant execute on function public.record_paystack_subscription_credentials(
  text,
  text,
  text,
  text,
  text
) to service_role;

create or replace function public.reserve_paystack_checkout(
  p_user_id uuid,
  p_plan_slug text,
  p_idempotency_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan public.plans%rowtype;
  v_existing_plan public.plans%rowtype;
  v_transaction public.payment_transactions%rowtype;
  v_subscription public.subscriptions%rowtype;
  v_reference text;
begin
  if p_user_id is null or p_idempotency_key is null then
    raise exception 'A valid user and idempotency key are required.'
      using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_user_id::text, 0)
  );

  update public.payment_transactions
  set status = 'cancelled',
      completed_at = pg_catalog.now(),
      metadata = metadata || '{"cancellation_reason":"checkout_expired"}'::jsonb
  where user_id = p_user_id
    and provider = 'paystack'
    and status = 'pending'
    and created_at < pg_catalog.now() - interval '24 hours';

  select payment.*
  into v_transaction
  from public.payment_transactions as payment
  where payment.user_id = p_user_id
    and payment.idempotency_key = p_idempotency_key;

  if found then
    select plan.*
    into v_existing_plan
    from public.plans as plan
    where plan.id = v_transaction.plan_id;

    if not found or v_existing_plan.slug <> p_plan_slug then
      return pg_catalog.jsonb_build_object('outcome', 'idempotency_conflict');
    end if;

    return pg_catalog.jsonb_build_object(
      'outcome', 'existing',
      'transactionId', v_transaction.id,
      'reference', v_transaction.provider_reference,
      'status', v_transaction.status,
      'checkoutUrl', v_transaction.checkout_url,
      'amountCents', v_transaction.amount_cents,
      'currency', v_transaction.currency,
      'planSlug', v_existing_plan.slug,
      'planName', v_existing_plan.name
    );
  end if;

  select plan.*
  into v_plan
  from public.plans as plan
  where plan.slug = p_plan_slug
    and plan.is_active
    and plan.tier <> 'free'
    and plan.billing_interval in ('monthly', 'annually')
    and plan.paystack_plan_code is not null;

  if not found then
    return pg_catalog.jsonb_build_object('outcome', 'invalid_plan');
  end if;

  select subscription.*
  into v_subscription
  from public.subscriptions as subscription
  where subscription.user_id = p_user_id
  for update;

  if not found then
    raise exception 'The user subscription is not configured.'
      using errcode = 'P0001';
  end if;

  if exists (
    select 1
    from public.subscriptions as subscription
    join public.plans as current_plan
      on current_plan.id = subscription.plan_id
    where subscription.user_id = p_user_id
      and subscription.status in ('active', 'past_due', 'cancelled')
      and current_plan.tier <> 'free'
      and subscription.current_period_end > pg_catalog.now()
  ) then
    return pg_catalog.jsonb_build_object('outcome', 'already_subscribed');
  end if;

  select payment.*
  into v_transaction
  from public.payment_transactions as payment
  where payment.user_id = p_user_id
    and payment.provider = 'paystack'
    and payment.status = 'pending'
  for update;

  if found then
    select plan.*
    into v_existing_plan
    from public.plans as plan
    where plan.id = v_transaction.plan_id;

    return pg_catalog.jsonb_build_object(
      'outcome', 'checkout_pending',
      'transactionId', v_transaction.id,
      'reference', v_transaction.provider_reference,
      'status', v_transaction.status,
      'checkoutUrl', v_transaction.checkout_url,
      'amountCents', v_transaction.amount_cents,
      'currency', v_transaction.currency,
      'planSlug', v_existing_plan.slug,
      'planName', v_existing_plan.name
    );
  end if;

  v_reference := 'veyra_' || pg_catalog.replace(
    pg_catalog.gen_random_uuid()::text,
    '-',
    ''
  );

  insert into public.payment_transactions (
    user_id,
    subscription_id,
    provider,
    provider_reference,
    amount_cents,
    currency,
    status,
    plan_id,
    idempotency_key
  )
  values (
    p_user_id,
    v_subscription.id,
    'paystack',
    v_reference,
    v_plan.amount_cents,
    v_plan.currency,
    'pending',
    v_plan.id,
    p_idempotency_key
  )
  returning * into v_transaction;

  return pg_catalog.jsonb_build_object(
    'outcome', 'created',
    'transactionId', v_transaction.id,
    'reference', v_transaction.provider_reference,
    'status', v_transaction.status,
    'checkoutUrl', null,
    'amountCents', v_transaction.amount_cents,
    'currency', v_transaction.currency,
    'planCode', v_plan.paystack_plan_code,
    'planName', v_plan.name
  );
end;
$$;

revoke all on function public.reserve_paystack_checkout(uuid, text, uuid)
  from public, anon, authenticated;
grant execute on function public.reserve_paystack_checkout(uuid, text, uuid)
  to service_role;

create or replace function public.complete_paystack_recurring_payment(
  p_reference text,
  p_amount_cents integer,
  p_currency text,
  p_paid_at timestamptz,
  p_next_payment_date timestamptz,
  p_subscription_code text,
  p_customer_code text,
  p_plan_code text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_subscription public.subscriptions%rowtype;
  v_plan public.plans%rowtype;
  v_transaction public.payment_transactions%rowtype;
  v_period_start timestamptz;
begin
  if p_reference is null
    or pg_catalog.length(p_reference) not between 1 and 255
    or p_amount_cents is null
    or p_currency is null
    or p_paid_at is null
    or p_next_payment_date is null
    or p_subscription_code is null
    or p_customer_code is null
    or p_plan_code is null
  then
    raise exception 'The verified Paystack renewal is incomplete.'
      using errcode = '22023';
  end if;

  select credentials.user_id
  into v_user_id
  from public.paystack_subscription_credentials as credentials
  join public.paystack_customers as customer
    on customer.user_id = credentials.user_id
  where credentials.subscription_code = p_subscription_code
    and customer.customer_code = p_customer_code;

  if v_user_id is null then
    return jsonb_build_object('outcome', 'unmatched');
  end if;

  select subscription.*
  into v_subscription
  from public.subscriptions as subscription
  where subscription.user_id = v_user_id
  for update;

  if not found then
    return jsonb_build_object('outcome', 'unmatched');
  end if;

  select plan.*
  into v_plan
  from public.plans as plan
  where plan.id = v_subscription.plan_id
    and plan.paystack_plan_code = p_plan_code
    and plan.tier <> 'free'
    and plan.is_active;

  if not found then
    return jsonb_build_object('outcome', 'payment_mismatch');
  end if;

  if p_amount_cents is distinct from v_plan.amount_cents
    or p_currency is distinct from v_plan.currency
    or p_next_payment_date <= p_paid_at
  then
    return jsonb_build_object('outcome', 'payment_mismatch');
  end if;

  v_period_start := case
    when v_subscription.current_period_end > p_paid_at
      then v_subscription.current_period_end
    else p_paid_at
  end;
  if p_next_payment_date <= v_period_start then
    return jsonb_build_object('outcome', 'payment_mismatch');
  end if;

  select payment.*
  into v_transaction
  from public.payment_transactions as payment
  where payment.provider = 'paystack'
    and payment.provider_reference = p_reference
  for update;

  if found then
    if v_transaction.user_id <> v_user_id
      or v_transaction.plan_id is distinct from v_plan.id
      or v_transaction.amount_cents is distinct from p_amount_cents
      or v_transaction.currency is distinct from p_currency
    then
      return jsonb_build_object('outcome', 'payment_mismatch');
    end if;
    if v_transaction.status = 'succeeded' then
      return jsonb_build_object('outcome', 'already_completed');
    end if;
    if v_transaction.status not in ('pending', 'failed', 'cancelled') then
      return jsonb_build_object('outcome', 'payment_mismatch');
    end if;

    update public.payment_transactions
    set status = 'succeeded',
        completed_at = p_paid_at,
        metadata = metadata || pg_catalog.jsonb_build_object(
          'verified_by', 'paystack_transaction_verify',
          'transaction_type', 'recurring_renewal',
          'subscription_code', p_subscription_code
        )
    where id = v_transaction.id;
  else
    insert into public.payment_transactions (
      user_id,
      subscription_id,
      provider,
      provider_reference,
      amount_cents,
      currency,
      status,
      plan_id,
      completed_at,
      metadata
    )
    values (
      v_user_id,
      v_subscription.id,
      'paystack',
      p_reference,
      p_amount_cents,
      p_currency,
      'succeeded',
      v_plan.id,
      p_paid_at,
      pg_catalog.jsonb_build_object(
        'verified_by', 'paystack_transaction_verify',
        'transaction_type', 'recurring_renewal',
        'subscription_code', p_subscription_code
      )
    );
  end if;

  update public.subscriptions
  set status = 'active',
      current_period_start = v_period_start,
      current_period_end = p_next_payment_date,
      cancel_at_period_end = false,
      cancelled_at = null
  where id = v_subscription.id;

  update public.paystack_subscription_credentials
  set provider_status = 'active',
      updated_at = pg_catalog.now()
  where user_id = v_user_id;

  return jsonb_build_object(
    'outcome', 'completed',
    'userId', v_user_id,
    'planId', v_plan.id
  );
end;
$$;

revoke all on function public.complete_paystack_recurring_payment(
  text,
  integer,
  text,
  timestamptz,
  timestamptz,
  text,
  text,
  text
) from public, anon, authenticated;
grant execute on function public.complete_paystack_recurring_payment(
  text,
  integer,
  text,
  timestamptz,
  timestamptz,
  text,
  text,
  text
) to service_role;

create or replace function public.apply_paystack_subscription_event(
  p_subscription_code text,
  p_event_type text,
  p_provider_status text,
  p_event_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_subscription public.subscriptions%rowtype;
begin
  if p_subscription_code is null
    or p_subscription_code !~ '^SUB_[A-Za-z0-9]+$'
    or p_event_type not in (
      'invoice.payment_failed',
      'subscription.not_renew',
      'subscription.disable'
    )
    or p_provider_status is null
    or p_provider_status not in (
      'active',
      'non-renewing',
      'attention',
      'completed',
      'cancelled'
    )
  then
    raise exception 'The Paystack subscription event is invalid.'
      using errcode = '22023';
  end if;

  select credentials.user_id
  into v_user_id
  from public.paystack_subscription_credentials as credentials
  where credentials.subscription_code = p_subscription_code
  for update;

  if v_user_id is null then
    return jsonb_build_object('outcome', 'unmatched');
  end if;

  select subscription.*
  into v_subscription
  from public.subscriptions as subscription
  where subscription.user_id = v_user_id
  for update;

  if not found then
    return jsonb_build_object('outcome', 'unmatched');
  end if;

  update public.paystack_subscription_credentials
  set provider_status = p_provider_status,
      updated_at = pg_catalog.now()
  where user_id = v_user_id;

  if p_event_type = 'subscription.not_renew' then
    update public.subscriptions
    set cancel_at_period_end = true,
        cancelled_at = coalesce(cancelled_at, p_event_at, pg_catalog.now()),
        status = case
          when current_period_end <= pg_catalog.now() then 'expired'
          else status
        end
    where id = v_subscription.id;
  elsif p_event_type = 'invoice.payment_failed' then
    update public.subscriptions
    set status = case
          when status = 'cancelled' then 'cancelled'
          when current_period_end > pg_catalog.now() then 'past_due'
          else 'expired'
        end
    where id = v_subscription.id;
  else
    update public.subscriptions
    set status = case
          when current_period_end > pg_catalog.now() then 'cancelled'
          else 'expired'
        end,
        cancel_at_period_end = false,
        cancelled_at = coalesce(cancelled_at, p_event_at, pg_catalog.now())
    where id = v_subscription.id;
  end if;

  return jsonb_build_object('outcome', 'applied', 'userId', v_user_id);
end;
$$;

revoke all on function public.apply_paystack_subscription_event(
  text,
  text,
  text,
  timestamptz
) from public, anon, authenticated;
grant execute on function public.apply_paystack_subscription_event(
  text,
  text,
  text,
  timestamptz
) to service_role;

create or replace function public.request_paystack_subscription_cancellation(
  p_user_id uuid,
  p_subscription_code text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_subscription public.subscriptions%rowtype;
begin
  if p_user_id is null
    or p_subscription_code is null
    or p_subscription_code !~ '^SUB_[A-Za-z0-9]+$'
  then
    raise exception 'The cancellation request is invalid.'
      using errcode = '22023';
  end if;

  select subscription.*
  into v_subscription
  from public.subscriptions as subscription
  join public.paystack_subscription_credentials as credentials
    on credentials.user_id = subscription.user_id
  join public.plans as plan
    on plan.id = subscription.plan_id
  where subscription.user_id = p_user_id
    and credentials.subscription_code = p_subscription_code
    and plan.tier <> 'free'
  for update of subscription;

  if not found
    or v_subscription.current_period_end is null
    or v_subscription.current_period_end <= pg_catalog.now()
    or v_subscription.status not in ('active', 'past_due')
  then
    return jsonb_build_object('outcome', 'not_cancellable');
  end if;

  update public.subscriptions
  set cancel_at_period_end = true,
      cancelled_at = coalesce(cancelled_at, pg_catalog.now())
  where id = v_subscription.id;

  return jsonb_build_object(
    'outcome', 'scheduled',
    'currentPeriodEnd', v_subscription.current_period_end
  );
end;
$$;

revoke all on function public.request_paystack_subscription_cancellation(
  uuid,
  text
) from public, anon, authenticated;
grant execute on function public.request_paystack_subscription_cancellation(
  uuid,
  text
) to service_role;

create or replace function public.expire_subscription_lifecycle_records()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.subscriptions as subscription
  set status = 'expired',
      cancel_at_period_end = false,
      cancelled_at = coalesce(
        subscription.cancelled_at,
        subscription.current_period_end
      )
  from public.plans as plan
  where plan.id = subscription.plan_id
    and plan.tier <> 'free'
    and subscription.status in ('active', 'past_due', 'cancelled')
    and subscription.current_period_end is not null
    and subscription.current_period_end <= pg_catalog.now();

  update public.payment_transactions
  set status = 'cancelled',
      completed_at = pg_catalog.now(),
      metadata = metadata || '{"cancellation_reason":"checkout_expired"}'::jsonb
  where provider = 'paystack'
    and status = 'pending'
    and created_at < pg_catalog.now() - interval '24 hours';
end;
$$;

revoke all on function public.expire_subscription_lifecycle_records()
  from public, anon, authenticated;
grant execute on function public.expire_subscription_lifecycle_records()
  to service_role;

create extension if not exists pg_cron with schema pg_catalog;

do $$
declare
  v_job_id bigint;
begin
  for v_job_id in
    select jobid
    from cron.job
    where jobname = 'veyra-subscription-lifecycle-expiration'
  loop
    perform cron.unschedule(v_job_id);
  end loop;

  perform cron.schedule(
    'veyra-subscription-lifecycle-expiration',
    '*/15 * * * *',
    'select public.expire_subscription_lifecycle_records();'
  );
end;
$$;

create or replace function public.get_my_subscription_entitlements()
returns jsonb
language plpgsql
stable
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

  select pg_catalog.jsonb_build_object(
    'planSlug', plan.slug,
    'planName', plan.name,
    'tier', plan.tier,
    'status', case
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
    'cancelledAt', subscription.cancelled_at
  )
  into v_result
  from public.plans as free_plan
  left join public.subscriptions as subscription
    on subscription.user_id = v_user_id
  join public.plans as plan
    on plan.id = coalesce(subscription.plan_id, free_plan.id)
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

comment on table public.paystack_subscription_credentials is
  'Private Paystack subscription credentials; accessible only to trusted server functions.';
comment on function public.expire_subscription_lifecycle_records() is
  'Expires paid memberships after their paid-through period and stale pending checkouts.';
