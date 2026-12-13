begin;

revoke update (hidden_sections) on public.how_to_use_guide from authenticated;

-- 既定項目の見出しと旧形式の説明を保持し、編集は項目単位の説明に保存する。
create function private.protect_default_guide_sections()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if (
    select jsonb_object_agg(key, value) from jsonb_each(new.content)
    where key <> 'title' and key not like '%:description'
  ) is distinct from (
    select jsonb_object_agg(key, value) from jsonb_each(old.content)
    where key <> 'title' and key not like '%:description'
  ) then
    raise exception 'default_guide_section_is_read_only' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function private.protect_default_guide_sections() from public, anon, authenticated, service_role;
create trigger protect_default_guide_sections
  before update of content on public.how_to_use_guide
  for each row execute function private.protect_default_guide_sections();

notify pgrst, 'reload schema';
commit;
