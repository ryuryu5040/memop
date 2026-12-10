begin;

-- 公開した版を保持し、閲覧用RPCでは最新版だけを返す。
create table private.legal_document_revisions (
  revision integer primary key check (revision >= 0),
  documents jsonb not null
);
alter table private.legal_document_revisions enable row level security;
revoke all on private.legal_document_revisions from public, anon, authenticated, service_role;
insert into private.legal_document_revisions values (0, '{}'::jsonb);

create or replace function private.current_terms_version()
returns text language sql stable set search_path = ''
as $$
  select '2026-12-09' || case when revision = 0 then '' else '.' || revision::text end
  from private.legal_document_revisions
  order by revision desc limit 1;
$$;

create or replace function private.account_access_state()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  terms_version text := private.current_terms_version();
begin
  if not private.has_live_session() then
    raise exception 'sign_in_required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'accepted', exists (
      select 1 from private.user_terms_acceptances
      where user_id = auth.uid() and version = terms_version
    ),
    'termsVersion', terms_version,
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

create function private.get_legal_documents()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('revision', revision, 'version', private.current_terms_version(), 'documents', documents)
  from private.legal_document_revisions
  order by revision desc limit 1;
$$;

create function private.save_legal_document(document_kind text, expected_revision integer, sections jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  current_row private.legal_document_revisions%rowtype;
begin
  if public.is_map_admin() is distinct from true then
    raise exception 'map_admin_required' using errcode = '42501';
  end if;
  if document_kind is null or document_kind not in ('terms', 'privacy')
    or sections is null or jsonb_typeof(sections) <> 'array'
  then
    raise exception 'invalid_legal_document' using errcode = '22023';
  end if;
  if jsonb_array_length(sections) not between 1 and 30 or octet_length(sections::text) > 80000
    or exists (
      select 1 from jsonb_array_elements(sections) as section(value)
      where jsonb_typeof(section.value->'title') is distinct from 'string'
        or jsonb_typeof(section.value->'body') is distinct from 'string'
        or char_length(btrim(section.value->>'title')) not between 1 and 100
        or char_length(section.value->>'body') > 8000
        or section.value->>'title' !~ '[^[:space:]　]'
        or section.value->>'body' !~ '[^[:space:]　]'
    )
  then
    raise exception 'invalid_legal_document' using errcode = '22023';
  end if;

  lock table private.legal_document_revisions in share row exclusive mode;
  select * into current_row from private.legal_document_revisions order by revision desc limit 1;
  if expected_revision is distinct from current_row.revision then
    return null;
  end if;
  if public.is_map_admin() is distinct from true then
    raise exception 'map_admin_required' using errcode = '42501';
  end if;

  if current_row.documents->document_kind is distinct from sections then
    insert into private.legal_document_revisions (revision, documents)
    values (current_row.revision + 1, jsonb_set(current_row.documents, array[document_kind], sections));
  end if;
  return private.get_legal_documents();
end;
$$;

create function public.get_legal_documents()
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.get_legal_documents(); $$;

create function public.save_legal_document(document_kind text, expected_revision integer, sections jsonb)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.save_legal_document(document_kind, expected_revision, sections); $$;

revoke all on function private.get_legal_documents(), public.get_legal_documents(),
  private.save_legal_document(text, integer, jsonb), public.save_legal_document(text, integer, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function private.get_legal_documents(), public.get_legal_documents() to anon, authenticated;
grant execute on function private.save_legal_document(text, integer, jsonb),
  public.save_legal_document(text, integer, jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
