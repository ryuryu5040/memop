begin;

create or replace function private.account_access_state()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  terms_version text := private.current_terms_version();
  accepted_version text;
begin
  if not private.has_live_session() then
    raise exception 'sign_in_required' using errcode = '42501';
  end if;

  select version into accepted_version
  from private.user_terms_acceptances
  where user_id = actor_id;

  return jsonb_build_object(
    'accepted', coalesce(accepted_version = terms_version, false),
    'termsUpdated', coalesce(accepted_version <> terms_version, false),
    'termsVersion', terms_version,
    'deletePosts', (
      select delete_posts from private.account_withdrawals where user_id = actor_id
    ),
    'withdrawalPolicy', (
      select case when apply_visibility_rules then 'visibility' else 'legacy' end
      from private.account_withdrawals where user_id = actor_id
    )
  );
end;
$$;

notify pgrst, 'reload schema';
commit;
