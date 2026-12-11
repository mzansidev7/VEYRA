create table if not exists public.subscription_entitlement_config_versions (
  version smallint primary key check (version > 0),
  status text not null check (status in ('active', 'retired')),
  global_rules jsonb not null default '{}'::jsonb
    check (jsonb_typeof(global_rules) = 'object'),
  created_at timestamptz not null default now()
);

create unique index if not exists subscription_entitlement_one_active_version_idx
  on public.subscription_entitlement_config_versions (status)
  where status = 'active';

create table if not exists public.subscription_entitlement_configs (
  version smallint not null
    references public.subscription_entitlement_config_versions (version),
  tier text not null check (tier in ('free', 'plus', 'premium', 'elite')),
  parent_tier text check (
    parent_tier is null
    or parent_tier in ('free', 'plus', 'premium', 'elite')
  ),
  features jsonb not null check (jsonb_typeof(features) = 'object'),
  primary key (version, tier),
  check (parent_tier is null or parent_tier <> tier)
);

create table if not exists public.subscription_entitlement_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  feature_key text not null,
  period_start date not null,
  used integer not null default 0 check (used >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, feature_key, period_start)
);

alter table public.subscription_entitlement_config_versions enable row level security;
alter table public.subscription_entitlement_configs enable row level security;
alter table public.subscription_entitlement_usage enable row level security;

revoke all on public.subscription_entitlement_config_versions,
  public.subscription_entitlement_configs,
  public.subscription_entitlement_usage
  from public, anon, authenticated;
grant select on public.subscription_entitlement_config_versions,
  public.subscription_entitlement_configs
  to service_role;
grant all on public.subscription_entitlement_usage to service_role;

insert into public.subscription_entitlement_config_versions (
  version,
  status,
  global_rules
)
values (
  1,
  'active',
  '{
    "explore.daily_decisions": {
      "status": "existing",
      "type": "limit",
      "value": 20,
      "unit": "decisions",
      "period": "daily",
      "applies_to": "all_tiers",
      "includes": ["like", "superlike", "pass"],
      "is_entitlement": false,
      "reset_policy": "preserve_existing_behavior"
    }
  }'::jsonb
)
on conflict (version) do update
set status = excluded.status,
    global_rules = excluded.global_rules;

