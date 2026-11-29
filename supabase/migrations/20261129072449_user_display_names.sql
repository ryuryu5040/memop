-- めもっぷ内のユーザー名（#21）。コンテンツの作成者 ID や認証情報から独立して保存する。
begin;

create table if not exists public.user_display_names (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  constraint user_display_names_display_name_check check (
    char_length(display_name) between 1 and 40
    -- JavaScript の trim() と同じ空白（全角空白などを含む）を前後に残さない。
    and display_name = btrim(
      display_name, U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'
    )
  )
);
alter table public.user_display_names enable row level security;

revoke all on table public.user_display_names from public, anon, authenticated;
grant select on table public.user_display_names to anon, authenticated;
grant insert, update on table public.user_display_names to authenticated;

create index if not exists pin_comments_user_id_idx on public.pin_comments (user_id);

-- コメントの既存の RLS に従うため、公開範囲と共有キーの扱いも同じになる。
drop policy if exists user_display_names_read on public.user_display_names;
create policy user_display_names_read on public.user_display_names
  for select to anon, authenticated
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.pin_comments as comment
      where comment.user_id = user_display_names.user_id
    )
  );

drop policy if exists user_display_names_insert on public.user_display_names;
create policy user_display_names_insert on public.user_display_names
  for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists user_display_names_update on public.user_display_names;
create policy user_display_names_update on public.user_display_names
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

notify pgrst, 'reload schema';
commit;
