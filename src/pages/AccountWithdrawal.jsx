import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import AuthButton from "../components/AuthButton.jsx";
import Loading from "../components/Loading.jsx";
import { supabase } from "../lib/supabase.js";
import { showToast } from "../lib/toast.js";

export default function AccountWithdrawal({ currentUser, authChecked, accountAccess, onPending }) {
  const navigate = useNavigate();
  const [deletePosts, setDeletePosts] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const [needsStatusRefresh, setNeedsStatusRefresh] = useState(false);
  const [savedChoice, setSavedChoice] = useState(null);
  const confirmTitle = useRef(null);
  const pendingChoice = savedChoice ?? accountAccess?.deletePosts ?? null;
  const pending = pendingChoice !== null;
  const choice = pendingChoice ?? deletePosts;

  useEffect(() => {
    if (confirming) confirmTitle.current?.focus();
  }, [confirming]);

  async function withdraw(event) {
    event.preventDefault();
    if (submitting || (!confirming && !pending)) return;
    setSubmitting(true);
    setMessage("");
    try {
      const { error } = await supabase.functions.invoke("withdraw-account", { body: { deletePosts: choice } });
      if (error) {
        const detail = await error.context?.json?.().catch(() => null);
        if (detail?.code === "last_map_admin") {
          setMessage("最後の管理者は退会できません。先に別の利用者を管理者にしてください。");
        } else if (detail?.code === "sign_in_required") {
          setMessage("ログイン状態を確認できませんでした。ログインし直してからお試しください。");
        } else {
          throw error;
        }
        return;
      }
      await supabase.auth.signOut({ scope: "local" });
      showToast("退会が完了しました。");
      navigate("/", { replace: true });
    } catch {
      const { data } = await supabase.rpc("account_access_state");
      if (typeof data?.deletePosts === "boolean") {
        setSavedChoice(data.deletePosts);
        onPending();
        setMessage("退会処理が途中で止まりました。同じ内容で処理を再開できます。");
      } else {
        setNeedsStatusRefresh(true);
        setMessage("退会の結果を確認できませんでした。ページを読み込み直して状態をご確認ください。");
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (!authChecked || (currentUser && !accountAccess)) return <Loading />;

  return (
    <div className="h-full overflow-auto px-4 py-8 sm:py-12">
      <section className="mx-auto max-w-lg space-y-5" aria-labelledby="withdrawal-heading">
        <h1 id="withdrawal-heading" className="text-xl font-bold text-ink">めもっぷを退会する</h1>
        {!currentUser ? (
          <>
            <p className="text-sm text-sub">退会するにはログインしてください。</p>
            <AuthButton centered />
          </>
        ) : accountAccess.error ? (
          <p role="alert" className="notice-error">アカウントの状態を確認できません。ページを読み込み直してください。</p>
        ) : (
          <form onSubmit={withdraw} className="space-y-4">
            {pending && <p role="status" className="text-sm text-ink">退会処理を再開できます。処理が終わるまでアカウントの操作は制限されます。</p>}
            <p className="text-sm leading-relaxed text-ink">
              メールアドレス、連携アカウント情報、ユーザー名や保存・評価の記録が削除されます。通常はマップ・ピン・フォルダが残り、運営担当の管理になります。
            </p>
            {(confirming || pending) && (
              <section className="space-y-3" aria-labelledby="withdrawal-confirm-title">
                <h2 id="withdrawal-confirm-title" ref={confirmTitle} tabIndex={-1} className="font-bold text-ink">
                  退会内容の確認
                </h2>
                <div className="space-y-1.5">
                  <fieldset disabled={pending || submitting} aria-describedby="withdrawal-choice-note">
                    <legend className="text-sm font-medium text-ink">作成したマップ・ピン・フォルダ</legend>
                    <div className="flex flex-wrap gap-x-6">
                      <label className="flex min-h-10 items-center gap-2 text-sm text-ink">
                        <input type="radio" name="withdrawal-posts" value="keep" className="size-4 accent-accent" checked={!choice} onChange={() => setDeletePosts(false)} />
                        残す
                      </label>
                      <label className="flex min-h-10 items-center gap-2 text-sm text-ink">
                        <input type="radio" name="withdrawal-posts" value="delete" className="size-4 accent-accent" checked={choice} onChange={() => setDeletePosts(true)} />
                        削除する
                      </label>
                    </div>
                  </fieldset>
                  <p id="withdrawal-choice-note" className="text-sm leading-relaxed text-sub">
                    どちらを選んでもアカウント情報は削除され、残る投稿とあなたのアカウントとの紐づけは外れます。
                  </p>
                  <p className="text-sm leading-relaxed text-sub">
                    ほかの利用者が場所を探すときの参考になるため、よろしければ共有しているマップやピンを残していただけるとありがたいです。
                  </p>
                </div>
                <p className="text-sm leading-relaxed text-sub">
                  他の利用者がピンやコメントを追加したマップやピンは残ります。削除したフォルダの中に残るマップやフォルダはホームへ移動します。コメントと不具合報告も本人との紐づけを外して残します。削除するピンに付いたご自身のコメントは一緒に削除されます。
                </p>
              </section>
            )}
            {message && <p role="alert" className="notice-error">{message}</p>}
            <div className="flex flex-wrap gap-2">
              {needsStatusRefresh ? (
                <button type="button" className="btn" onClick={() => window.location.reload()}>ページを読み込み直す</button>
              ) : confirming || pending ? (
                <button key="submit-withdrawal" type="submit" className="btn btn-primary" disabled={submitting}>
                  {submitting ? "退会処理中…" : pending ? "退会処理を再開する" : choice ? "対象の投稿を削除して退会する" : "退会する"}
                </button>
              ) : (
                <button key="review-withdrawal" type="button" className="btn btn-primary" onClick={(event) => {
                  event.preventDefault();
                  setConfirming(true);
                }}>確認へ進む</button>
              )}
              {confirming && !pending && <button type="button" className="btn" disabled={submitting} onClick={() => setConfirming(false)}>説明に戻る</button>}
              <Link to="/privacy" className="btn btn-quiet">個人情報の取り扱い</Link>
              {!pending && <Link to="/" className="btn btn-quiet">TOPへ戻る</Link>}
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
