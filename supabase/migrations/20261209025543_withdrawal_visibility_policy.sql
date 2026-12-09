begin;

alter table private.account_withdrawals
  add column apply_visibility_rules boolean not null default false,
  add constraint account_withdrawals_policy_choice_check
    check (not apply_visibility_rules or not delete_posts);

create or replace function private.current_terms_version()
returns text language sql immutable set search_path = ''
as $$ select '2026-12-09'::text; $$;

create or replace function private.account_access_state()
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
    ),
    'withdrawalPolicy', (
      select case when apply_visibility_rules then 'visibility' else 'legacy' end
      from private.account_withdrawals where user_id = auth.uid()
    )
  );
end;
$$;

-- 新しい処理からも、開始のロックと最後の管理者の保護を既存関数経由で適用する。
alter function private.begin_account_withdrawal(boolean) rename to register_account_withdrawal;
revoke all on function private.register_account_withdrawal(boolean) from public, anon, authenticated, service_role;

create function private.begin_account_withdrawal(terms_version text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  target_user uuid := auth.uid();
begin
  if not private.has_live_session() or exists (
    select 1 from public.user_creation_restrictions where user_id = target_user
  ) then
    raise exception 'sign_in_required' using errcode = '42501';
  end if;
  if exists (select 1 from private.account_withdrawals where user_id = target_user) then
    return;
  end if;
  if terms_version is distinct from private.current_terms_version() then
    raise exception 'withdrawal_terms_changed' using errcode = '22023';
  end if;

  perform private.register_account_withdrawal(false);
  update private.account_withdrawals set apply_visibility_rules = true where user_id = target_user;
end;
$$;

-- 旧画面からは、移行前に確定した内容で処理を再開できる。
create function private.begin_account_withdrawal(remove_posts boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not private.has_live_session() or exists (
    select 1 from public.user_creation_restrictions where user_id = auth.uid()
  ) then
    raise exception 'sign_in_required' using errcode = '42501';
  end if;
  if not exists (
    select 1 from private.account_withdrawals
    where user_id = auth.uid() and not apply_visibility_rules and delete_posts = remove_posts
  ) then
    raise exception 'withdrawal_terms_changed' using errcode = '22023';
  end if;
end;
$$;

create or replace function public.begin_account_withdrawal(remove_posts boolean)
returns void language sql security invoker set search_path = ''
as $$ select private.begin_account_withdrawal(remove_posts); $$;

create function public.begin_account_withdrawal(terms_version text)
returns void language sql security invoker set search_path = ''
as $$ select private.begin_account_withdrawal(terms_version); $$;

revoke all on function private.begin_account_withdrawal(boolean), private.begin_account_withdrawal(text),
  public.begin_account_withdrawal(text) from public, anon, authenticated, service_role;
grant execute on function private.begin_account_withdrawal(boolean), private.begin_account_withdrawal(text),
  public.begin_account_withdrawal(text) to authenticated;

create or replace function private.account_withdrawal_image_copies(target_user uuid)
returns table (source text, destination text, copied boolean)
language sql stable security definer set search_path = ''
as $$
  select original.name, 'account-withdrawal/' || original.id::text, exists (
    select 1 from storage.objects as retained
    where retained.bucket_id = original.bucket_id
      and retained.name = 'account-withdrawal/' || original.id::text and retained.owner_id is null
  )
  from storage.objects as original
  join private.account_withdrawals as withdrawal on withdrawal.user_id = target_user
  where original.bucket_id = 'map-images' and original.owner_id = target_user::text
    and exists (
      select 1 from public.maps as map
      where public.map_image_object_name(map.image_url) = original.name
        and (not withdrawal.apply_visibility_rules
          or map.user_id is distinct from target_user
          or map.visibility = 'public')
    );
$$;

-- 画像の付け替えと残るデータの紐づけ解除、旧ポリシーの退会処理は既存関数に委ねる。
alter function private.prepare_account_withdrawal(uuid) rename to cleanup_account_withdrawal;
revoke all on function private.cleanup_account_withdrawal(uuid) from public, anon, authenticated, service_role;

create function private.prepare_account_withdrawal(target_user uuid)
returns text[] language plpgsql security definer set search_path = ''
as $$
declare
  apply_policy boolean;
begin
  select apply_visibility_rules and cleanup_files is null into apply_policy
  from private.account_withdrawals where user_id = target_user for update;

  if apply_policy then
    -- マップに付くすべてのピンとコメントは外部キーにより一緒に削除される。
    delete from public.maps where user_id = target_user and visibility in ('private', 'unlisted');
    delete from public.pin_comments where user_id = target_user;
  end if;

  return private.cleanup_account_withdrawal(target_user);
end;
$$;

create or replace function public.prepare_account_withdrawal(target_user uuid)
returns text[] language sql security invoker set search_path = ''
as $$ select private.prepare_account_withdrawal(target_user); $$;

revoke all on function private.prepare_account_withdrawal(uuid) from public, anon, authenticated, service_role;
grant execute on function private.prepare_account_withdrawal(uuid) to service_role;

notify pgrst, 'reload schema';
commit;