insert into public.subscription_entitlement_configs (
  version,
  tier,
  parent_tier,
  features
)
values
(
  1,
  'free',
  null,
  '{
    "profile.creation": {"status":"approved","type":"boolean","value":true},
    "profile.customization": {"status":"approved","type":"boolean","value":true},
    "profile.photos": {"status":"approved","type":"boolean","value":true},
    "profile.voice_intro": {"status":"approved","type":"boolean","value":true},
    "dating.dna": {"status":"approved","type":"boolean","value":true},
    "dating.preferences": {"status":"approved","type":"boolean","value":true},
    "discovery.daily5.recommendations_per_day": {"status":"approved","type":"limit","value":5,"unit":"profiles","period":"calendar_day","reset_timezone":"Africa/Johannesburg"},
    "discovery.explore.daily_like_base": {"status":"pending","type":"limit","value":null,"unit":"likes","period":"calendar_day","reset_timezone":"Africa/Johannesburg","reason":"Free base daily likes allowance has not been approved."},
    "discovery.explore.likes_mode": {"status":"pending","type":"mode","value":null,"reason":"Free Explore like allowance has not been approved."},
    "likes.incoming": {"status":"approved","type":"boolean","value":false},
    "discovery.rewind_last_pass": {"status":"approved","type":"boolean","value":false},
    "discovery.filters_level": {"status":"approved","type":"level","value":"basic"},
    "chemistry.insight_level": {"status":"approved","type":"level","value":"basic"},
    "profile.visitor_history_days": {"status":"approved","type":"retention","value":30,"unit":"days"},
    "video_discovery.access": {"status":"approved","type":"boolean","value":true},
    "video_discovery.daily_opportunities": {"status":"pending","type":"limit","value":null,"unit":"opportunities","period":"calendar_day","reset_timezone":"Africa/Johannesburg","reason":"Free Video Discovery allowance has not been approved."},
    "daily5.replacements_per_day": {"status":"not_included","type":"limit","value":null,"unit":"profiles","period":"calendar_day"},
    "profile.boosts_per_month": {"status":"not_included","type":"limit","value":null,"unit":"credits","period":"calendar_month"},
    "privacy.incognito_mode": {"status":"approved","type":"boolean","value":false},
    "privacy.visibility_level": {"status":"approved","type":"level","value":"basic"},
    "identity_verification.available": {"status":"approved","type":"boolean","value":true},
    "safety.blocking": {"status":"approved","type":"boolean","value":true},
    "safety.reporting": {"status":"approved","type":"boolean","value":true},
    "safety.essential_privacy": {"status":"approved","type":"boolean","value":true},
    "account.deletion": {"status":"approved","type":"boolean","value":true}
  }'::jsonb
),
(
  1,
  'plus',
  'free',
  '{
    "discovery.explore.daily_like_bonus": {"status":"approved","type":"limit_bonus","value":5,"unit":"likes","period":"calendar_day","reset_timezone":"Africa/Johannesburg"},
    "likes.incoming": {"status":"approved","type":"boolean","value":true},
    "discovery.rewind_last_pass": {"status":"approved","type":"boolean","value":true},
    "discovery.filters_level": {"status":"approved","type":"level","value":"advanced"},
    "chemistry.insight_level": {"status":"approved","type":"level","value":"full_compatibility"},
    "profile.visitor_history_days": {"status":"approved","type":"retention","value":90,"unit":"days"}
  }'::jsonb
),
(
  1,
  'premium',
  'plus',
  '{
    "discovery.explore.likes_mode": {"status":"approved","type":"mode","value":"fair_use_unlimited"},
    "daily5.replacements_per_day": {"status":"approved","type":"limit","value":10,"unit":"profiles","period":"calendar_day","reset_timezone":"Africa/Johannesburg","replacement_scope":"one_profile_per_credit","tracks_usage":true},
    "profile.priority_exposure": {"status":"approved","type":"boolean","value":true},
    "chemistry.insight_level": {"status":"approved","type":"level","value":"advanced"},
    "profile.visitor_history_days": {"status":"approved","type":"retention","value":180,"unit":"days"},
    "privacy.incognito_mode": {"status":"approved","type":"boolean","value":true},
    "privacy.visibility_level": {"status":"approved","type":"level","value":"advanced"},
    "video_discovery.additional_daily_opportunities": {"status":"pending","type":"limit","value":null,"unit":"opportunities","period":"calendar_day","reset_timezone":"Africa/Johannesburg","reason":"Premium Video Discovery allowance has not been approved."}
  }'::jsonb
),
(
  1,
  'elite',
  'premium',
  '{
    "daily5.replacements_per_day": {"status":"pending","type":"limit","value":null,"unit":"profiles","period":"calendar_day","reset_timezone":"Africa/Johannesburg","replacement_scope":"one_profile_per_credit","tracks_usage":true,"reason":"Elite must exceed Premium, but its exact daily allowance has not been approved."},
    "discovery.priority_likes": {"status":"approved","type":"boolean","value":true,"action_key":"priority_like","recipient_placement":"prioritized","guarantees_match":false,"bypasses_preferences":false,"bypasses_blocks":false,"bypasses_privacy":false},
    "profile.boosts_per_month": {"status":"approved","type":"limit","value":3,"unit":"credits","period":"calendar_month","reset_timezone":"Africa/Johannesburg","tracks_usage":true},
    "profile.performance_insights": {"status":"approved","type":"level","value":"advanced"},
    "profile.visitor_history_days": {"status":"approved","type":"retention","value":365,"unit":"days"},
    "discovery.filters_level": {"status":"approved","type":"level","value":"premium"},
    "privacy.visibility_level": {"status":"approved","type":"level","value":"enhanced"},
    "profile.exclusive_badges": {"status":"approved","type":"boolean","value":true},
    "video_discovery.additional_daily_opportunities": {"status":"pending","type":"limit","value":null,"unit":"opportunities","period":"calendar_day","reset_timezone":"Africa/Johannesburg","reason":"Elite Video Discovery allowance has not been approved."}
  }'::jsonb
)
on conflict (version, tier) do update
set parent_tier = excluded.parent_tier,
    features = excluded.features;

