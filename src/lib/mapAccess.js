import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase.js";
import { showToast } from "./toast.js";

export function canManageContent(record, userId, isAdmin) {
  return Boolean(record && userId && (isAdmin || record.user_id === userId));
}

export function canModerateMapPost(post, map, userId, isAdmin) {
  return Boolean(post && (canManageContent(post, userId, isAdmin) || canManageContent(map, userId, false)));
}

export function useMapAccess() {
  const [session, setSession] = useState(undefined);
  const [role, setRole] = useState(null);
  const [roleCheckVersion, setRoleCheckVersion] = useState(0);
  const currentUser = session?.user ?? null;
  const userId = currentUser?.id;
  const currentRole = role?.userId === userId ? role : null;

  // 自分の権限を変更したときは、タブに戻るのを待たずに Supabase に確認する。
  const refreshRole = useCallback(() => {
    setRoleCheckVersion((version) => version + 1);
  }, []);

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event, nextSession) => {
        setSession(nextSession);
        setRole((previous) => previous?.userId === nextSession?.user?.id ? previous : null);
      },
    );
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!userId) return;

    let controller;
    async function checkRole() {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      const { data, error } = await supabase
        .rpc("is_map_admin")
        .abortSignal(signal);

      if (signal.aborted) return;
      if (error) console.error("管理者権限の確認に失敗", error);
      setRole({ userId, isAdmin: !error && data === true });
    }

    checkRole();
    window.addEventListener("focus", checkRole);
    return () => {
      controller?.abort();
      window.removeEventListener("focus", checkRole);
    };
  }, [userId, roleCheckVersion]);

  useEffect(() => {
    if (!userId) return;

    let controller;
    async function checkSuspension() {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      const { data } = await supabase
        .from("user_creation_restrictions")
        .select("user_id")
        .eq("user_id", userId)
        .abortSignal(signal)
        .maybeSingle();

      if (signal.aborted || !data) return;
      const { error } = await supabase.auth.signOut({ scope: "local" });
      if (!error) showToast("このアカウントは停止されています。", { tone: "error" });
    }

    checkSuspension();
    const intervalId = window.setInterval(checkSuspension, 15000);
    window.addEventListener("focus", checkSuspension);
    return () => {
      controller?.abort();
      window.clearInterval(intervalId);
      window.removeEventListener("focus", checkSuspension);
    };
  }, [userId]);

  return {
    currentUser,
    authChecked: session !== undefined,
    roleChecked: session !== undefined && (!userId || currentRole !== null),
    isAdmin: Boolean(userId && currentRole?.isAdmin),
    refreshRole,
  };
}
