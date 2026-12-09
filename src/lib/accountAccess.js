import { useEffect, useState } from "react";
import { supabase } from "./supabase.js";
import { clearQueuedTermsAgreement, hasQueuedTermsAgreement } from "./terms.js";

export function useAccountAccess(userId, refreshRole) {
  const [result, setResult] = useState(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!userId) return;
    let controller;
    async function load() {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      try {
        const response = await supabase.rpc("account_access_state").abortSignal(signal);
        if (signal.aborted) return;
        if (response.error) throw response.error;
        const state = response.data;
        if (!state.accepted && state.deletePosts === null && hasQueuedTermsAgreement(state.termsVersion)) {
          const { error } = await supabase.rpc("accept_terms", { terms_version: state.termsVersion }).abortSignal(signal);
          if (signal.aborted) return;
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
        if (!signal.aborted) setResult({ userId, error: true });
      }
    }
    load();
    window.addEventListener("focus", load);
    return () => {
      controller?.abort();
      window.removeEventListener("focus", load);
    };
  }, [userId, refreshRole, reload]);

  function recheckAccess() {
    setResult(null);
    setReload((value) => value + 1);
  }

  async function acceptTerms(version) {
    const { error } = await supabase.rpc("accept_terms", { terms_version: version });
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
