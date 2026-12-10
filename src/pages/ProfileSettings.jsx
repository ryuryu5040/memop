import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import AuthButton from "../components/AuthButton.jsx";
import Loading from "../components/Loading.jsx";
import { DEFAULT_DISPLAY_NAME } from "../lib/displayName.js";
import { DISPLAY_NAME_MAX_LENGTH, getDisplayNameError, isDisplayNameUnavailable } from "../lib/userDisplayNames.js";

export default function ProfileSettings({ currentUser, authChecked, displayNameSettings }) {
  const { state } = useLocation();
  const { profile, reload, save } = displayNameSettings;
  const [draft, setDraft] = useState(null);
  const [fieldError, setFieldError] = useState("");
  const [feedback, setFeedback] = useState(null);
  const [saving, setSaving] = useState(false);
  const displayName = draft ?? profile?.displayName ?? "";

  async function handleSubmit(event) {
    event.preventDefault();
    if (saving) return;
    setFeedback(null);

    const name = displayName.trim();
    if (!name || [...name].length > DISPLAY_NAME_MAX_LENGTH) {
      setFieldError(name ? `ユーザー名は${DISPLAY_NAME_MAX_LENGTH}文字以内で入力してください。` : "ユーザー名を入力してください。空白だけでは保存できません。");
      return;
    }

    setFieldError("");
    setSaving(true);
    try {
      const error = await save(name);
      if (error) {
        setFeedback({ error: getDisplayNameError(error) });
        return;
      }
      setDraft(null);
      setFeedback({ message: "ユーザー名を保存しました。" });
    } catch {
      setFeedback({ error: getDisplayNameError({}) });
    } finally {
      setSaving(false);
    }
  }

  if (!authChecked || (currentUser && !profile)) return <Loading />;

  return (
    <div className="h-full overflow-auto px-4 py-8 sm:py-12">
      <section className="mx-auto w-full max-w-lg" aria-labelledby="profile-settings-heading">
        <h1 id="profile-settings-heading" className="text-xl font-bold text-ink">ユーザー名の設定</h1>

        {!currentUser && (
          <div className="mt-4 max-w-sm space-y-4">
            <p className="text-sm text-sub">ユーザー名を設定するにはログインしてください。</p>
            <AuthButton centered />
          </div>
        )}

        {profile?.error && (
          <div className="mt-4 space-y-3">
            <p role="alert" className="notice-error">
              {isDisplayNameUnavailable(profile.error)
                ? "ユーザー名の設定は現在利用できません。"
                : "ユーザー名を読み込めませんでした。通信状況を確認してください。"}
            </p>
            <button type="button" className="btn" onClick={reload}>再読み込み</button>
          </div>
        )}

        {profile && !profile.error && (
          <form className="mt-6 space-y-4" onSubmit={handleSubmit} noValidate>
            <div>
              <label htmlFor="display-name" className="label">ユーザー名</label>
              <input
                id="display-name"
                type="text"
                required
                value={displayName}
                placeholder={DEFAULT_DISPLAY_NAME}
                disabled={saving}
                aria-invalid={fieldError ? true : undefined}
                aria-describedby={fieldError ? "display-name-hint display-name-error" : "display-name-hint"}
                className="field"
                onChange={(event) => {
                  setDraft(event.target.value);
                  setFieldError("");
                  setFeedback(null);
                }}
              />
              <p id="display-name-hint" className="mt-2 text-sm text-sub">
                未設定の場合は「{DEFAULT_DISPLAY_NAME}」と表示されます。{DISPLAY_NAME_MAX_LENGTH}文字以内で入力してください。
              </p>
              {fieldError && <p id="display-name-error" role="alert" className="notice-error mt-2">{fieldError}</p>}
            </div>
            {feedback?.error && <p role="alert" className="notice-error">{feedback.error}</p>}
            {feedback?.message && <p role="status" className="text-sm text-sub">{feedback.message}</p>}
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? "保存中…" : "保存する"}
            </button>
          </form>
        )}

        <div className="mt-8">
          <Link to={state?.fromGuide ? "/how-to-use" : "/"} state={state?.fromGuide ? { returnTo: state.returnTo } : null} className="btn btn-primary">
            {state?.fromGuide ? "使い方に戻る" : "戻る"}
          </Link>
        </div>
      </section>
    </div>
  );
}
