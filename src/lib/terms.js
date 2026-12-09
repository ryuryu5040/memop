export const TERMS_VERSION = "2026-12-09";

const pendingAgreement = "memop-pending-terms-agreement";

export function queueTermsAgreement() {
  sessionStorage.setItem(pendingAgreement, TERMS_VERSION);
}

export function hasQueuedTermsAgreement() {
  return sessionStorage.getItem(pendingAgreement) === TERMS_VERSION;
}

export function clearQueuedTermsAgreement() {
  sessionStorage.removeItem(pendingAgreement);
}
