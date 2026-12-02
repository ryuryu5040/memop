begin;

-- 既存の報告には投稿者が保存されていないため、そのまま未記録とする。
alter table public.feedback_reports add column user_id uuid references auth.users(id) on delete set null;
alter table public.feedback_reports alter column user_id set default auth.uid();
alter policy feedback_reports_submit on public.feedback_reports
  with check (user_id = (select auth.uid()));

create function private.admin_content_creator_emails(target_user_ids uuid[])
returns table(user_id uuid, email text)
language plpgsql stable security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or public.is_map_admin() is distinct from true then
    raise exception 'map_admin_required' using errcode = '42501';
  end if;
  if cardinality(target_user_ids) > 100 then
    raise exception 'too_many_creator_ids' using errcode = '22023';
  end if;
  return query
    select u.id, u.email::text from auth.users as u where u.id = any(target_user_ids);
end;
$function$;

create function public.admin_content_creator_emails(target_user_ids uuid[])
returns table(user_id uuid, email text)
language sql stable security invoker
set search_path = ''
as $function$
  select * from private.admin_content_creator_emails(target_user_ids);
$function$;

revoke all on function private.admin_content_creator_emails(uuid[]) from public, anon, authenticated, service_role;
revoke all on function public.admin_content_creator_emails(uuid[]) from public, anon, authenticated, service_role;
grant execute on function private.admin_content_creator_emails(uuid[]) to authenticated;
grant execute on function public.admin_content_creator_emails(uuid[]) to authenticated;

notify pgrst, 'reload schema';
commit;
