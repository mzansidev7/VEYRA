do $migration$
declare
  v_signature regprocedure :=
    'public.get_explore_feed_with_fallback(uuid,text,integer,text)'::regprocedure;
  v_definition text;
  v_updated text;
begin
  v_definition := pg_get_functiondef(v_signature);
  v_updated := regexp_replace(
    v_definition,
    $pattern$'out_of_radius'[[:space:]]*,[[:space:]]*feed_mode\.empty_reason[[:space:]]*=[[:space:]]*'outside_radius'$pattern$,
    $replacement$'out_of_radius', coalesce(feed_mode.empty_reason = 'outside_radius', false)$replacement$,
    'gi'
  );

  if v_updated = v_definition
    and position('coalesce(feed_mode.empty_reason' in lower(v_definition)) = 0
  then
    raise exception 'Could not make out_of_radius non-null in %', v_signature;
  end if;

  if v_updated <> v_definition then
    execute v_updated;
  end if;
end;
$migration$;
