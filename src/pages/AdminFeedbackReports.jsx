import { useEffect, useState } from "react";
import AdminCreatorLink from "../components/AdminCreatorLink.jsx";
import ErrorMessage from "../components/ErrorMessage.jsx";
import Loading from "../components/Loading.jsx";
import { supabase } from "../lib/supabase.js";
import { loadAdminCreatorEmails } from "../lib/adminCreatorEmails.js";

const PAGE_SIZE = 50;
const dateFormat = new Intl.DateTimeFormat("ja-JP", { dateStyle: "medium", timeStyle: "short" });

export default function AdminFeedbackReports({ isAdmin, roleChecked }) {
  const [cursors, setCursors] = useState([]);
  const [result, setResult] = useState(null);
  const [requestVersion, setRequestVersion] = useState(0);
  const cursor = cursors.at(-1);

  useEffect(() => {
    if (!roleChecked || !isAdmin) return;
    const controller = new AbortController();

    async function loadReports() {
      let query = supabase.from("feedback_reports")
        .select("id, title, content, created_at, user_id, author_withdrawn")
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(PAGE_SIZE + 1);

      if (cursor) {
        const { created_at: date, id } = cursor;
        query = query.or(`created_at.lt.${date},and(created_at.eq.${date},id.lt.${id})`);
      }

      const { data, error } = await query.abortSignal(controller.signal);
      if (controller.signal.aborted) return;
      const reports = error ? { data, error } : await loadAdminCreatorEmails(data ?? [], controller.signal);
      if (!controller.signal.aborted) setResult(reports);
    }

    loadReports();
    return () => controller.abort();
  }, [cursor, isAdmin, roleChecked, requestVersion]);

  if (!roleChecked) return <Loading />;
  if (!isAdmin) return <ErrorMessage message="管理者権限が必要です。" />;

  const reports = result?.data?.slice(0, PAGE_SIZE) ?? [];
  const hasNextPage = result?.data?.length > PAGE_SIZE;

  function goToNextPage() {
    const { id, created_at } = reports.at(-1);
    setResult(null);
    setCursors((previous) => [...previous, { id, created_at }]);
  }

  return (
    <div className="h-full overflow-auto px-4 py-6 sm:px-6">
      <section className="mx-auto w-full max-w-3xl" aria-labelledby="admin-feedback-heading">
        <h1 id="admin-feedback-heading" className="text-xl font-bold text-ink sm:text-2xl">不具合報告一覧</h1>
        <div className="mt-4" aria-busy={!result}>
          {!result ? <Loading /> : result.error ? (
            <div className="space-y-3">
              <ErrorMessage className="" message="報告を読み込めませんでした。" />
              <button type="button" className="btn" onClick={() => {
                setResult(null);
                setRequestVersion((version) => version + 1);
              }}>再読み込み</button>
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
                  <p className="mt-1 break-all text-xs text-sub">
                    投稿者　<AdminCreatorLink userId={report.user_id} email={report.creator_email} unknown={report.author_withdrawn ? "退会済み" : "投稿者不明"} />
                  </p>
                  <p className="mt-3 text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap text-ink">{report.content}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
        {(cursors.length > 0 || hasNextPage) && (
          <nav aria-label="報告一覧のページ" className="mt-4 flex items-center justify-between gap-2">
            <button type="button" className="btn btn-sm" disabled={cursors.length === 0 || !result} onClick={() => {
              setResult(null);
              setCursors((previous) => previous.slice(0, -1));
            }}>前へ</button>
            <span className="text-sm text-sub">{cursors.length + 1} ページ</span>
            <button type="button" className="btn btn-sm" disabled={!hasNextPage} onClick={goToNextPage}>次へ</button>
          </nav>
        )}
      </section>
    </div>
  );
}
