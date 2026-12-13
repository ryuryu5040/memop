begin;

create table public.how_to_use_guide (
  id boolean primary key default true check (id),
  content jsonb not null default '{}'::jsonb check (
    jsonb_typeof(content) = 'object'
    and not jsonb_path_exists(content, '$.* ? (@.type() != "string")')
    and octet_length(content::text) <= 150000
  ),
  revision integer not null default 0 check (revision >= 0)
);

alter table public.how_to_use_guide enable row level security;

revoke all on public.how_to_use_guide from public, anon, authenticated;
grant select on public.how_to_use_guide to anon, authenticated;
grant update (content, revision) on public.how_to_use_guide to authenticated;

create policy how_to_use_read on public.how_to_use_guide
  for select to anon, authenticated using (true);

create policy how_to_use_update on public.how_to_use_guide
  for update to authenticated
  using ((select public.is_map_admin()))
  with check ((select public.is_map_admin()));

insert into public.how_to_use_guide default values;

commit;
