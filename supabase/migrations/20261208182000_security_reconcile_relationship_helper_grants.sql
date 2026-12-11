do $migration$
declare
  v_hidden_signature regprocedure :=
    'public.hidden_profile_exists(text,text)'::regprocedure;
  v_block_signature regprocedure :=
    'public.block_relationship_exists(text,text)'::regprocedure;
begin
  revoke all on function public.hidden_profile_exists(text, text)
    from public, anon, authenticated, service_role;
  revoke all on function public.block_relationship_exists(text, text)
    from public, anon, authenticated, service_role;

  if has_function_privilege('anon', v_hidden_signature, 'EXECUTE')
    or has_function_privilege('authenticated', v_hidden_signature, 'EXECUTE')
    or has_function_privilege('service_role', v_hidden_signature, 'EXECUTE')
    or has_function_privilege('public', v_hidden_signature, 'EXECUTE')
    or has_function_privilege('anon', v_block_signature, 'EXECUTE')
    or has_function_privilege('authenticated', v_block_signature, 'EXECUTE')
    or has_function_privilege('service_role', v_block_signature, 'EXECUTE')
    or has_function_privilege('public', v_block_signature, 'EXECUTE')
  then
    raise exception
      'Relationship helper EXECUTE privileges could not be removed.';
  end if;
end;
$migration$;
