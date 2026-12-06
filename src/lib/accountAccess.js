import { useEffect, useState } from "react";
import { supabase } from "./supabase.js";
import { TERMS_VERSION, clearQueuedTermsAgreement, hasQueuedTermsAgreement } from "./terms.js";

export function useAccountAccess(userId, refreshRole) {
  const [result, setResult] = useState(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await supabase.rpc("account_access_state").abortSignal(controller.signal);
        if (controller.signal.aborted) return;
        if (response.error) throw response.error;
        const state = response.data;
        if (!state.accepted && state.deletePosts === null && hasQueuedTermsAgreement()) {
          const { error } = await supabase.rpc("accept_terms", { terms_version: TERMS_VERSION }).abortSignal(controller.signal);
          if (controller.signal.aborted) return;
          if (error) {
            clearQueuedTermsAgreement();
            setResult({ userId, ...state, agreementError: true });
            return;
          }
          state.accepted = true;
          refreshRole();
        }
        clearQueuedTermsAgreement();
        setResult({ userId, ...state });
      } catch {
        if (!controller.signal.aborted) setResult({ userId, error: true });
      }
    }
    load();
    return () => controller.abort();
  }, [userId, refreshRole, reload]);

  function recheckAccess() {
    setResult(null);
    setReload((value) => value + 1);
  }

  async function acceptTerms() {
    const { error } = await supabase.rpc("accept_terms", { terms_version: TERMS_VERSION });
    if (error) throw error;
    refreshRole();
    recheckAccess();
  }

  return {
    accountAccess: userId && result?.userId === userId ? result : null,
    acceptTerms,
    recheckAccess,
  };
}
