import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import AuthButton from "../components/AuthButton.jsx";
import Loading from "../components/Loading.jsx";
import { supabase } from "../lib/supabase.js";

export default function FeedbackReport({ currentUser, authChecked }) {
  const navigate = useNavigate();
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [feedback, setFeedback] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const lastSubmission = useRef(null);

  function handleBack() {
    // フォームを直接開いたときは、アプリ内の戻り先がないのでトップに戻す。
    if (window.history.state?.idx > 0) {
      navigate(-1);
      return;
    }
    navigate("/", { replace: true });
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (!currentUser || submitting) return;

    const trimmedTitle = title.trim();
    const trimmedContent = content.trim();
    if (!trimmedTitle || !trimmedContent) {
      const field = trimmedTitle ? "content" : "title";
      const label = trimmedTitle ? "内容" : "タイトル";
      setFeedback({ field, error: `${label}を入力してください。` });
      event.currentTarget.elements.namedItem(field)?.focus();
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      // 応答を受け取れなかったときも、同じ入力の再送で報告を重複登録しない。
      const previous = lastSubmission.current;
      const retry = previous?.title === trimmedTitle && previous.content === trimmedContent;
      const report = retry ? previous : {
        id: crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)),
          (byte) => byte.toString(16).padStart(2, "0")).join(""),
        title: trimmedTitle,
        content: trimmedContent,
      };
      lastSubmission.current = report;

      const { error } = await supabase.from("feedback_reports").insert(report);
      if (error && !(retry && error.code === "23505")) throw error;

      lastSubmission.current = null;
      setTitle("");
      setContent("");
      setFeedback({ message: "報告を送信しました。" });
    } catch {
      setFeedback({ error: "送信を確認できませんでした。時間をおいて、もう一度お試しください。" });
    } finally {
      setSubmitting(false);
    }
  }

  if (!authChecked) return <Loading />;

  return (
    <div className="h-full overflow-auto px-4 py-8 sm:py-12">
      <section className="mx-auto w-full max-w-lg" aria-labelledby="feedback-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 id="feedback-heading" className="text-lg font-bold text-ink sm:text-2xl">要望・不具合報告</h1>
          {currentUser && (
            <Link to="/feedback/history" className="btn">自分の報告履歴</Link>
          )}
        </div>
        {currentUser ? (
          <form className="mt-6 space-y-4" onSubmit={handleSubmit}>
            <p className="text-sm text-sub">報告内容と送信者のメールアドレスは、管理者が確認します。</p>
            <div>
              <label htmlFor="feedback-title" className="label">タイトル</label>
              <input
                id="feedback-title"
                name="title"
                className="field"
                required
                maxLength={120}
                disabled={submitting}
                value={title}
                aria-invalid={feedback?.field === "title" || undefined}
                aria-describedby={feedback?.field === "title" ? "feedback-error" : undefined}
                onChange={(event) => {
                  setTitle(event.target.value);
                  setFeedback(null);
                }}
              />
            </div>
            <div>
              <label htmlFor="feedback-content" className="label">内容</label>
              <textarea
                id="feedback-content"
                name="content"
                className="field resize-y"
                rows={6}
                placeholder="使いづらい点、不具合など"
                required
                maxLength={4000}
                disabled={submitting}
                value={content}
                aria-invalid={feedback?.field === "content" || undefined}
                aria-describedby={feedback?.field === "content" ? "feedback-error" : undefined}
                onChange={(event) => {
                  setContent(event.target.value);
                  setFeedback(null);
                }}
              />
            </div>
            {feedback?.error && <p id="feedback-error" role="alert" className="notice-error">{feedback.error}</p>}
            <div className="flex items-center gap-2">
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                {submitting ? "送信中…" : "送信する"}
              </button>
              <button type="button" className="btn bg-gray-100 hover:bg-gray-200" disabled={submitting} onClick={handleBack}>
                戻る
              </button>
            </div>
            {feedback?.message && <p role="status" className="text-sm text-ink">{feedback.message}</p>}
          </form>
        ) : (
          <div className="mt-4 max-w-sm space-y-4">
            <p className="text-sm text-sub">報告を送信するにはログインしてください。</p>
            <AuthButton centered />
          </div>
        )}
      </section>
    </div>
  );
}
