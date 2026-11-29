create table public.feedback_reports (
  id uuid primary key,
  title text not null check (
    char_length(title) <= 120 and title ~ U&'[^[:space:]\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]'
  ),
  content text not null check (
    char_length(content) <= 4000 and content ~ U&'[^[:space:]\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]'
  ),
  created_at timestamptz not null default now()
);

create index feedback_reports_newest_idx on public.feedback_reports (created_at desc, id desc);

alter table public.feedback_reports enable row level security;
revoke all on public.feedback_reports from public, anon, authenticated;
grant insert (id, title, content), select on public.feedback_reports to authenticated;

create policy feedback_reports_submit on public.feedback_reports
  for insert to authenticated
  with check ((select auth.uid()) is not null);

create policy feedback_reports_admin_read on public.feedback_reports
  for select to authenticated
  using ((select public.is_map_admin()));
