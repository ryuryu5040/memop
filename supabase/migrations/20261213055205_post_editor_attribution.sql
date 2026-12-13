begin;

-- 編集者のIDは公開テーブルに含めず、閲覧できる投稿の表示名だけを返す。
create table private.post_editors (
  id bigint generated always as identity primary key,
  pin_id uuid unique references public.pins(id) on update cascade on delete cascade,
  comment_id uuid unique references public.pin_comments(id) on update cascade on delete cascade,
  editor_id uuid references auth.users(id) on delete set null,
  check ((pin_id is null) <> (comment_id is null))
);
create index post_editors_editor_id_idx on private.post_editors (editor_id);
alter table private.post_editors enable row level security;
revoke all on private.post_editors from public, anon, authenticated, service_role;
grant select on private.post_editors to anon, authenticated;

create policy post_editors_read on private.post_editors
  for select to anon, authenticated
  using (
    exists (select 1 from public.pins as pin where pin.id = post_editors.pin_id)
    or exists (select 1 from public.pin_comments as comment where comment.id = post_editors.comment_id)
  );

create policy user_display_names_read_post_editors on public.user_display_names
  for select to anon, authenticated
  using (exists (
    select 1 from private.post_editors as edit where edit.editor_id = user_display_names.user_id
  ));

create function private.record_post_editor()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null then
    return null;
  end if;

  if tg_table_name = 'pins' then
    insert into private.post_editors (pin_id, editor_id) values (new.id, actor)
      on conflict (pin_id) do update set editor_id = excluded.editor_id;
  else
    insert into private.post_editors (comment_id, editor_id) values (new.id, actor)
      on conflict (comment_id) do update set editor_id = excluded.editor_id;
  end if;
  return null;
end;
$$;
revoke all on function private.record_post_editor() from public, anon, authenticated, service_role;

-- 評価や訪問数の集計と、保存しても投稿内容が変わらない操作は記録しない。
create trigger pins_record_editor
after update on public.pins
for each row
when (
  (old.title, old.content, old.pin_type, old.kind, old.link_map_id, old.x, old.y, old.lat, old.lng,
    old.tabelog_url, old.category, old.subcategory, old.price_range, old.tags)
  is distinct from
  (new.title, new.content, new.pin_type, new.kind, new.link_map_id, new.x, new.y, new.lat, new.lng,
    new.tabelog_url, new.category, new.subcategory, new.price_range, new.tags)
)
execute function private.record_post_editor();

create trigger pin_comments_record_editor
after update of content on public.pin_comments
for each row when (old.content is distinct from new.content)
execute function private.record_post_editor();

create function public.get_pin_editor_names(target_pin_id uuid)
returns table (comment_id uuid, editor_name text)
language sql stable security invoker set search_path = ''
as $$
  select edit.comment_id,
    case when edit.editor_id is null then '退会済みユーザー'
      else coalesce(profile.display_name, '名無しさん') end as editor_name
  from (
    select record.comment_id, record.editor_id
    from private.post_editors as record where record.pin_id = target_pin_id
    union all
    select record.comment_id, record.editor_id
    from public.pin_comments as comment
    join private.post_editors as record on record.comment_id = comment.id
    where comment.pin_id = target_pin_id
  ) as edit
  left join public.user_display_names as profile on profile.user_id = edit.editor_id
  where exists (select 1 from public.pins as pin where pin.id = target_pin_id);
$$;
revoke all on function public.get_pin_editor_names(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_pin_editor_names(uuid) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
