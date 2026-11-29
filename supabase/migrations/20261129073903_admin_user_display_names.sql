-- ユーザー名のマイグレーションを適用したあとに実行する。
begin;

-- 戻り値に列を追加するため、呼び出し元から先に作り直す。
drop function if exists public.admin_list_users_at_user(uuid, integer);
drop function if exists public.admin_list_users(integer, integer);

create function public.admin_list_users(page_offset integer, page_limit integer)
returns table (
  user_id uuid,
  email text,
  is_admin boolean,
  github_username text,
  display_name text,
  google_display_name text
)
language plpgsql stable security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or public.is_map_admin() is distinct from true then
    raise exception 'map_admin_required' using errcode = '42501';
  end if;

  if page_offset is null or page_offset < 0
     or page_limit is null or page_limit not between 1 and 51 then
    raise exception 'invalid_user_list_page' using errcode = '22023';
  end if;

  return query
    select account.id,
           account.email::text,
           exists (
             select 1 from public.map_administrators as admin
             where admin.user_id = account.id
           ),
           (
             select coalesce(
               nullif(btrim(github.identity_data ->> 'preferred_username'), ''),
               nullif(btrim(github.identity_data ->> 'user_name'), '')
             )
             from auth.identities as github
             where github.user_id = account.id and github.provider = 'github'
             order by github.created_at desc nulls last, github.id
             limit 1
           ),
           profile.display_name,
           (
             select coalesce(
               nullif(btrim(google.identity_data ->> 'name'), ''),
               nullif(btrim(google.identity_data ->> 'full_name'), '')
             )
             from auth.identities as google
             where google.user_id = account.id and google.provider = 'google'
             order by google.created_at desc nulls last, google.id
             limit 1
           )
    from auth.users as account
    left join public.user_display_names as profile on profile.user_id = account.id
    order by account.created_at desc nulls last, account.id
    limit page_limit offset page_offset;
end;
$function$;

create function public.admin_list_users_at_user(target_user_id uuid, page_size integer)
returns table (
  page_number integer,
  user_id uuid,
  email text,
  is_admin boolean,
  github_username text,
  display_name text,
  google_display_name text
)
language plpgsql stable security definer
set search_path = ''
as $function$
declare
  target_page integer;
begin
  if auth.uid() is null or public.is_map_admin() is distinct from true then
    raise exception 'map_admin_required' using errcode = '42501';
  end if;

  if page_size is null or page_size not between 1 and 50 then
    raise exception 'invalid_user_list_page' using errcode = '22023';
  end if;

  select ((ordered_accounts.row_index - 1) / page_size)::integer
  into target_page
  from (
    select account.id,
           row_number() over (order by account.created_at desc nulls last, account.id) as row_index
    from auth.users as account
  ) as ordered_accounts
  where ordered_accounts.id = target_user_id;

  if target_page is null then
    return;
  end if;

  return query
    select target_page, users.*
    from public.admin_list_users(target_page * page_size, page_size + 1) as users;
end;
$function$;

revoke all on function public.admin_list_users(integer, integer) from public, anon, authenticated, service_role;
revoke all on function public.admin_list_users_at_user(uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.admin_list_users(integer, integer) to authenticated, service_role;
grant execute on function public.admin_list_users_at_user(uuid, integer) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
