do $migration$
declare
  v_signature regprocedure :=
    'public.can_view_online_presence(uuid)'::regprocedure;
  v_definition text;
  v_updated text;
  v_old text := 'coalesce(candidate_privacy.discovery_radius_km, 50)';
  v_new text := 'coalesce(candidate_privacy.profile_visibility_radius_km, 50)';
begin
  v_definition := pg_get_functiondef(v_signature);
  if position(v_old in v_definition) = 0 then
    raise exception
      'Unexpected definition for %; refusing to correct online-presence visibility radius.',
      v_signature;
  end if;
  if position('coalesce(viewer_privacy.discovery_radius_km, 50)' in v_definition) = 0 then
    raise exception
      'Viewer discovery radius is missing from %; refusing the correction.',
      v_signature;
  end if;

  v_updated := replace(v_definition, v_old, v_new);
  if position(v_old in v_updated) > 0
    or position(v_new in v_updated) = 0
  then
    raise exception
      'Failed to correct online-presence visibility radius in %.',
      v_signature;
  end if;

  execute v_updated;
  revoke all on function public.can_view_online_presence(uuid)
    from public, anon;
  grant execute on function public.can_view_online_presence(uuid)
    to authenticated;
end;
$migration$;
