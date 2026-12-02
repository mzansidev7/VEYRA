create table if not exists public.plans (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique
    check (slug ~ '^[a-z0-9]+(_[a-z0-9]+)*$'),
  name text not null,
  tier text not null check (tier in ('free', 'plus', 'premium', 'elite')),
  billing_interval text not null
    check (billing_interval in ('free', 'monthly', 'annually')),
  amount_cents integer not null check (amount_cents >= 0),
  currency text not null default 'ZAR' check (currency = 'ZAR'),
  description text not null,
  paystack_plan_code text unique,
  is_active boolean not null default true,
  sort_order integer not null unique check (sort_order >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint plans_interval_amount_code_check check (
    (
      tier = 'free'
      and billing_interval = 'free'
      and amount_cents = 0
      and paystack_plan_code is null
    )
    or (
      tier <> 'free'
      and billing_interval in ('monthly', 'annually')
      and amount_cents > 0
      and paystack_plan_code is not null
    )
  )
);

alter table public.plans enable row level security;
revoke all on public.plans from public, anon, authenticated;
grant select on public.plans to authenticated;
grant all on public.plans to service_role;

drop policy if exists "Authenticated users can view active plans"
  on public.plans;
create policy "Authenticated users can view active plans"
  on public.plans
  for select
  to authenticated
  using (is_active);

insert into public.plans (
  slug,
  name,
  tier,
  billing_interval,
  amount_cents,
  currency,
  description,
  paystack_plan_code,
  is_active,
  sort_order
)
values
  (
    'free',
    'Free',
    'free',
    'free',
    0,
    'ZAR',
    'Start your VEYRA journey. Create your profile, discover people and explore opportunities to build meaningful connections.',
    null,
    true,
    0
  ),
  (
    'plus_monthly',
    'VEYRA Plus Monthly',
    'plus',
    'monthly',
    9900,
    'ZAR',
    'Enjoy more ways to discover meaningful connections. VEYRA Plus provides an enhanced dating experience with additional discovery opportunities and features.',
    'PLN_7grny36b6imndp1',
    true,
    1
  ),
  (
    'plus_annual',
    'VEYRA Plus Annual',
    'plus',
    'annually',
    79900,
    'ZAR',
    'Enjoy more ways to discover meaningful connections. VEYRA Plus provides an enhanced dating experience with additional discovery opportunities and features.',
    'PLN_h2p32c5mt114qiz',
    true,
    2
  ),
  (
    'premium_monthly',
    'VEYRA Premium Monthly',
    'premium',
    'monthly',
    17900,
    'ZAR',
    'Take your dating experience further with enhanced discovery, additional profile insights and more ways to explore potential connections.',
    'PLN_xehkxedt w3jzcbw',
    true,
    3
  ),
  (
    'premium_annual',
    'VEYRA Premium Annual',
    'premium',
    'annually',
    149900,
    'ZAR',
    'Take your dating experience further with enhanced discovery, additional profile insights and more ways to explore potential connections.',
    'PLN_mcsoi4j7miwfzyu',
    true,
    4
  ),
  (
    'elite_monthly',
    'VEYRA Elite Monthly',
    'elite',
    'monthly',
    29900,
    'ZAR',
    'Experience VEYRA at its fullest with an elevated dating experience, enhanced discovery tools and exclusive personalisation features.',
    'PLN_8o5vro5ogo8lo2u',
    true,
    5
  ),
  (
    'elite_annual',
    'VEYRA Elite Annual',
    'elite',
    'annually',
    249900,
    'ZAR',
    'Experience VEYRA at its fullest with an elevated dating experience, enhanced discovery tools and exclusive personalisation features.',
    'PLN_p53f5tl0a467sf7',
    true,
    6
  )
on conflict (slug) do update
set name = excluded.name,
    tier = excluded.tier,
    billing_interval = excluded.billing_interval,
    amount_cents = excluded.amount_cents,
    currency = excluded.currency,
    description = excluded.description,
    paystack_plan_code = excluded.paystack_plan_code,
    is_active = excluded.is_active,
    sort_order = excluded.sort_order,
    updated_at = now();
