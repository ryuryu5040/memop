begin;

-- 既存の共有URLを維持する。新規作成は非公開から始める。
alter table public.folders
  add column visibility text not null default 'unlisted'
    check (visibility in ('public', 'unlisted', 'private')),
  add column shared_role text not null default 'viewer'
    check (shared_role in ('viewer', 'editor')),
  add constraint private_folder_viewer_scope check (visibility <> 'private' or shared_role = 'viewer');
alter table public.folders alter column visibility set default 'private';
create index folders_public_listing_idx on public.folders (name, id) where visibility = 'public';

create table private.folder_share_tokens (
  folder_id uuid primary key references public.folders(id) on delete cascade,
  token uuid not null default gen_random_uuid(),
  generation bigint not null default 0
);
alter table private.folder_share_tokens enable row level security;
revoke all on private.folder_share_tokens from public, anon, authenticated;
insert into private.folder_share_tokens (folder_id, token) select id, id from public.folders;
alter table public.saved_folders add column share_generation bigint not null default 0;

create function private.set_saved_folder_share_generation()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  new.share_generation := coalesce((
    select generation from private.folder_share_tokens where folder_id = new.folder_id
  ), 0);
  return new;
end;
$$;

create trigger set_saved_folder_share_generation before insert on public.saved_folders
for each row execute function private.set_saved_folder_share_generation();

