import { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase.js";
import ErrorMessage from "../components/ErrorMessage.jsx";
import Loading from "../components/Loading.jsx";
import { DEFAULT_DISPLAY_NAME } from "../lib/displayName.js";
import { isCreationRestrictionUnavailable } from "../lib/creationRestrictions.js";

const PAGE_SIZE = 50;
const buttonClass = "btn btn-sm";

export default function AdminUsers({ currentUserId, linkedUserId, isAdmin, roleChecked, refreshRole }) {
  // 各管理画面のユーザーリンクから来たときは、該当ページを Supabase に問い合わせる。
  const [page, setPage] = useState(linkedUserId ? null : 0);
  const [listVersion, setListVersion] = useState(0);
  const [result, setResult] = useState(null);
  const [savingChange, setSavingChange] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const linkedUserRef = useRef(null);

  useEffect(() => {
    // URL を直接開いても、管理者だと確認できるまで一覧を要求しない。
    // 一覧を返してよいかの最終判断は Supabase 側でも行う。
    if (!isAdmin) return;

    const controller = new AbortController();
    const { signal } = controller;

    async function showPage({ pageNumber, data, error, linkMessage }) {
      let restrictedUserIds = null;
      let restrictionError = null;
      if (!error && data?.length) {
        const { data: restrictions, error: loadError } = await supabase
          .from("user_creation_restrictions")
          .select("user_id")
          .in("user_id", data.slice(0, PAGE_SIZE).map((user) => user.user_id))
          .abortSignal(signal);
        restrictionError = loadError;
        if (!loadError) restrictedUserIds = new Set(restrictions.map((restriction) => restriction.user_id));
      }
      if (!signal.aborted) {
        setResult({ page, pageNumber, listVersion, data, error, linkMessage, restrictedUserIds, restrictionError });
      }
    }

    async function loadUsers() {
      const linkedPage = page === null
        ? await supabase.rpc("admin_list_users_at_user", {
          target_user_id: linkedUserId,
          page_size: PAGE_SIZE,
        }).abortSignal(controller.signal)
        : null;
      if (controller.signal.aborted) return;

      let pageNumber = page ?? 0;
      let linkMessage = "";
      if (linkedPage?.data?.length) {
        const { data } = linkedPage;
        pageNumber = data[0].page_number;
        await showPage({ pageNumber, data, error: null });
        return;
      }

      if (linkedPage?.error?.code === "42501") {
        refreshRole();
        setResult({ page, pageNumber, listVersion, error: linkedPage.error });
        return;
      }

      // 対象を探せない場合も、通常のユーザー一覧を開けるようにする。
      if (linkedPage?.error && linkedPage.error.code !== "22P02") {
        linkMessage = "ユーザーのリンクを開けませんでした。下のユーザー一覧から探してください。";
      } else if (linkedPage) {
        linkMessage = "指定されたユーザーが一覧に見つかりませんでした。";
      }

      // 表示件数より1件多く取得し、次のページがあるかを確認する。
      const { data, error } = await supabase
        .rpc("admin_list_users", {
          page_offset: pageNumber * PAGE_SIZE,
          page_limit: PAGE_SIZE + 1,
        })
        .abortSignal(controller.signal);

      if (controller.signal.aborted) return;
      if (error?.code === "42501") refreshRole();
      await showPage({ pageNumber, data, error, linkMessage });
    }

    loadUsers();
    // ページ移動やログアウトで不要になった一覧の取得を取り消す。
    return () => controller.abort();
  }, [isAdmin, linkedUserId, page, listVersion, refreshRole]);

  function reloadUsers() {
    setListVersion((version) => version + 1);
  }

  async function changeAdminRole(user) {
    if (savingChange) return;
    const makeAdmin = !user.is_admin;
    const action = makeAdmin ? "付与" : "解除";
    const account = user.email || user.user_id;
    if (!window.confirm(`${account} の管理者権限を${action}しますか？`)) return;

    setFeedback(null);
    setSavingChange({ userId: user.user_id, kind: "role" });
    // 変更先と変更後の状態を指定する。操作した人は Supabase がログイン情報から確認する。
    const { error } = await supabase.rpc("admin_set_map_admin", {
      target_user_id: user.user_id,
      make_admin: makeAdmin,
    });

    if (error?.code === "23514" && error.message === "last_map_admin") {
      setFeedback({ error: "最後の管理者の権限は解除できません。" });
    } else if (error?.code === "23514" && error.message === "cannot_promote_creation_restricted_user") {
      setFeedback({ error: "先にこのアカウントの停止を解除してください。" });
    } else if (error) {
      setFeedback({ error: "権限変更の結果を確認できませんでした。最新の一覧を確認してください。" });
    } else {
      setFeedback({ message: `${account} の管理者権限を${action}しました。` });
    }

    // 通信エラーでも保存済みの場合があるので、一覧は Supabase から読み直す。
    reloadUsers();
    if (user.user_id === currentUserId || error?.code === "42501") refreshRole();
    setSavingChange(null);
  }

  async function changeCreationRestriction(user, currentlyRestricted) {
    if (savingChange || user.is_admin) return;
    const restrict = !currentlyRestricted;
    const account = user.email || user.user_id;
    const question = restrict
      ? `${account} のアカウントを停止しますか？ログインや、新規投稿、既存の投稿の編集・削除ができなくなります。既存の投稿は残ります。`
      : `${account} のアカウント停止を解除しますか？`;
    if (!window.confirm(question)) return;

    setFeedback(null);
    setSavingChange({ userId: user.user_id, kind: "restriction" });
    try {
      const { error } = await supabase.rpc("admin_set_creation_restriction", {
        target_user_id: user.user_id,
        restrict_creation: restrict,
      });

      if (error?.code === "42501") refreshRole();
      if (error?.message === "creation_restriction_target_is_admin") {
        setFeedback({ error: "管理者のアカウントは停止できません。" });
      } else if (error?.code === "P0002") {
        setFeedback({ error: "対象のユーザーが見つかりませんでした。" });
      } else if (isCreationRestrictionUnavailable(error)) {
        setFeedback({ error: "アカウント停止の設定は現在利用できません。" });
      } else if (error) {
        setFeedback({ error: "アカウント停止の変更結果を確認できませんでした。最新の一覧を確認してください。" });
      } else {
        setFeedback({ message: restrict ? `${account} のアカウントを停止しました。` : `${account} のアカウント停止を解除しました。` });
      }
    } catch {
      setFeedback({ error: "アカウント停止の変更結果を確認できませんでした。最新の一覧を確認してください。" });
    } finally {
      reloadUsers();
      setSavingChange(null);
    }
  }

  const loading = result?.page !== page || result?.listVersion !== listVersion;
  const pageNumber = page ?? result?.pageNumber ?? 0;
  const users = loading ? [] : result.data?.slice(0, PAGE_SIZE) ?? [];
  const hasNextPage = !loading && result.data?.length > PAGE_SIZE;
  const hasLinkedUser = Boolean(linkedUserId && users.some((user) => user.user_id === linkedUserId));
  const saving = savingChange !== null;
  // 画面では管理者 → 一般ユーザーの順に，見出しを付けて分けて並べる
  const userGroups = [
    { label: "管理者", headingId: "admin-users-admins", users: users.filter((user) => user.is_admin) },
    { label: "一般ユーザー", headingId: "admin-users-members", users: users.filter((user) => !user.is_admin) },
  ];

  useEffect(() => {
    // ページを開いたら、画面の下の方にある行でも見つけやすくする。
    if (!hasLinkedUser) return;
    linkedUserRef.current?.scrollIntoView({ block: "nearest" });
    linkedUserRef.current?.focus({ preventScroll: true });
  }, [hasLinkedUser]);

  if (!roleChecked) return <Loading />;
  if (!isAdmin) return <ErrorMessage message="管理者権限が必要です。" />;

  return (
    <section className="h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6">
        <h1 className="mb-4 text-xl font-bold text-slate-800">ユーザー管理</h1>
        {!loading && result.linkMessage && (
          <p role="status" className="mb-4 text-sm text-slate-600">{result.linkMessage}</p>
        )}
        {feedback?.error && <ErrorMessage message={feedback.error} />}
        {feedback?.message && (
          <p role="status" className="mb-4 rounded-md bg-white px-4 py-3 text-sm text-slate-700">
            {feedback.message}
          </p>
        )}
        {!loading && result.restrictionError && (
          <p role="status" className="mb-4 text-sm text-sub">
            {isCreationRestrictionUnavailable(result.restrictionError)
              ? "アカウント停止の設定は現在利用できません。"
              : "アカウントの停止状態を取得できませんでした。"}
            {!isCreationRestrictionUnavailable(result.restrictionError) && (
              <button type="button" className={`${buttonClass} ml-2`} onClick={reloadUsers}>
                再読み込み
              </button>
            )}
          </p>
        )}
        {loading ? (
          <Loading />
        ) : result.error ? (
          <>
            <ErrorMessage message="ユーザー一覧を取得できませんでした。" />
            <button type="button" className={buttonClass} onClick={reloadUsers}>再読み込み</button>
          </>
        ) : users.length === 0 ? (
          <p className="text-sm text-slate-600">このページにユーザーはいません。</p>
        ) : (
          // 管理者と一般ユーザーを分けて並べる（誰が管理者かを一目で確かめられるように）．
          // 分けているのは「このページに取得した分」だけ．ユーザーが1ページ（50人）を超えると，
          // 次のページにも管理者がいることがある（一覧の並び順は Supabase 側で登録日の新しい順に決めている）．
          <div className="space-y-6">
            {userGroups.map((group) => (
              <section key={group.label} aria-labelledby={group.headingId}>
                <h2 id={group.headingId} className="mb-2 text-sm font-bold text-sub">
                  {group.label}
                  <span className="ml-2 font-normal">{group.users.length}人</span>
                </h2>
                {group.users.length === 0 ? (
                  <p className="text-sm text-slate-600">このページに{group.label}はいません。</p>
                ) : (
                  <ul className="space-y-2">
                    {group.users.map((user) => {
                      const actionLabel = user.is_admin ? "管理者を解除" : "管理者にする";
                      const isLinkedUser = user.user_id === linkedUserId;
                      const restricted = result.restrictedUserIds?.has(user.user_id) ?? false;
                      const restrictionLabel = restricted ? "停止を解除" : "アカウントを停止";
                      return (
                        // 他の管理ページと同じく，1件ごとに白い枠で区切る．
                        // ただしユーザーには「開く先」が無く，押せるのは権限を変えるボタンだけなので，
                        // 枠全体は押せるようにしていない（枠のどこかに触れただけで権限が変わると危ないため）．
                        <li
                          key={user.user_id}
                          ref={isLinkedUser ? linkedUserRef : null}
                          tabIndex={isLinkedUser ? -1 : undefined}
                          className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 ${isLinkedUser ? "border-accent bg-accent-soft ring-2 ring-inset ring-accent" : "border-line bg-surface"}`}
                        >
                          <div className="w-full min-w-0 sm:w-auto sm:flex-1">
                            <p className="break-all text-slate-800">
                              <span className="mr-2 text-sm text-sub">ユーザー名</span>
                              <span className="font-medium">{user.display_name ?? DEFAULT_DISPLAY_NAME}</span>
                              {user.user_id === currentUserId && <span className="ml-2 text-xs text-slate-500">自分</span>}
                              {isLinkedUser && <span className="ml-2 text-xs text-accent-strong">選択中のユーザー</span>}
                              {restricted && <span className="ml-2 rounded-full bg-accent-soft px-2 py-1 text-xs text-accent-strong">停止中</span>}
                            </p>
                            <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
                              <dt className="text-sub">メールアドレス</dt>
                              <dd className="break-all text-ink">{user.email || "未登録"}</dd>
                              <dt className="text-sub">ユーザーID</dt>
                              <dd className="break-all font-mono text-xs text-ink">{user.user_id}</dd>
                              <dt className="text-sub">連携アカウント</dt>
                              <dd className="space-y-1 break-all text-ink">
                                {user.github_username && <p>GitHub ユーザー名　@{user.github_username}</p>}
                                {user.google_display_name && <p>Google アカウント名　{user.google_display_name}</p>}
                                {!user.github_username && !user.google_display_name && <p>表示名なし</p>}
                              </dd>
                            </dl>
                          </div>
                          <div className="flex flex-col gap-2">
                            <button
                              type="button"
                              className={buttonClass}
                              aria-label={`${user.email || user.user_id} を${user.is_admin ? "一般ユーザーにする" : "管理者にする"}`}
                              disabled={saving || restricted}
                              title={restricted ? "先に停止を解除してください" : undefined}
                              onClick={() => changeAdminRole(user)}
                            >
                              {savingChange?.userId === user.user_id && savingChange.kind === "role"
                                ? "保存中…" : actionLabel}
                            </button>
                            {!user.is_admin && result.restrictedUserIds && (
                              <button
                                type="button"
                                className={restricted ? buttonClass : `${buttonClass} border-danger bg-danger text-white hover:bg-danger/90`}
                                aria-label={`${user.email || user.user_id} の${restrictionLabel}`}
                                disabled={saving}
                                onClick={() => changeCreationRestriction(user, restricted)}
                              >
                                {savingChange?.userId === user.user_id && savingChange.kind === "restriction"
                                  ? "保存中…" : restrictionLabel}
                              </button>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            ))}
          </div>
        )}
        {(pageNumber > 0 || hasNextPage) && (
          <nav aria-label="ユーザー一覧のページ" className="mt-4 flex items-center gap-3">
            <button
              type="button"
              className={buttonClass}
              disabled={loading || pageNumber === 0 || saving}
              onClick={() => setPage(pageNumber - 1)}
            >
              前へ
            </button>
            <span className="text-sm text-slate-600">{pageNumber + 1} ページ</span>
            <button
              type="button"
              className={buttonClass}
              disabled={loading || !hasNextPage || saving}
              onClick={() => setPage(pageNumber + 1)}
            >
              次へ
            </button>
          </nav>
        )}
      </div>
    </section>
  );
}
