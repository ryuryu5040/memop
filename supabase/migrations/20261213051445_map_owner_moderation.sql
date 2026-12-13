begin;

alter policy pins_update on public.pins
  using (exists (
    select 1 from public.maps as map
    where map.id = pins.map_id and (
      map.user_id = (select auth.uid()) or pins.user_id = (select auth.uid()) or (select public.is_map_admin())
    )
  ))
  with check (exists (
    select 1 from public.maps as map
    where map.id = pins.map_id and (
      map.user_id = (select auth.uid()) or pins.user_id = (select auth.uid()) or (select public.is_map_admin())
    )
  ));

alter policy pins_delete on public.pins
  using (exists (
    select 1 from public.maps as map
    where map.id = pins.map_id and (
      map.user_id = (select auth.uid()) or pins.user_id = (select auth.uid()) or (select public.is_map_admin())
    )
  ));

-- マップ作成者が他の人のピンを編集しても、ピンID・投稿者・日時・所属マップは保持する。
create function private.protect_moderated_pin()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if current_user = 'authenticated' and old.user_id is distinct from auth.uid() and not public.is_map_admin() then
    raise exception 'Pin attribution and map cannot be changed by the map owner' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function private.protect_moderated_pin() from public, anon, authenticated, service_role;
create trigger pins_protect_moderated_attribution
before update of id, map_id, user_id, creator_username, created_at on public.pins
for each row
when (old.id is distinct from new.id or old.map_id is distinct from new.map_id or old.user_id is distinct from new.user_id
  or old.creator_username is distinct from new.creator_username or old.created_at is distinct from new.created_at)
execute function private.protect_moderated_pin();

alter policy comments_delete on public.pin_comments
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.pins as pin join public.maps as map on map.id = pin.map_id
      where pin.id = pin_comments.pin_id and map.user_id = (select auth.uid())
    )
  );

create or replace function private.edit_pin_comment(target_comment_id text, expected_content text, new_content text)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  editor_id uuid := auth.uid();
  editor_is_admin boolean;
  comment_id public.pin_comments.id%type;
  trimmed_content text;
  saved_content text;
begin
  if editor_id is null then
    raise exception 'sign_in_required' using errcode = '42501';
  end if;
  editor_is_admin := public.is_map_admin() is true;
  trimmed_content := regexp_replace(new_content, '^[[:space:]　]+|[[:space:]　]+$', '', 'g');
  if trimmed_content is null or trimmed_content = '' then
    raise exception 'empty_comment' using errcode = '22023';
  end if;

  comment_id := target_comment_id;
  update public.pin_comments as comment
  set content = trimmed_content
  where comment.id = comment_id
    and comment.content is not distinct from expected_content
    and (
      editor_is_admin or comment.user_id = editor_id
      or exists (
        select 1 from public.pins as pin join public.maps as map on map.id = pin.map_id
        where pin.id = comment.pin_id and map.user_id = editor_id
      )
    )
  returning comment.content into saved_content;
  return saved_content;
end;
$$;

commit;
