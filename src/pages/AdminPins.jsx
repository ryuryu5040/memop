import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import ErrorMessage from "../components/ErrorMessage.jsx";
import Loading from "../components/Loading.jsx";
import { getMapVisibilityLabel } from "../lib/mapVisibility.js";
import { getPinEmoji } from "../lib/pinTypes.js";
import { supabase } from "../lib/supabase.js";

const PAGE_SIZE = 50;
const pinDate = new Intl.DateTimeFormat("ja-JP", { dateStyle: "medium", timeStyle: "short" });

export default function AdminPins() {
  const [page, setPage] = useState(0);
  const [result, setResult] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    async function loadPins() {
      const start = page * PAGE_SIZE;
      const { data, error } = await supabase
        .from("pins")
        .select("id, map_id, title, content, pin_type, kind, created_at, map:maps!pins_map_id_fkey!inner(title, visibility, is_public)")
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(start, start + PAGE_SIZE)
        .abortSignal(controller.signal);

      if (controller.signal.aborted) return;
      if (!error && data?.length === 0 && page > 0) {
        setPage(page - 1);
        return;
      }
      setResult({ page, data, error });
    }

    loadPins();
    return () => controller.abort();
  }, [page]);

  const pageReady = result?.page === page;
  const pins = pageReady ? result.data?.slice(0, PAGE_SIZE) ?? [] : [];
  const hasNextPage = pageReady && result.data?.length > PAGE_SIZE;

  return (
    <section aria-label="ピン一覧">
      {!pageReady ? (
        <Loading />
      ) : result.error ? (
        <ErrorMessage message="ピン一覧を取得できませんでした。" />
      ) : pins.length === 0 ? (
        <p className="text-sm text-sub">ピンはありません。</p>
      ) : (
        <ul className="space-y-2">
          {pins.map((pin) => (
            <li key={pin.id}>
              <Link
                to={`/maps/${encodeURIComponent(pin.map_id)}?${new URLSearchParams({ pin: pin.id })}`}
                className="block rounded-lg border border-line bg-surface px-4 py-3 hover:border-line-strong hover:bg-paper"
              >
                <p className="flex items-start gap-2 break-words font-semibold text-ink">
                  <span aria-hidden="true" className="shrink-0">{pin.kind === "button" ? "🚪" : getPinEmoji(pin.pin_type)}</span>
                  <span className="min-w-0">{pin.title || "無題のピン"}</span>
                </p>
                {pin.content && <p className="mt-1 line-clamp-2 whitespace-pre-wrap break-words text-sm text-sub">{pin.content}</p>}
                <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-sub">
                  <span className="min-w-0 break-words">{pin.map.title || "無題のマップ"}</span>
                  <span className="tag">{getMapVisibilityLabel(pin.map)}</span>
                  {pin.created_at && <time dateTime={pin.created_at}>{pinDate.format(new Date(pin.created_at))}</time>}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {(page > 0 || hasNextPage) && (
        <nav aria-label="ピン一覧のページ" className="mt-4 flex items-center gap-3">
          <button type="button" className="btn btn-sm" disabled={!pageReady || page === 0} onClick={() => setPage(page - 1)}>
            前へ
          </button>
          <span className="text-sm text-sub">{page + 1} ページ</span>
          <button type="button" className="btn btn-sm" disabled={!hasNextPage} onClick={() => setPage(page + 1)}>
            次へ
          </button>
        </nav>
      )}
    </section>
  );
}
