import { useState } from "react";
import { supabase } from "../lib/supabase.js";
import { showToast } from "../lib/toast.js";

export default function LogoutButton({ className, role }) {
  const [submitting, setSubmitting] = useState(false);

  async function handleLogout() {
    if (submitting) return;
    setSubmitting(true);

    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    } catch (error) {
      showToast("ログアウトできませんでした。もう一度お試しください。", { tone: "error" });
      console.error(error);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <button type="button" role={role} className={className} disabled={submitting} onClick={handleLogout}>
      ログアウト
    </button>
  );
}