create or replace function public.resolve_subscription_entitlements(
  p_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_membership jsonb;
  v_features jsonb := '{}'::jsonb;
  v_global_rules jsonb;
  v_effective_tier text;
  v_version smallint;
  v_period_start date;
  v_local_now timestamp without time zone;
  v_usage_map jsonb := '{}'::jsonb;
  v_feature_key text;
  v_rule jsonb;
  v_period text;
  v_used integer;
  v_reset_at timestamptz;
  v_config record;
begin
  if p_user_id is null then
    raise exception 'A user is required.'
      using errcode = '22023';
  end if;

  select version, global_rules
  into v_version, v_global_rules
  from public.subscription_entitlement_config_versions
  where status = 'active';

  if v_version is null then
    raise exception 'No active subscription entitlement configuration exists.'
      using errcode = 'P0001';
  end if;

  select
    case
      when plan.tier = 'free' then 'free'
      when subscription.status in ('active', 'past_due', 'cancelled')
        and subscription.current_period_start <= pg_catalog.now()
        and subscription.current_period_end > pg_catalog.now()
        then plan.tier
      else 'free'
    end,
    pg_catalog.jsonb_build_object(
      'planSlug', plan.slug,
      'planName', plan.name,
      'tier', plan.tier,
      'status', case
        when plan.tier = 'free' then 'active'
        when subscription.status in ('active', 'past_due', 'cancelled')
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
  into v_effective_tier, v_membership
  from public.plans as free_plan
  left join public.subscriptions as subscription
    on subscription.user_id = p_user_id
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

  if v_membership is null then
    raise exception 'The Free plan is not configured.'
      using errcode = 'P0001';
  end if;

  for v_config in
    with recursive tier_chain as (
      select config.tier, config.parent_tier, config.features, 0 as depth
      from public.subscription_entitlement_configs as config
      where config.version = v_version
        and config.tier = v_effective_tier

      union all

      select parent.tier, parent.parent_tier, parent.features, child.depth + 1
      from tier_chain as child
      join public.subscription_entitlement_configs as parent
        on parent.version = v_version
        and parent.tier = child.parent_tier
      where child.depth < 3
    )
    select features
    from tier_chain
    order by depth desc
  loop
    v_features := v_features || v_config.features;
  end loop;

  if v_features = '{}'::jsonb then
    raise exception 'The active tier has no entitlement configuration.'
      using errcode = 'P0001';
  end if;

  v_local_now := pg_catalog.clock_timestamp()
    at time zone 'Africa/Johannesburg';

  for v_feature_key, v_rule in
    select feature.key, feature.value
    from pg_catalog.jsonb_each(v_features) as feature
    where feature.value->>'tracks_usage' = 'true'
  loop
    v_period := v_rule->>'period';
    v_period_start := case v_period
      when 'calendar_day' then v_local_now::date
      when 'calendar_month' then pg_catalog.date_trunc('month', v_local_now)::date
      else null
    end;
    if v_period_start is null then
      raise exception 'Unsupported entitlement usage period: %', v_period
        using errcode = 'P0001';
    end if;

    select coalesce(usage_row.used, 0)
    into v_used
    from public.subscription_entitlement_usage as usage_row
    where usage_row.user_id = p_user_id
      and usage_row.feature_key = v_feature_key
      and usage_row.period_start = v_period_start;
    v_used := coalesce(v_used, 0);

    v_reset_at := case v_period
      when 'calendar_day' then
        (v_period_start + 1)::timestamp
          at time zone 'Africa/Johannesburg'
      when 'calendar_month' then
        (v_period_start + interval '1 month')
          at time zone 'Africa/Johannesburg'
    end;
    v_usage_map := v_usage_map || pg_catalog.jsonb_build_object(
      v_feature_key,
      pg_catalog.jsonb_build_object(
        'status', v_rule->>'status',
        'used', v_used,
        'limit', case
          when v_rule->>'status' = 'approved'
            then (v_rule->>'value')::integer
          else null
        end,
        'period', v_period,
        'reset_timezone', 'Africa/Johannesburg',
        'reset_at', v_reset_at
      )
    );
  end loop;

  return v_membership || pg_catalog.jsonb_build_object(
    'effectiveTier', v_effective_tier,
    'entitlementConfigVersion', v_version,
    'entitlements', v_features,
    'legacyRules', v_global_rules,
    'usage', v_usage_map
  );
end;
$$;

revoke all on function public.resolve_subscription_entitlements(uuid)
  from public, anon, authenticated;
grant execute on function public.resolve_subscription_entitlements(uuid)
  to service_role;

create or replace function public.get_my_subscription_entitlements()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'Authentication is required.'
      using errcode = '42501';
  end if;

  perform public.process_redeemed_memberships(v_user_id);
  return public.resolve_subscription_entitlements(v_user_id);
end;
$$;

revoke all on function public.get_my_subscription_entitlements()
  from public, anon, authenticated;
grant execute on function public.get_my_subscription_entitlements()
  to authenticated;
