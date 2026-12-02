update public.plans
set paystack_plan_code = 'PLN_xehkxedtw3jzcbw'
where slug = 'premium_monthly'
  and paystack_plan_code = 'PLN_xehkxedt w3jzcbw';

create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  plan_id uuid not null references public.plans (id) on delete restrict,
  status text not null default 'active'
    check (status in (
      'active',
      'pending',
      'past_due',
      'cancelled',
      'expired',
      'incomplete'
    )),
  current_period_start timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint subscriptions_period_order_check check (
    current_period_start is null
    or current_period_end is null
    or current_period_end > current_period_start
  )
);

create index if not exists subscriptions_plan_status_idx
  on public.subscriptions (plan_id, status);

create table if not exists public.payment_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  subscription_id uuid references public.subscriptions (id) on delete set null,
  provider text not null default 'paystack'
    check (provider in ('paystack')),
  provider_reference text,
  amount_cents integer not null check (amount_cents >= 0),
  currency text not null default 'ZAR' check (currency = 'ZAR'),
  status text not null
    check (status in (
      'pending',
      'succeeded',
      'failed',
      'refunded',
      'partially_refunded',
      'cancelled'
    )),
  metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(metadata) = 'object'),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payment_transactions_provider_reference_key
    unique (provider, provider_reference)
);

create index if not exists payment_transactions_user_created_idx
  on public.payment_transactions (user_id, created_at desc);
create index if not exists payment_transactions_subscription_idx
  on public.payment_transactions (subscription_id)
  where subscription_id is not null;

alter table public.subscriptions enable row level security;
alter table public.payment_transactions enable row level security;

revoke all on public.subscriptions from public, anon, authenticated;
grant select on public.subscriptions to authenticated;
grant all on public.subscriptions to service_role;

revoke all on public.payment_transactions
  from public, anon, authenticated;
grant select (
  id,
  user_id,
  subscription_id,
  amount_cents,
  currency,
  status,
  completed_at,
  created_at,
  updated_at
) on public.payment_transactions to authenticated;
grant all on public.payment_transactions to service_role;

drop policy if exists "Users can view their own subscription"
  on public.subscriptions;
create policy "Users can view their own subscription"
  on public.subscriptions
  for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Users can view their own payment transactions"
  on public.payment_transactions;
create policy "Users can view their own payment transactions"
  on public.payment_transactions
  for select
  to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.set_subscription_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

revoke all on function public.set_subscription_updated_at()
  from public, anon, authenticated;

drop trigger if exists subscriptions_set_updated_at
  on public.subscriptions;
create trigger subscriptions_set_updated_at
  before update on public.subscriptions
  for each row
  execute function public.set_subscription_updated_at();

drop trigger if exists payment_transactions_set_updated_at
  on public.payment_transactions;
create trigger payment_transactions_set_updated_at
  before update on public.payment_transactions
  for each row
  execute function public.set_subscription_updated_at();

create or replace function public.assign_free_subscription_to_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_free_plan_id uuid;
begin
  select plan.id
  into v_free_plan_id
  from public.plans as plan
  where plan.slug = 'free'
    and plan.tier = 'free'
    and plan.billing_interval = 'free'
    and plan.amount_cents = 0
    and plan.is_active;

  if v_free_plan_id is null then
    raise exception 'The active Free plan is not configured.'
      using errcode = 'P0001';
  end if;

  insert into public.subscriptions (
    user_id,
    plan_id,
    status
  )
  values (
    new.id,
    v_free_plan_id,
    'active'
  )
  on conflict (user_id) do nothing;

  return new;
end;
$$;

revoke all on function public.assign_free_subscription_to_new_user()
  from public, anon, authenticated;

drop trigger if exists assign_free_subscription_after_auth_insert
  on auth.users;
create trigger assign_free_subscription_after_auth_insert
  after insert on auth.users
  for each row
  execute function public.assign_free_subscription_to_new_user();

insert into public.subscriptions (user_id, plan_id, status)
select account.id, free_plan.id, 'active'
from auth.users as account
cross join public.plans as free_plan
where free_plan.slug = 'free'
  and free_plan.tier = 'free'
  and free_plan.billing_interval = 'free'
  and free_plan.amount_cents = 0
  and free_plan.is_active
on conflict (user_id) do nothing;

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

  select jsonb_build_object(
    'planSlug', plan.slug,
    'planName', plan.name,
    'tier', plan.tier,
    'status', coalesce(subscription.status, 'active'),
    'hasPaidAccess', coalesce(
      plan.tier <> 'free'
      and subscription.status = 'active'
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
