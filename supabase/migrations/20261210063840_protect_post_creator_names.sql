begin;

create function private.is_github_creator_name(author_id uuid, creator_name text)
returns boolean language sql stable set search_path = ''
as $$
  select exists (
    select 1
    from auth.identities as github
    where github.user_id = author_id and github.provider = 'github'
      and lower(regexp_replace(creator_name, '^@', '')) in (
        lower(nullif(btrim(github.identity_data->>'user_name'), '')),
        lower(nullif(btrim(github.identity_data->>'preferred_username'), ''))
      )
  );
$$;

create function private.normalize_post_creator_name()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.creator_username is not null
    and not private.is_github_creator_name(new.user_id, new.creator_username)
  then
    new.creator_username := null;
  end if;
  return new;
end;
$$;

revoke all on function private.is_github_creator_name(uuid, text),
  private.normalize_post_creator_name() from public, anon, authenticated, service_role;

create trigger pins_normalize_creator_name
before insert or update of creator_username, user_id on public.pins
for each row execute function private.normalize_post_creator_name();

create trigger comments_normalize_creator_name
before insert or update of creator_username, user_id on public.pin_comments
for each row execute function private.normalize_post_creator_name();

-- 投稿者の紐づけを保ったまま、ピンに保存された表示名の消去を許可する。
create or replace function public.reject_content_author_change()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.user_id is null and old.user_id::text = current_setting('memop.withdrawing_user', true) then
    return new;
  end if;
  if tg_relid = 'public.pins'::regclass then
    if new.user_id is not distinct from old.user_id and new.creator_username is null then
      return new;
    end if;
  end if;
  raise exception 'Content author cannot be changed' using errcode = '23514';
end;
$$;

update public.pins
set creator_username = null
where creator_username is not null
  and not private.is_github_creator_name(user_id, creator_username);

update public.pin_comments
set creator_username = null
where creator_username is not null
  and not private.is_github_creator_name(user_id, creator_username);

commit;
