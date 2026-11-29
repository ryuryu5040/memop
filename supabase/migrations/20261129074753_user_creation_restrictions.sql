-- 管理者が一般ユーザーの新規作成を制限する。
begin;

create table if not exists public.user_creation_restrictions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  restricted_at timestamptz not null default now()
);
alter table public.user_creation_restrictions enable row level security;

revoke all on table public.user_creation_restrictions from public, anon, authenticated;
grant select on table public.user_creation_restrictions to authenticated, service_role;

drop policy if exists user_creation_restrictions_read on public.user_creation_restrictions;
create policy user_creation_restrictions_read on public.user_creation_restrictions
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_map_admin()));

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
  if restrict_creation then
    insert into public.user_creation_restrictions (user_id)
    values (target_user_id)
    on conflict (user_id) do nothing;
  else
    delete from public.user_creation_restrictions where user_id = target_user_id;
  end if;
end;
$function$;
revoke all on function public.admin_set_creation_restriction(uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function public.admin_set_creation_restriction(uuid, boolean) to authenticated;

create or replace function private.check_content_creation_restriction()
returns trigger
language plpgsql volatile
set search_path = ''
as $function$
declare
  actor_id uuid := auth.uid();
begin
  if actor_id is not null then
    perform pg_advisory_xact_lock(hashtextextended(actor_id::text, 58121));
    if exists (select 1 from public.user_creation_restrictions where user_id = actor_id) then
      raise exception 'content_creation_restricted' using errcode = '42501';
    end if;
  end if;
  return null;
end;
$function$;
revoke all on function private.check_content_creation_restriction() from public, anon, authenticated, service_role;

-- 実際に行を追加したときだけ発火させ、UPSERT で既存行を更新する場合は通す。
drop trigger if exists check_creation_restriction on public.maps;
create trigger check_creation_restriction after insert on public.maps
  for each row execute function private.check_content_creation_restriction();
drop trigger if exists check_creation_restriction on public.pins;
create trigger check_creation_restriction after insert on public.pins
  for each row execute function private.check_content_creation_restriction();
drop trigger if exists check_creation_restriction on public.pin_comments;
create trigger check_creation_restriction after insert on public.pin_comments
  for each row execute function private.check_content_creation_restriction();
drop trigger if exists check_creation_restriction on public.folders;
create trigger check_creation_restriction after insert on public.folders
  for each row execute function private.check_content_creation_restriction();

create or replace function private.check_admin_creation_restriction()
returns trigger
language plpgsql volatile
set search_path = ''
as $function$
begin
  if exists (select 1 from public.user_creation_restrictions where user_id = new.user_id) then
    raise exception 'cannot_promote_creation_restricted_user' using errcode = '23514';
  end if;
  return new;
end;
$function$;
revoke all on function private.check_admin_creation_restriction() from public, anon, authenticated, service_role;

drop trigger if exists check_admin_creation_restriction on public.map_administrators;
create trigger check_admin_creation_restriction before insert or update of user_id on public.map_administrators
  for each row execute function private.check_admin_creation_restriction();

notify pgrst, 'reload schema';
commit;
