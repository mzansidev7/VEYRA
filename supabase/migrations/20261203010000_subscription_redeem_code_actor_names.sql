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
        'createdByName', batch_creator.full_name,
        'createdByEmail', batch_creator.email,
        'createdAt', batch.created_at,
        'revokedBy', batch.revoked_by,
        'revokedByName', batch_revoker.full_name,
        'revokedByEmail', batch_revoker.email,
        'revokedAt', batch.revoked_at,
        'codes', coalesce(code_list.codes, '[]'::jsonb)
      ) as batch
    from public.subscription_redeem_code_batches as batch
    join public.plans as plan on plan.id = batch.plan_id
    left join public.staff_members as batch_creator
      on batch_creator.user_id = batch.created_by
    left join public.staff_members as batch_revoker
      on batch_revoker.user_id = batch.revoked_by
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
          'createdByName', code_creator.full_name,
          'createdByEmail', code_creator.email,
          'redeemedBy', code.redeemed_by,
          'redeemedByName', nullif(
            pg_catalog.btrim(profile.profile->'profile'->>'nickname'),
            ''
          ),
          'redeemedAt', code.redeemed_at,
          'revokedBy', code.revoked_by,
          'revokedByName', code_revoker.full_name,
          'revokedByEmail', code_revoker.email,
          'revokedAt', code.revoked_at,
          'createdAt', code.created_at
        )
        order by code.created_at
      ) as codes
      from public.subscription_redeem_codes as code
      left join public.staff_members as code_creator
        on code_creator.user_id = code.created_by
      left join public.staff_members as code_revoker
        on code_revoker.user_id = code.revoked_by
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
