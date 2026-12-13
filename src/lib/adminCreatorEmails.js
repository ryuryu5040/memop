import { supabase } from "./supabase.js";

export async function loadAdminCreatorEmails(records, signal) {
  const userIds = [...new Set(records.map((record) => record.user_id).filter(Boolean))];
  if (userIds.length === 0) return { data: records, error: null };

  const { data: users, error } = await supabase
    .rpc("admin_content_creator_emails", { target_user_ids: userIds })
    .abortSignal(signal);

  if (error) return { data: null, error };
  const emails = new Map(users.map((user) => [user.user_id, user.email]));
  return {
    data: records.map((record) => ({ ...record, creator_email: emails.get(record.user_id) ?? null })),
    error: null,
  };
}
