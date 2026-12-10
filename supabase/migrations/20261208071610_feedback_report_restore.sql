begin;

-- 本人は取り下げと解除の両方ができる。UPDATE の列権限は withdrawn に限る。
alter policy feedback_reports_author_withdraw on public.feedback_reports
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

alter policy feedback_reports_author_withdraw on public.feedback_reports
  rename to feedback_reports_author_update_status;

commit;
