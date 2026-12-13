import { useId, useState } from "react";
import { DEFAULT_DISPLAY_NAME } from "../lib/displayName.js";
import { DISPLAY_NAME_MAX_LENGTH, getDisplayNameError, isDisplayNameUnavailable } from "../lib/userDisplayNames.js";
import Loading from "./Loading.jsx";

export default function DisplayNameForm({ displayNameSettings, fallbackName = "" }) {
  const { profile, reload, save } = displayNameSettings;
  const inputId = useId();
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  const [draft, setDraft] = useState(null);
  const [fieldError, setFieldError] = useState("");
  const [feedback, setFeedback] = useState(null);
  const [saving, setSaving] = useState(false);
  const displayName = draft ?? profile?.displayName ?? fallbackName;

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

  if (!profile) return <Loading />;
  if (profile.error) {
    return (
      <div className="mt-4 space-y-3">
        <p role="alert" className="notice-error">
          {isDisplayNameUnavailable(profile.error)
            ? "ユーザー名の設定は現在利用できません。"
            : "ユーザー名を読み込めませんでした。通信状況を確認してください。"}
        </p>
        <button type="button" className="btn" onClick={reload}>再読み込み</button>
      </div>
    );
  }

  return (
    <form className="mt-6 max-w-lg space-y-4" onSubmit={handleSubmit} noValidate>
      <div>
        <label htmlFor={inputId} className="label">ユーザー名</label>
        <input
          id={inputId}
          type="text"
          required
          value={displayName}
          placeholder={DEFAULT_DISPLAY_NAME}
          disabled={saving}
          aria-invalid={fieldError ? true : undefined}
          aria-describedby={fieldError ? `${hintId} ${errorId}` : hintId}
          className="field"
          onChange={(event) => {
            setDraft(event.target.value);
            setFieldError("");
            setFeedback(null);
          }}
        />
        <p id={hintId} className="mt-2 text-sm text-sub">
          未設定の場合は「{DEFAULT_DISPLAY_NAME}」と表示されます。{DISPLAY_NAME_MAX_LENGTH}文字以内で入力してください。
        </p>
        {fieldError && <p id={errorId} role="alert" className="notice-error mt-2">{fieldError}</p>}
      </div>
      {feedback?.error && <p role="alert" className="notice-error">{feedback.error}</p>}
      {feedback?.message && <p role="status" className="text-sm text-sub">{feedback.message}</p>}
      <button type="submit" className="btn btn-primary" disabled={saving}>
        {saving ? "保存中…" : "保存する"}
      </button>
    </form>
  );
}
