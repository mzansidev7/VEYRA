do $migration$
declare
  v_signature regprocedure;
  v_definition text;
  v_updated text;
  v_signatures regprocedure[] := array[
    'public.get_explore_feed(uuid,text,integer,text)'::regprocedure,
    'public.record_explore_action(uuid,uuid,text,text,integer,text)'::regprocedure
  ];
begin
  v_signature :=
    'public.get_explore_feed_with_fallback(uuid,text,integer,text)'::regprocedure;
  v_definition := pg_get_functiondef(v_signature);
  v_updated := regexp_replace(
    v_definition,
    'where[[:space:]]+(([[:alnum:]_]+[.])?exact_distance_km)[[:space:]]*<=[[:space:]]*p_radius_km',
    'where (p_radius_km = 0 or \1 <= p_radius_km)',
    'gi'
  );
  v_updated := regexp_replace(
    v_updated,
    'where[[:space:]]+(([[:alnum:]_]+[.])?exact_distance_km)[[:space:]]*>[[:space:]]*p_radius_km',
    'where (p_radius_km <> 0 and \1 > p_radius_km)',
    'gi'
  );

  if position('p_radius_km = 0 or ' in lower(v_updated)) = 0
    or position('p_radius_km <> 0 and ' in lower(v_updated)) = 0
  then
    raise exception 'Could not remove the Explore radius cap from %', v_signature;
  end if;
  execute v_updated;

  foreach v_signature in array v_signatures loop
    v_definition := pg_get_functiondef(v_signature);
    v_updated := regexp_replace(
      v_definition,
      '(?s)and[[:space:]]+(6371.*?)[[:space:]]*<=[[:space:]]*p_radius_km',
      'and (p_radius_km = 0 or \1 <= p_radius_km)',
      'gi'
    );

    if v_updated = v_definition
      and position('p_radius_km = 0 or 6371' in lower(v_definition)) = 0
    then
      raise exception 'Could not remove the Explore radius cap from %', v_signature;
    end if;
    if v_updated <> v_definition then
      execute v_updated;
    end if;
  end loop;
end;
$migration$;
