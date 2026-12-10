import { useState } from "react";
import { Link } from "react-router-dom";
import LogoutButton from "../components/LogoutButton.jsx";
import TermsAgreement from "../components/TermsAgreement.jsx";

export default function AccountAgreement({ accountAccess, acceptTerms, recheckAccess }) {
  const [agreedVersion, setAgreedVersion] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [failed, setFailed] = useState(false);
  const agreed = Boolean(agreedVersion && agreedVersion === accountAccess.termsVersion);

  async function handleConfirm(event) {
    event.preventDefault();
    if (!agreed || submitting) return;
    setSubmitting(true);
    setFailed(false);
    try {
      await acceptTerms(agreedVersion);
    } catch {
      setFailed(true);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="h-full overflow-auto px-4 py-8 sm:py-12">
      <section className="mx-auto max-w-md space-y-4" aria-labelledby="account-access-title">
        <h1 id="account-access-title" className="text-xl font-bold text-ink">利用規約の確認</h1>
        {accountAccess.error ? (
          <>
            <p role="alert" className="notice-error">アカウントの状態を確認できませんでした。</p>
            <button type="button" className="btn" onClick={recheckAccess}>再読み込み</button>
          </>
        ) : (
          <form onSubmit={handleConfirm} className="space-y-4">
            {accountAccess.termsUpdated && (
              <p className="text-sm font-semibold text-ink">利用規約またはプライバシーポリシーが更新されました。</p>
            )}
            <TermsAgreement agreedVersion={agreedVersion} onChange={setAgreedVersion} disabled={submitting} version={accountAccess.termsVersion} />
            {(failed || accountAccess.agreementError) && <p role="alert" className="notice-error">同意を保存できませんでした。ページを読み込み直してお試しください。</p>}
            <button type="submit" className="btn btn-primary" disabled={!agreed || submitting}>
              {submitting ? "確認中…" : "同意して利用する"}
            </button>
          </form>
        )}
        <div className="flex flex-wrap gap-2">
          <LogoutButton className="btn" />
          <Link to="/settings/withdraw" className="btn btn-quiet">退会する</Link>
        </div>
      </section>
    </div>
  );
}
