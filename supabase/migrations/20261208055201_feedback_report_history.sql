begin;

-- 報告の取り下げと、退会した投稿者を示す author_withdrawn は別々に扱う。
alter table public.feedback_reports add column withdrawn boolean not null default false;

create index feedback_reports_by_author_idx
  on public.feedback_reports (user_id, created_at desc, id desc)
  where user_id is not null;

grant update (withdrawn), delete on public.feedback_reports to authenticated;

create policy feedback_reports_author_read on public.feedback_reports
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy feedback_reports_author_withdraw on public.feedback_reports
  for update to authenticated
  using (user_id = (select auth.uid()) and not withdrawn)
  with check (user_id = (select auth.uid()) and withdrawn);

create policy feedback_reports_admin_delete on public.feedback_reports
  for delete to authenticated
  using ((select public.is_map_admin()));

commit;
