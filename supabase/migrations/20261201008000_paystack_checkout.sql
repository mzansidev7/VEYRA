create table if not exists public.paystack_customers (
  user_id uuid primary key references auth.users (id) on delete cascade,
  customer_code text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.paystack_customers enable row level security;
revoke all on public.paystack_customers from public, anon, authenticated;
grant all on public.paystack_customers to service_role;

alter table public.payment_transactions
  add column if not exists plan_id uuid
    references public.plans (id) on delete restrict,
  add column if not exists idempotency_key uuid,
  add column if not exists checkout_url text;

create unique index if not exists payment_transactions_user_idempotency_key_idx
  on public.payment_transactions (user_id, idempotency_key)
  where idempotency_key is not null;

create unique index if not exists payment_transactions_one_pending_per_user_idx
  on public.payment_transactions (user_id)
  where provider = 'paystack' and status = 'pending';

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
      return jsonb_build_object('outcome', 'idempotency_conflict');
    end if;

    return jsonb_build_object(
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
    return jsonb_build_object('outcome', 'invalid_plan');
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
      and subscription.status = 'active'
      and current_plan.tier <> 'free'
      and subscription.current_period_end > pg_catalog.now()
  ) then
    return jsonb_build_object('outcome', 'already_subscribed');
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

    return jsonb_build_object(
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

  return jsonb_build_object(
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

create or replace function public.save_paystack_checkout_url(
  p_reference text,
  p_checkout_url text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_reference is null
    or p_checkout_url is null
    or p_checkout_url !~ '^https://checkout\.paystack\.com/'
  then
    raise exception 'The checkout details are invalid.'
      using errcode = '22023';
  end if;

  update public.payment_transactions
  set checkout_url = p_checkout_url
  where provider = 'paystack'
    and provider_reference = p_reference
    and status = 'pending';

  return found;
end;
$$;

revoke all on function public.save_paystack_checkout_url(text, text)
  from public, anon, authenticated;
grant execute on function public.save_paystack_checkout_url(text, text)
  to service_role;

create or replace function public.fail_paystack_checkout(p_reference text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.payment_transactions
  set status = 'failed',
      completed_at = pg_catalog.now()
  where provider = 'paystack'
    and provider_reference = p_reference
    and status = 'pending';

  return found;
end;
$$;

revoke all on function public.fail_paystack_checkout(text)
  from public, anon, authenticated;
grant execute on function public.fail_paystack_checkout(text)
  to service_role;

create or replace function public.complete_paystack_checkout(
  p_reference text,
  p_amount_cents integer,
  p_currency text,
  p_paid_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_transaction public.payment_transactions%rowtype;
  v_plan public.plans%rowtype;
  v_subscription public.subscriptions%rowtype;
  v_period_end timestamptz;
  v_requires_review boolean := false;
begin
  select payment.*
  into v_transaction
  from public.payment_transactions as payment
  where payment.provider = 'paystack'
    and payment.provider_reference = p_reference
  for update;

  if not found then
    return jsonb_build_object('outcome', 'not_found');
  end if;

  if v_transaction.status = 'succeeded' then
    return jsonb_build_object('outcome', 'already_completed');
  end if;

  if v_transaction.status not in ('pending', 'failed', 'cancelled')
    or p_amount_cents is distinct from v_transaction.amount_cents
    or p_currency is distinct from v_transaction.currency
    or p_paid_at is null
    or v_transaction.plan_id is null
  then
    return jsonb_build_object('outcome', 'payment_mismatch');
  end if;

  select plan.*
  into v_plan
  from public.plans as plan
  where plan.id = v_transaction.plan_id;

  select subscription.*
  into v_subscription
  from public.subscriptions as subscription
  where subscription.user_id = v_transaction.user_id
  for update;

  if not found then
    raise exception 'The user subscription is not configured.'
      using errcode = 'P0001';
  end if;

  if v_subscription.status = 'active'
    and v_subscription.current_period_end > p_paid_at
  then
    if v_subscription.plan_id = v_plan.id then
      v_period_end := greatest(
        v_subscription.current_period_end,
        p_paid_at
      ) + case
        when v_plan.billing_interval = 'monthly' then interval '1 month'
        else interval '1 year'
      end;
      update public.subscriptions
      set current_period_end = v_period_end,
          cancel_at_period_end = false,
          cancelled_at = null
      where id = v_subscription.id;
    else
      v_requires_review := true;
    end if;
  else
    v_period_end := p_paid_at + case
      when v_plan.billing_interval = 'monthly' then interval '1 month'
      else interval '1 year'
    end;
    update public.subscriptions
    set plan_id = v_plan.id,
        status = 'active',
        current_period_start = p_paid_at,
        current_period_end = v_period_end,
        cancel_at_period_end = false,
        cancelled_at = null
    where id = v_subscription.id;
  end if;

  update public.payment_transactions
  set status = 'succeeded',
      completed_at = p_paid_at,
      metadata = metadata || jsonb_build_object(
        'verified_by', 'paystack_transaction_verify',
        'requires_review', v_requires_review
      )
  where id = v_transaction.id;

  return jsonb_build_object(
    'outcome', case when v_requires_review then 'requires_review' else 'completed' end,
    'userId', v_transaction.user_id,
    'planId', v_plan.id
  );
end;
$$;

revoke all on function public.complete_paystack_checkout(text, integer, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.complete_paystack_checkout(text, integer, text, timestamptz)
  to service_role;

comment on table public.paystack_customers is
  'Paystack customer identifiers; accessible only to trusted server functions.';
comment on column public.payment_transactions.checkout_url is
  'Private Paystack authorization URL for resuming a pending checkout.';
