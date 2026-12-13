begin;

create table private.user_terms_acceptances (
  user_id uuid primary key references auth.users(id) on delete cascade,
  version text not null,
  accepted_at timestamptz not null default now()
);

create table private.account_withdrawals (
  user_id uuid primary key references auth.users(id) on delete cascade,
  delete_posts boolean not null,
  cleanup_files text[]
);

alter table private.user_terms_acceptances enable row level security;
alter table private.account_withdrawals enable row level security;
revoke all on private.user_terms_acceptances, private.account_withdrawals from public, anon, authenticated, service_role;

create function private.current_terms_version()
returns text language sql immutable set search_path = ''
as $$ select '2026-12-06'::text; $$;

create function private.has_live_session()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from auth.sessions as session
    where session.user_id = (select auth.uid())
      and session.id = (select nullif(auth.jwt() ->> 'session_id', '')::uuid)
      and (session.not_after is null or session.not_after > now())
  );
$$;
revoke all on function private.current_terms_version(), private.has_live_session() from public, anon, authenticated, service_role;

create function private.account_access_state()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.has_live_session() then
    raise exception 'sign_in_required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'accepted', exists (
      select 1 from private.user_terms_acceptances
      where user_id = auth.uid() and version = private.current_terms_version()
    ),
    'deletePosts', (
      select delete_posts from private.account_withdrawals where user_id = auth.uid()
    )
  );
end;
$$;

