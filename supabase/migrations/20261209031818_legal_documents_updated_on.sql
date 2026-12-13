begin;

alter table private.legal_document_revisions add column published_at timestamptz;
alter table private.legal_document_revisions alter column published_at set default clock_timestamp();

create or replace function private.get_legal_documents()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'revision', revision,
    'version', private.current_terms_version(),
    'updatedOn', case when revision = 0 then split_part(private.current_terms_version(), '.', 1)
      else to_char(published_at at time zone 'Asia/Tokyo', 'YYYY-MM-DD') end,
    'documents', documents
  )
  from private.legal_document_revisions
  order by revision desc limit 1;
$$;

commit;
