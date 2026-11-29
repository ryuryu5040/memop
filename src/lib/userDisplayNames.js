import { useEffect, useState } from "react";
import { chunkIds } from "./chunkIds.js";
import { supabase } from "./supabase.js";

export const DISPLAY_NAME_MAX_LENGTH = 40;

export function isDisplayNameUnavailable(error) {
  return ["42P01", "PGRST205"].includes(error.code);
}

export function getDisplayNameError(error) {
  if (isDisplayNameUnavailable(error)) {
    return "ユーザー名の設定は現在利用できません。";
  }
  if (error.code === "42501") {
    return "ユーザー名を変更する権限がありません。ログインし直してください。";
  }
  if (error.code === "23514") {
    return "ユーザー名は空白だけにせず、40文字以内で入力してください。";
  }
  return "ユーザー名を保存できませんでした。通信状況を確認して、もう一度お試しください。";
}

export function useOwnDisplayName(userId) {
  const [result, setResult] = useState(null);
  const [loadVersion, setLoadVersion] = useState(0);

  useEffect(() => {
    setResult(null);
    if (!userId) return;
    const controller = new AbortController();
    supabase.from("user_display_names")
      .select("display_name")
      .eq("user_id", userId)
      .maybeSingle()
      .abortSignal(controller.signal)
      .then(({ data, error }) => {
        if (!controller.signal.aborted) {
          setResult({ userId, displayName: data?.display_name ?? null, error });
        }
      });
    return () => controller.abort();
  }, [userId, loadVersion]);

  function reload() {
    setLoadVersion((version) => version + 1);
  }

  async function save(displayName) {
    const { data, error } = await supabase
      .from("user_display_names")
      .upsert({ user_id: userId, display_name: displayName }, { onConflict: "user_id" })
      .select("display_name")
      .single();
    if (!error) {
      setResult((current) => current?.userId === userId
        ? { ...current, displayName: data.display_name }
        : current);
    }
    return error;
  }

  const profile = userId && result?.userId === userId ? result : null;
  return { profile, reload, save };
}

const emptyNames = new Map();

export function useCommentDisplayNames(comments) {
  const authorIds = [...new Set(comments.map((comment) => comment.user_id).filter(Boolean))];
  const key = authorIds.sort().join(",");
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const { signal } = controller;

    async function loadNames() {
      const groups = chunkIds(key.split(","), 100);
      const results = await Promise.all(groups.map((ids) => supabase
        .from("user_display_names")
        .select("user_id, display_name")
        .in("user_id", ids)
        .abortSignal(signal)));
      if (signal.aborted) return;
      const names = new Map(results.flatMap(({ data }) =>
        (data ?? []).map(({ user_id, display_name }) => [user_id, display_name])));
      setResult({ key, names });
    }

    loadNames();
    return () => controller.abort();
  }, [key]);

  return result?.key === key ? result.names : emptyNames;
}
