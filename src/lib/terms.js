export const TERMS_VERSION = "2026-12-09";

const pendingAgreement = "memop-pending-terms-agreement";

export function queueTermsAgreement(version) {
  sessionStorage.setItem(pendingAgreement, version);
}

export function hasQueuedTermsAgreement(version) {
  return Boolean(version) && sessionStorage.getItem(pendingAgreement) === version;
}

export function clearQueuedTermsAgreement() {
  sessionStorage.removeItem(pendingAgreement);
}
