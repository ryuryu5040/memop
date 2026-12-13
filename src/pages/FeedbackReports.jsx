import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import AdminCreatorLink from "../components/AdminCreatorLink.jsx";
import ErrorMessage from "../components/ErrorMessage.jsx";
import Loading from "../components/Loading.jsx";
import { supabase } from "../lib/supabase.js";
import { loadAdminCreatorEmails } from "../lib/adminCreatorEmails.js";

const PAGE_SIZE = 50;
const REPORT_COLUMNS = "id, title, content, created_at, withdrawn";
const dateFormat = new Intl.DateTimeFormat("ja-JP", { dateStyle: "medium", timeStyle: "short" });

export default function FeedbackReports({ currentUserId, adminView = false, isAdmin, roleChecked }) {
  const [cursors, setCursors] = useState([]);
  const [result, setResult] = useState(null);
  const [requestVersion, setRequestVersion] = useState(0);
  const [pendingReportId, setPendingReportId] = useState(null);
  const [actionError, setActionError] = useState(null);
  const cursor = cursors.at(-1);
  const canRead = adminView ? roleChecked && isAdmin : Boolean(currentUserId);

  useEffect(() => {
    if (!canRead) return;
    const controller = new AbortController();

    async function loadReports() {
      let query = supabase.from("feedback_reports")
        .select(adminView ? `${REPORT_COLUMNS}, user_id, author_withdrawn` : REPORT_COLUMNS)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(PAGE_SIZE + 1);

      if (!adminView) query = query.eq("user_id", currentUserId);
      if (cursor) {
        const { created_at: date, id } = cursor;
        query = query.or(`created_at.lt.${date},and(created_at.eq.${date},id.lt.${id})`);
      }

      const { data, error } = await query.abortSignal(controller.signal);
      if (controller.signal.aborted) return;
      const reports = adminView && !error
        ? await loadAdminCreatorEmails(data ?? [], controller.signal)
        : { data, error };
      if (!controller.signal.aborted) setResult(reports);
    }

    loadReports();
    return () => controller.abort();
  }, [adminView, canRead, currentUserId, cursor, requestVersion]);

  if (adminView && !roleChecked) return <Loading />;
  if (!canRead) return <ErrorMessage message="管理者権限が必要です。" />;

  const reports = result?.data?.slice(0, PAGE_SIZE) ?? [];
  const hasNextPage = result?.data?.length > PAGE_SIZE;

  function reloadReports() {
    setResult(null);
    setRequestVersion((version) => version + 1);
  }

  async function changeReport(report) {
    if (pendingReportId) return;
    const action = adminView ? "削除" : report.withdrawn ? "取り下げの解除" : "取り下げ";
    const question = adminView
      ? `「${report.title}」を削除しますか？ 削除すると元に戻せません。`
      : report.withdrawn
        ? `「${report.title}」の取り下げを解除しますか？`
        : `「${report.title}」を取り下げますか？ 取り下げた後も報告内容は履歴に残ります。`;
    if (!window.confirm(question)) return;

    setPendingReportId(report.id);
    setActionError(null);
    try {
      const table = supabase.from("feedback_reports");
      const query = adminView
        ? table.delete()
        : table.update({ withdrawn: !report.withdrawn }).eq("user_id", currentUserId).eq("withdrawn", report.withdrawn);
      const { data, error } = await query.eq("id", report.id).select("id").maybeSingle();
      if (error) throw error;
      if (!data) setActionError("報告の状態が変わりました。一覧を確認してください。");
      if (adminView && reports.length === 1 && !hasNextPage && cursors.length > 0) {
        setCursors((previous) => previous.slice(0, -1));
      }
      reloadReports();
    } catch {
      setActionError(`${action}を確認できませんでした。時間をおいて、もう一度お試しください。`);
      reloadReports();
    } finally {
      setPendingReportId(null);
    }
  }

  function goToNextPage() {
    const { id, created_at } = reports.at(-1);
    setActionError(null);
    setResult(null);
    setCursors((previous) => [...previous, { id, created_at }]);
  }

  return (
    <div className="h-full overflow-auto px-4 py-6 sm:px-6">
      <section className="mx-auto w-full max-w-3xl" aria-labelledby="feedback-list-heading">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 id="feedback-list-heading" className="text-xl font-bold text-ink sm:text-2xl">
            {adminView ? "不具合報告一覧" : "自分の報告履歴"}
          </h1>
          {!adminView && <Link to="/feedback" className="btn">報告フォームへ</Link>}
        </div>
        {actionError && <p className="notice-error mt-4" role="alert">{actionError}</p>}
        <div className="mt-4" aria-busy={!result}>
          {!result ? <Loading /> : result.error ? (
            <div className="space-y-3">
              <ErrorMessage className="" message="報告を読み込めませんでした。" />
              <button type="button" className="btn" onClick={reloadReports}>再読み込み</button>
            </div>
          ) : reports.length === 0 ? (
            <p className="rounded-lg border border-line bg-surface px-4 py-6 text-center text-sm text-sub">報告はまだありません。</p>
          ) : (
            <ul className="space-y-3">
              {reports.map((report) => (
                <li key={report.id} className="rounded-lg border border-line bg-surface p-4">
                  <h2 className="font-bold wrap-anywhere text-ink">{report.title}</h2>
                  <time dateTime={report.created_at} className="mt-1 block text-xs text-sub">
                    {dateFormat.format(new Date(report.created_at))}
                  </time>
                  {adminView && (
                    <p className="mt-1 break-all text-xs text-sub">
                      投稿者　<AdminCreatorLink userId={report.user_id} email={report.creator_email} unknown={report.author_withdrawn ? "退会済み" : "投稿者不明"} />
                    </p>
                  )}
                  <p className="mt-3 text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap text-ink">{report.content}</p>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-medium text-sub">{report.withdrawn ? "取り下げ済み" : "送信済み"}</span>
                    <button
                      type="button"
                      className={adminView ? "btn btn-danger" : "btn"}
                      disabled={Boolean(pendingReportId)}
                      onClick={() => changeReport(report)}
                    >
                      {pendingReportId === report.id
                        ? "処理中…"
                        : adminView ? "削除する" : report.withdrawn ? "取り下げを解除する" : "取り下げる"}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
        {(cursors.length > 0 || hasNextPage) && (
          <nav aria-label="報告一覧のページ" className="mt-4 flex items-center justify-between gap-2">
            <button type="button" className="btn btn-sm" disabled={cursors.length === 0 || !result || Boolean(pendingReportId)} onClick={() => {
              setActionError(null);
              setResult(null);
              setCursors((previous) => previous.slice(0, -1));
            }}>前へ</button>
            <span className="text-sm text-sub">{cursors.length + 1} ページ</span>
            <button type="button" className="btn btn-sm" disabled={!hasNextPage || Boolean(pendingReportId)} onClick={goToNextPage}>次へ</button>
          </nav>
        )}
      </section>
    </div>
  );
}
