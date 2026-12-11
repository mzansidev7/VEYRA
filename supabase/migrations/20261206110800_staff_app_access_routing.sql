create or replace function public.get_my_app_route()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when (select auth.uid()) is null then 'restricted'
    when exists (
      select 1
      from public.staff_members as member
      where member.user_id = (select auth.uid())
    ) then case
      when exists (
        select 1
        from public.staff_members as member
        where member.user_id = (select auth.uid())
          and member.status = 'active'
          and public.staff_has_permission('dashboard.view')
      ) then 'staff'
      else 'restricted'
    end
    else 'member'
  end;
$$;

revoke all on function public.get_my_app_route() from public, anon, authenticated;
grant execute on function public.get_my_app_route() to authenticated;