create function private.has_folder_share(target_folder_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  with request as (select coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb as headers)
  select exists (
    select 1 from private.folder_share_tokens as share cross join request
    where share.folder_id = target_folder_id and (
      (request.headers ->> 'x-folder-share-id' = share.folder_id::text
       and request.headers ->> 'x-folder-share-token' = share.token::text)
      or exists (
        select 1 from public.saved_folders as saved
        where saved.folder_id = share.folder_id and saved.user_id = (select auth.uid())
          and saved.share_generation = share.generation
      )
    )
  );
$$;

-- 新しい共有URLを開き直した本人だけ、以前の保存からまた開けるようにする。
create function private.refresh_saved_folder_share(target_folder_id uuid, supplied_token uuid)
returns void language sql security definer set search_path = ''
as $$
  update public.saved_folders as saved set share_generation = share.generation
  from private.folder_share_tokens as share
  join public.folders as folder on folder.id = share.folder_id
  where folder.id = target_folder_id and folder.visibility = 'unlisted' and share.token = supplied_token
    and saved.folder_id = share.folder_id and saved.user_id = (select auth.uid())
    and not (select private.is_current_account_suspended()) and saved.share_generation <> share.generation;
$$;

create function public.refresh_saved_folder_share(target_folder_id uuid, supplied_token uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.refresh_saved_folder_share(target_folder_id, supplied_token); $$;

create function private.can_edit_folder(target_folder_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select (select auth.uid()) is not null
    and not (select private.is_current_account_suspended())
    and exists (
      select 1 from public.folders as folder where folder.id = target_folder_id and (
        folder.user_id = (select auth.uid()) or (select private.map_share_is_admin())
        or (folder.shared_role = 'editor' and (
          folder.visibility = 'public'
          or (folder.visibility = 'unlisted' and private.has_folder_share(folder.id))
        ))
      )
    );
$$;

create function private.sync_folder_sharing()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into private.folder_share_tokens (folder_id) values (new.id);
  elsif old.visibility <> new.visibility and 'unlisted' in (old.visibility, new.visibility) then
    update private.folder_share_tokens set token = gen_random_uuid(), generation = generation + 1
    where folder_id = new.id;
  end if;
  return new;
end;
$$;

create trigger sync_folder_sharing after insert or update of visibility on public.folders
for each row execute function private.sync_folder_sharing();

alter policy folders_read on public.folders using (
  visibility = 'public' or user_id = (select auth.uid()) or (select private.map_share_is_admin())
  or (visibility = 'unlisted' and private.has_folder_share(id))
);
alter policy folders_insert on public.folders with check (
  user_id = (select auth.uid()) and (parent_folder_id is null or private.can_edit_folder(parent_folder_id))
);
alter policy folders_update on public.folders
  using (user_id = (select auth.uid()) or (select private.map_share_is_admin()))
  with check (user_id = (select auth.uid()) or (select private.map_share_is_admin()));
alter policy protected_withdrawn_folder_flag_update on public.folders
  using (not owner_withdrawn or (select private.map_share_is_admin()))
  with check (not owner_withdrawn or (select private.map_share_is_admin()));
revoke update, delete on public.folders from authenticated;
grant update (name, visibility, shared_role) on public.folders to authenticated;
drop policy folders_delete on public.folders;
-- 保存した共有リンクの版はDBで記録する。
revoke insert on public.saved_folders from authenticated;
grant insert (user_id, folder_id) on public.saved_folders to authenticated;

-- マップの権限は従来どおり。追加・移動時にフォルダ側の編集権限も確認する。
create function private.check_map_folder_destination()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if current_user = 'authenticated' and new.folder_id is not null
    and (tg_op = 'INSERT' or new.folder_id is distinct from old.folder_id)
    and not private.can_edit_folder(new.folder_id) then
    raise exception 'folder_edit_required' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger check_map_folder_destination before insert or update of folder_id on public.maps
for each row execute function private.check_map_folder_destination();

create or replace function private.rename_folder(target_folder_id uuid, expected_name text, new_name text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  trimmed_name text := regexp_replace(new_name, '^[[:space:]　]+|[[:space:]　]+$', '', 'g');
  updated_folder public.folders%rowtype;
begin
  if trimmed_name is null or trimmed_name = '' or char_length(trimmed_name) > 100 then
    raise exception 'invalid_folder_name' using errcode = '22023';
  end if;
  update public.folders as folder set name = trimmed_name
  where folder.id = target_folder_id and folder.name is not distinct from expected_name
    and private.can_edit_folder(folder.id)
  returning folder.* into updated_folder;
  if not found then return null; end if;
  return to_jsonb(updated_folder);
end;
$$;

-- 中身を親へ移す既存の削除処理を引き継ぐ。
alter function private.delete_folder(uuid, uuid) rename to delete_folder_contents;
revoke all on function private.delete_folder_contents(uuid, uuid) from public, anon, authenticated, service_role;

create function private.delete_folder(target_folder_id uuid, expected_parent_folder_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or private.is_current_account_suspended() then return false; end if;
  lock table public.folders, public.maps in share row exclusive mode;
  if not exists (
    select 1 from public.folders as folder where folder.id = target_folder_id
      and (folder.user_id = (select auth.uid()) or (select private.map_share_is_admin()))
  ) then return false; end if;
  return private.delete_folder_contents(target_folder_id, expected_parent_folder_id);
end;
$$;

create or replace function public.delete_folder(target_folder_id uuid, expected_parent_folder_id uuid)
returns boolean language sql security invoker set search_path = ''
as $$ select private.delete_folder(target_folder_id, expected_parent_folder_id); $$;

create function private.get_folder_share_token(target_folder_id uuid)
returns uuid language sql stable security definer set search_path = ''
as $$
  select share.token from private.folder_share_tokens as share
  join public.folders as folder on folder.id = share.folder_id
  where folder.id = target_folder_id and folder.visibility = 'unlisted'
    and not (select private.is_current_account_suspended())
    and (folder.user_id = (select auth.uid()) or (select private.map_share_is_admin())
      or private.has_folder_share(folder.id));
$$;

create function public.get_folder_share_token(target_folder_id uuid)
returns uuid language sql stable security invoker set search_path = ''
as $$ select private.get_folder_share_token(target_folder_id); $$;

create function public.can_edit_folder(target_folder_id uuid)
returns boolean language sql stable security invoker set search_path = ''
as $$ select private.can_edit_folder(target_folder_id); $$;

revoke all on function private.can_edit_folder(uuid), private.has_folder_share(uuid),
  private.set_saved_folder_share_generation(),
  private.refresh_saved_folder_share(uuid, uuid), public.refresh_saved_folder_share(uuid, uuid),
  private.sync_folder_sharing(), private.check_map_folder_destination(), private.delete_folder(uuid, uuid),
  public.delete_folder(uuid, uuid), private.rename_folder(uuid, text, text),
  private.get_folder_share_token(uuid), public.get_folder_share_token(uuid), public.can_edit_folder(uuid)
  from public, anon, authenticated, service_role;
grant execute on function private.has_folder_share(uuid),
  private.get_folder_share_token(uuid), public.get_folder_share_token(uuid) to anon, authenticated;
grant execute on function private.can_edit_folder(uuid), private.delete_folder(uuid, uuid),
  private.refresh_saved_folder_share(uuid, uuid), public.refresh_saved_folder_share(uuid, uuid),
  public.delete_folder(uuid, uuid), private.rename_folder(uuid, text, text), public.can_edit_folder(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
