do $migration$
declare
  v_signature regprocedure :=
    'public.get_explore_feed_with_fallback(uuid,text,integer,text)'::regprocedure;
  v_definition text;
  v_updated text;
  v_filter_start integer;
  v_next_filter_start integer;
begin
  v_definition := pg_get_functiondef(v_signature);
  v_filter_start := strpos(
    v_definition,
    'and jsonb_typeof(candidate.profile->''profile''->''photos'') = ''array'''
  );
  if v_filter_start = 0 then
    raise exception 'Could not find the Explore photo filter in %', v_signature;
  end if;

  v_next_filter_start := strpos(
    substr(v_definition, v_filter_start),
    'and not exists ('
  );
  if v_next_filter_start = 0 then
    raise exception 'Could not find the next Explore eligibility predicate in %',
      v_signature;
  end if;
  v_next_filter_start := v_filter_start + v_next_filter_start - 1;

  v_updated :=
    substr(v_definition, 1, v_filter_start - 1)
    || substr(v_definition, v_next_filter_start);

  if position('photo.path like candidate.user_id::text' in lower(v_updated)) > 0 then
    raise exception 'The Explore photo filter remains in %', v_signature;
  end if;

  execute v_updated;
end;
$migration$;