create function private.accept_terms(terms_version text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not private.has_live_session() or exists (
    select 1 from private.account_withdrawals where user_id = auth.uid()
  ) then
    raise exception 'sign_in_required' using errcode = '42501';
  end if;
  if terms_version is distinct from private.current_terms_version() then
    raise exception 'terms_version_changed' using errcode = '22023';
  end if;
  insert into private.user_terms_acceptances (user_id, version)
  values (auth.uid(), terms_version)
  on conflict (user_id) do update set version = excluded.version, accepted_at = now()
  where private.user_terms_acceptances.version is distinct from excluded.version;
end;
$$;

-- 既存のアクセス制限を通る操作では、退会処理中や削除済みのセッションも拒否する。
create or replace function private.is_current_account_suspended()
returns boolean language sql stable security definer set search_path = ''
as $$
  select (select auth.uid()) is not null and (
    not (select private.has_live_session())
    or exists (select 1 from public.user_creation_restrictions where user_id = (select auth.uid()))
    or exists (select 1 from private.account_withdrawals where user_id = (select auth.uid()))
    or not exists (
      select 1 from private.user_terms_acceptances
      where user_id = (select auth.uid()) and version = private.current_terms_version()
    )
  );
$$;

create or replace function public.is_map_admin()
returns boolean language sql stable security definer set search_path = ''
as $$
  select not (select private.is_current_account_suspended()) and exists (
    select 1 from public.map_administrators where user_id = (select auth.uid())
  );
$$;

create or replace function private.check_content_creation_restriction()
returns trigger language plpgsql volatile set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
begin
  if actor_id is not null then
    perform pg_advisory_xact_lock(hashtextextended(actor_id::text, 58121));
    if private.is_current_account_suspended() then
      raise exception 'content_creation_restricted' using errcode = '42501';
    end if;
  end if;
  return null;
end;
$$;

alter table public.maps alter column user_id drop not null;
alter table public.pins alter column user_id drop not null;
alter table public.pin_comments alter column user_id drop not null;
alter table public.folders alter column user_id drop not null;
alter table public.folders add column owner_withdrawn boolean not null default false;
alter table public.feedback_reports add column author_withdrawn boolean not null default false;

-- RLS を迂回して既存コンテンツを更新する RPC にも、同じアクセス条件を適用する。
alter function public.delete_folder(uuid, uuid) set schema private;
alter function public.rename_folder(uuid, text, text) set schema private;
alter function public.edit_pin_comment(text, text, text) set schema private;
revoke execute on function private.delete_folder(uuid, uuid), private.rename_folder(uuid, text, text),
  private.edit_pin_comment(text, text, text) from public, anon, service_role;

create function public.delete_folder(target_folder_id uuid, expected_parent_folder_id uuid)
returns boolean language plpgsql security invoker set search_path = ''
as $$
begin
  if private.is_current_account_suspended() then
    return false;
  end if;
  -- 退会処理と競合しても、管理者だけが引き継いだフォルダを削除できる。
  lock table public.folders, public.maps in share row exclusive mode;
  if not public.is_map_admin() and exists (
    select 1 from public.folders where id = target_folder_id and owner_withdrawn
  ) then
    return false;
  end if;
  return private.delete_folder(target_folder_id, expected_parent_folder_id);
end;
$$;

create function public.rename_folder(target_folder_id uuid, expected_name text, new_name text)
returns jsonb language sql security invoker set search_path = ''
as $$
  select case when not private.is_current_account_suspended()
    then private.rename_folder(target_folder_id, expected_name, new_name) end;
$$;

create function public.edit_pin_comment(target_comment_id text, expected_content text, new_content text)
returns text language sql security invoker set search_path = ''
as $$
  select case when not private.is_current_account_suspended()
    then private.edit_pin_comment(target_comment_id, expected_content, new_content) end;
$$;

drop function public.admin_list_folders(integer, integer);
create function public.admin_list_folders(page_offset integer, page_limit integer)
returns table (id uuid, name text, user_id uuid, parent_folder_id uuid, parent_name text, owner_withdrawn boolean)
language plpgsql stable security invoker set search_path = ''
as $$
begin
  if auth.uid() is null or public.is_map_admin() is distinct from true then
    raise exception 'map_admin_required' using errcode = '42501';
  end if;
  if page_offset is null or page_offset < 0 or page_limit is null or page_limit not between 1 and 51 then
    raise exception 'invalid_folder_page' using errcode = '22023';
  end if;
  return query
    select folder.id, folder.name::text, folder.user_id, folder.parent_folder_id, parent.name::text, folder.owner_withdrawn
    from public.folders as folder
    left join public.folders as parent on parent.id = folder.parent_folder_id
    order by folder.created_at desc nulls last, folder.id
    limit page_limit offset page_offset;
end;
$$;
revoke all on function public.admin_list_folders(integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.admin_list_folders(integer, integer) to authenticated;

create or replace function public.reject_content_author_change()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.user_id is null and old.user_id::text = current_setting('memop.withdrawing_user', true) then
    return new;
  end if;
  raise exception 'Content author cannot be changed' using errcode = '23514';
end;
$$;

create or replace function public.check_map_image_owner()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  image_object text := public.map_image_object_name(new.image_url);
begin
  if tg_op = 'UPDATE' and new.image_url is not distinct from old.image_url then
    return new;
  end if;
  if tg_op = 'UPDATE' and exists (
    select 1
    from storage.objects as original
    join storage.objects as retained
      on retained.bucket_id = 'map-images' and retained.name = 'account-withdrawal/' || original.id::text
    where original.bucket_id = 'map-images'
      and original.name = public.map_image_object_name(old.image_url)
      and original.owner_id = current_setting('memop.withdrawing_user', true)
      and retained.name = image_object
      and retained.owner_id is null
  ) then
    return new;
  end if;
  if image_object is not null and not exists (
    select 1 from storage.objects
    where bucket_id = 'map-images' and name = image_object and owner_id = new.user_id::text
  ) then
    raise exception 'The map image must belong to the map author' using errcode = '42501';
  end if;
  return new;
end;
$$;

create policy reserved_withdrawal_image_paths on storage.objects as restrictive for insert to authenticated
  with check (bucket_id <> 'map-images' or name not like 'account-withdrawal/%');

create policy protected_withdrawn_folder_flag_insert on public.folders as restrictive for insert to authenticated
  with check (not owner_withdrawn);
create policy protected_withdrawn_folder_flag_update on public.folders as restrictive for update to authenticated
  using (not owner_withdrawn) with check (not owner_withdrawn);

create function private.begin_account_withdrawal(remove_posts boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  target_user uuid := auth.uid();
begin
  if remove_posts is null or not private.has_live_session() or exists (
    select 1 from public.user_creation_restrictions where user_id = target_user
  ) then
    raise exception 'sign_in_required' using errcode = '42501';
  end if;

  lock table public.map_administrators in share row exclusive mode;
  perform pg_advisory_xact_lock(hashtextextended(target_user::text, 58121));
  if not private.has_live_session() then
    raise exception 'sign_in_required' using errcode = '42501';
  end if;

  if exists (select 1 from public.map_administrators where user_id = target_user)
    and not exists (
      select 1 from public.map_administrators as admin
      where admin.user_id <> target_user and not exists (
        select 1 from private.account_withdrawals where user_id = admin.user_id
      )
    )
  then
    raise exception 'last_map_admin' using errcode = '23514';
  end if;

  insert into private.account_withdrawals (user_id, delete_posts) values (target_user, remove_posts)
  on conflict (user_id) do nothing;
  if not exists (
    select 1 from private.account_withdrawals where user_id = target_user and delete_posts = remove_posts
  ) then
    raise exception 'withdrawal_choice_already_saved' using errcode = '23514';
  end if;
  delete from public.map_administrators where user_id = target_user;
end;
$$;

create or replace function private.check_admin_creation_restriction()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.user_creation_restrictions where user_id = new.user_id)
    or exists (select 1 from private.account_withdrawals where user_id = new.user_id) then
    raise exception 'cannot_promote_creation_restricted_user' using errcode = '23514';
  end if;
  return new;
end;
$$;

create function private.account_withdrawal_image_copies(target_user uuid)
returns table (source text, destination text, copied boolean)
language sql stable security definer set search_path = ''
as $$
  select original.name, 'account-withdrawal/' || original.id::text, exists (
    select 1 from storage.objects as retained
    where retained.bucket_id = original.bucket_id
      and retained.name = 'account-withdrawal/' || original.id::text and retained.owner_id is null
  )
  from storage.objects as original
  where original.bucket_id = 'map-images' and original.owner_id = target_user::text
    and exists (
      select 1 from private.account_withdrawals where user_id = target_user
    )
    and exists (
      select 1 from public.maps where public.map_image_object_name(image_url) = original.name
    );
$$;

create function private.prepare_account_withdrawal(target_user uuid)
returns text[] language plpgsql security definer set search_path = ''
as $$
declare
  withdrawal private.account_withdrawals%rowtype;
  cleanup text[];
begin
  select * into withdrawal from private.account_withdrawals where user_id = target_user for update;
  if not found then
    if not exists (select 1 from auth.users where id = target_user) then
      return array[]::text[];
    end if;
    raise exception 'withdrawal_not_started' using errcode = '42501';
  end if;

  if exists (
    select 1 from storage.objects where owner_id = target_user::text and bucket_id <> 'map-images'
  ) then
    raise exception 'unexpected_account_storage' using errcode = '23514';
  end if;
  if exists (select 1 from private.account_withdrawal_image_copies(target_user) where not copied) then
    raise exception 'withdrawal_images_not_copied' using errcode = '40001';
  end if;

  if withdrawal.delete_posts and withdrawal.cleanup_files is null then
    -- FK の挿入ロックと競合させ、処理中に追加された他の利用者の投稿を消さない。
    lock table public.folders in share row exclusive mode;
    perform 1 from public.maps where user_id = target_user order by id for update;
    perform 1 from public.pins
      where user_id = target_user or map_id in (select id from public.maps where user_id = target_user)
      order by id for update;

    delete from public.maps as map
    where map.user_id = target_user
      and not exists (
        select 1 from public.pins where map_id = map.id and user_id is distinct from target_user
      )
      and not exists (
        select 1 from public.pin_comments as comment join public.pins as pin on pin.id = comment.pin_id
        where pin.map_id = map.id and comment.user_id is distinct from target_user
      );

    delete from public.pins as pin
    where pin.user_id = target_user and not exists (
      select 1 from public.pin_comments where pin_id = pin.id and user_id is distinct from target_user
    );

    -- 残る内容は外部キーの ON DELETE SET NULL によりホームへ移る。
    delete from public.folders where user_id = target_user;
  end if;

  perform set_config('memop.withdrawing_user', target_user::text, true);
  update public.maps as map
  set image_url = regexp_replace(map.image_url, '/map-images/[^?#]+', '/map-images/account-withdrawal/' || original.id::text)
  from storage.objects as original
  where original.bucket_id = 'map-images' and original.owner_id = target_user::text
    and public.map_image_object_name(map.image_url) = original.name;

  if withdrawal.cleanup_files is null then
    update public.maps set user_id = null where user_id = target_user;
    update public.pins set user_id = null, creator_username = null where user_id = target_user;
    update public.pin_comments set user_id = null, creator_username = null where user_id = target_user;
    update public.folders set user_id = null, owner_withdrawn = true where user_id = target_user;
    update public.feedback_reports set user_id = null, author_withdrawn = true where user_id = target_user;
  end if;

  select coalesce(array_agg(file.name order by file.name), array[]::text[]) into cleanup
  from (
    select original.name from storage.objects as original
    where original.bucket_id = 'map-images' and original.owner_id = target_user::text
    union
    select retained.name
    from storage.objects as original
    join storage.objects as retained
      on retained.bucket_id = 'map-images' and retained.name = 'account-withdrawal/' || original.id::text
    where original.bucket_id = 'map-images' and original.owner_id = target_user::text
      and retained.owner_id is null and not exists (
        select 1 from public.maps where public.map_image_object_name(image_url) = retained.name
      )
    union
    select existing.name from storage.objects as existing
    where existing.bucket_id = 'map-images' and existing.name = any(withdrawal.cleanup_files)
  ) as file;

  update private.account_withdrawals set cleanup_files = cleanup where user_id = target_user;
  return cleanup;
end;
$$;

create function private.finish_account_withdrawal(target_user uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  cleanup text[];
begin
  select cleanup_files into cleanup from private.account_withdrawals where user_id = target_user for update;
  if not found and not exists (select 1 from auth.users where id = target_user) then
    return;
  end if;
  if cleanup is null or exists (
    select 1 from storage.objects
    where owner_id = target_user::text or (bucket_id = 'map-images' and name = any(cleanup))
  ) then
    raise exception 'withdrawal_storage_cleanup_pending' using errcode = '40001';
  end if;
  delete from auth.users where id = target_user;
end;
$$;

create function public.account_access_state()
returns jsonb language sql security invoker set search_path = ''
as $$ select private.account_access_state(); $$;

create function public.accept_terms(terms_version text)
returns void language sql security invoker set search_path = ''
as $$ select private.accept_terms(terms_version); $$;

create function public.begin_account_withdrawal(remove_posts boolean)
returns void language sql security invoker set search_path = ''
as $$ select private.begin_account_withdrawal(remove_posts); $$;

create function public.account_withdrawal_image_copies(target_user uuid)
returns table (source text, destination text, copied boolean)
language sql security invoker set search_path = ''
as $$ select * from private.account_withdrawal_image_copies(target_user); $$;

create function public.prepare_account_withdrawal(target_user uuid)
returns text[] language sql security invoker set search_path = ''
as $$ select private.prepare_account_withdrawal(target_user); $$;

create function public.finish_account_withdrawal(target_user uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.finish_account_withdrawal(target_user); $$;

revoke all on function public.account_access_state(), public.accept_terms(text), public.begin_account_withdrawal(boolean),
  private.account_access_state(), private.accept_terms(text), private.begin_account_withdrawal(boolean),
  public.edit_pin_comment(text, text, text), public.rename_folder(uuid, text, text), public.delete_folder(uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.account_access_state(), public.accept_terms(text), public.begin_account_withdrawal(boolean),
  private.account_access_state(), private.accept_terms(text), private.begin_account_withdrawal(boolean),
  public.edit_pin_comment(text, text, text), public.rename_folder(uuid, text, text), public.delete_folder(uuid, uuid)
  to authenticated;

revoke all on function public.account_withdrawal_image_copies(uuid), public.prepare_account_withdrawal(uuid), public.finish_account_withdrawal(uuid),
  private.account_withdrawal_image_copies(uuid), private.prepare_account_withdrawal(uuid), private.finish_account_withdrawal(uuid)
  from public, anon, authenticated, service_role;
grant usage on schema private to service_role;
grant execute on function public.account_withdrawal_image_copies(uuid), public.prepare_account_withdrawal(uuid), public.finish_account_withdrawal(uuid),
  private.account_withdrawal_image_copies(uuid), private.prepare_account_withdrawal(uuid), private.finish_account_withdrawal(uuid)
  to service_role;

notify pgrst, 'reload schema';
commit;
