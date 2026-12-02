-- 既存の作成制限を、管理者が解除できるアカウント停止に拡張する。
begin;

alter table public.user_creation_restrictions
  add column previous_auth_ban_until timestamptz,
  add column app_auth_ban_until timestamptz;

revoke select on public.user_creation_restrictions from authenticated;
grant select (user_id, restricted_at) on public.user_creation_restrictions to authenticated;

-- Authentication 側で既に設定された期限を保存し、停止解除時に復元する。
create function private.sync_account_suspension()
returns trigger
language plpgsql security definer
set search_path = ''
as $function$
begin
  if tg_op = 'DELETE' then
    update auth.users set banned_until = old.previous_auth_ban_until
    where id = old.user_id and banned_until = old.app_auth_ban_until;
    return old;
  end if;

  update auth.users
    set banned_until = greatest(banned_until, new.app_auth_ban_until)
    where id = new.user_id;
  delete from auth.sessions where user_id = new.user_id;
  return new;
end;
$function$;
revoke all on function private.sync_account_suspension() from public, anon, authenticated, service_role;

-- すでに作成制限中の利用者にも、新しい停止を適用する。
update public.user_creation_restrictions as r
set previous_auth_ban_until = u.banned_until,
    app_auth_ban_until = now() + interval '100 years'
from auth.users as u where u.id = r.user_id;

update auth.users as u
set banned_until = greatest(u.banned_until, r.app_auth_ban_until)
from public.user_creation_restrictions as r where u.id = r.user_id;

delete from auth.sessions as s
using public.user_creation_restrictions as r where s.user_id = r.user_id;

create trigger sync_account_suspension
  after insert or delete on public.user_creation_restrictions
  for each row execute function private.sync_account_suspension();

create or replace function public.admin_set_creation_restriction(target_user_id uuid, restrict_creation boolean)
returns void
language plpgsql security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or public.is_map_admin() is distinct from true then
    raise exception 'map_admin_required' using errcode = '42501';
  end if;
  if target_user_id is null or restrict_creation is null then
    raise exception 'invalid_creation_restriction_change' using errcode = '22023';
  end if;

  -- 管理者の付与・解除と同じロックで、対象や実行者の権限変更を直列化する。
  lock table public.map_administrators in share row exclusive mode;
  if public.is_map_admin() is distinct from true then
    raise exception 'map_admin_required' using errcode = '42501';
  end if;
  if exists (select 1 from public.map_administrators where user_id = target_user_id) then
    raise exception 'creation_restriction_target_is_admin' using errcode = '23514';
  end if;
  if not exists (select 1 from auth.users where id = target_user_id) then
    raise exception 'creation_restriction_target_not_found' using errcode = 'P0002';
  end if;

  -- 保存中に制限が切り替わる場合は、同じユーザーの作成処理と順番を付ける。
  perform pg_advisory_xact_lock(hashtextextended(target_user_id::text, 58121));
  perform 1 from auth.users where id = target_user_id for update;
  if restrict_creation then
    insert into public.user_creation_restrictions (user_id, previous_auth_ban_until, app_auth_ban_until)
    select id, banned_until, now() + interval '100 years'
    from auth.users where id = target_user_id
    on conflict (user_id) do nothing;
  else
    delete from public.user_creation_restrictions where user_id = target_user_id;
  end if;
end;
$function$;

-- 既に発行されたトークンからのアクセスも、停止の解除まで止める。
create function private.is_current_account_suspended()
returns boolean
language sql stable security definer
set search_path = ''
as $function$
  select exists (
    select 1 from public.user_creation_restrictions as r
    where r.user_id = (select auth.uid())
  );
$function$;
revoke all on function private.is_current_account_suspended() from public, anon, authenticated, service_role;
grant execute on function private.is_current_account_suspended() to authenticated;

do $policies$
declare
  app_table text;
begin
  foreach app_table in array array[
    'feedback_reports', 'folder_favorites', 'folders', 'map_administrators', 'map_favorites',
    'maps', 'pin_comments', 'pin_marks', 'pin_ratings', 'pins', 'saved_folders', 'saved_maps',
    'user_display_names'
  ] loop
    execute format(
      'create policy active_account on public.%I as restrictive for all to authenticated
        using (not (select private.is_current_account_suspended()))
        with check (not (select private.is_current_account_suspended()))',
      app_table
    );
  end loop;
end;
$policies$;

create policy active_account on storage.objects as restrictive for all to authenticated
  using (bucket_id <> 'map-images' or not (select private.is_current_account_suspended()))
  with check (bucket_id <> 'map-images' or not (select private.is_current_account_suspended()));

-- 共有リンクの受信記録は権限を昇格した RPC が書くため、テーブル側でも拒否する。
create trigger check_creation_restriction
  after insert or update on private.map_share_users
  for each row execute function private.check_content_creation_restriction();

create or replace function public.get_map_share_token(target_map_id uuid)
returns uuid language plpgsql stable security definer set search_path = ''
as $function$
begin
  if auth.uid() is null or private.is_current_account_suspended() or not exists (
    select 1 from public.maps as map where map.id = target_map_id and map.visibility = 'unlisted'
      and (map.user_id = auth.uid() or public.is_map_admin()
        or exists (
          select 1 from private.map_share_users recipient
          join private.map_share_tokens share on share.map_id = recipient.map_id and share.token = recipient.token
          where recipient.map_id = map.id and recipient.user_id = auth.uid()
        ))
  ) then
    raise exception 'map_share_required' using errcode = '42501';
  end if;
  return (select token from private.map_share_tokens where map_id = target_map_id);
end;
$function$;

notify pgrst, 'reload schema';
commit;
