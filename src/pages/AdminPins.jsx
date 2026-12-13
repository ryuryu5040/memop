import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import AutoGrowTextarea from "../components/AutoGrowTextarea.jsx";
import ErrorMessage from "../components/ErrorMessage.jsx";
import Loading from "../components/Loading.jsx";
import { getMapVisibilityLabel } from "../lib/mapVisibility.js";
import { getPinEmoji } from "../lib/pinTypes.js";
import { supabase } from "../lib/supabase.js";

const PAGE_SIZE = 50;
const MAP_PAGE_SIZE = 200;
const pinDate = new Intl.DateTimeFormat("ja-JP", { dateStyle: "medium", timeStyle: "short" });
const SAVE_FAILURE = "ピンの変更を保存できませんでした。入力内容を控え、最新の一覧を確認してください。";
const DELETE_FAILURE = "ピンの削除結果を確認できませんでした。最新の一覧を確認してください。";

function PinEditor({ pin, saving, error, onSave, onCancel }) {
  const [title, setTitle] = useState(pin.title ?? "");
  const [content, setContent] = useState(pin.content ?? "");
  const edits = { title: title.trim() };
  if (pin.kind !== "button") edits.content = content.trim();
  const changed = edits.title !== pin.title || ("content" in edits && edits.content !== (pin.content ?? ""));

  return (
    <form className="mt-3 space-y-3" onSubmit={(event) => {
      event.preventDefault();
      if (!saving && changed && edits.title) onSave(edits);
    }}>
      <label className="block text-sm text-ink">
        {pin.kind === "button" ? "ボタンの名前" : "タイトル"}
        <input
          className="field mt-1" value={title} maxLength={100} required disabled={saving}
          onChange={(event) => setTitle(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && event.nativeEvent.isComposing) event.preventDefault();
          }}
        />
      </label>
      {pin.kind !== "button" && (
        <label className="block text-sm text-ink">
          本文
          <AutoGrowTextarea
            className="field mt-1 max-h-40" value={content} maxLength={500} disabled={saving}
            onChange={(event) => setContent(event.target.value)}
          />
        </label>
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-primary btn-sm" disabled={saving || !changed || !edits.title}>
          {saving ? "保存中…" : "保存"}
        </button>
        <button type="button" className="btn btn-quiet btn-sm" disabled={saving} onClick={onCancel}>キャンセル</button>
      </div>
    </form>
  );
}

export default function AdminPins({ active, refreshRole }) {
  const [mapId, setMapId] = useState("");
  const [mapOptions, setMapOptions] = useState(null);
  const [page, setPage] = useState(0);
  const [listVersion, setListVersion] = useState(0);
  const [result, setResult] = useState(null);
  const [editingPin, setEditingPin] = useState(null);
  const [pendingAction, setPendingAction] = useState(null);
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    if (!active) return;

    const controller = new AbortController();
    async function loadMaps() {
      const maps = [];
      for (let start = 0; !controller.signal.aborted; start += MAP_PAGE_SIZE) {
        const { data, error } = await supabase
          .from("maps")
          .select("id, title, visibility, is_public")
          .order("title")
          .order("id")
          .range(start, start + MAP_PAGE_SIZE - 1)
          .abortSignal(controller.signal);

        if (controller.signal.aborted) return;
        if (error) {
          if (error.code === "42501") refreshRole();
          setMapOptions({ data: [], error });
          return;
        }
        maps.push(...data);
        if (data.length < MAP_PAGE_SIZE) {
          setMapOptions({ data: maps, error: null });
          return;
        }
      }
    }

    loadMaps();
    return () => controller.abort();
  }, [active, refreshRole]);

  useEffect(() => {
    if (!active || editingPin) return;

    const controller = new AbortController();
    async function loadPins() {
      const start = page * PAGE_SIZE;
      let query = supabase
        .from("pins")
        .select("id, map_id, title, content, pin_type, kind, created_at, map:maps!pins_map_id_fkey!inner(title, visibility, is_public)");
      if (mapId) query = query.eq("map_id", mapId);
      const { data, error } = await query
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(start, start + PAGE_SIZE)
        .abortSignal(controller.signal);

      if (controller.signal.aborted) return;
      if (error?.code === "42501") refreshRole();
      if (!error && data?.length === 0 && page > 0) {
        setPage(page - 1);
        return;
      }
      setResult({ page, mapId, listVersion, data, error });
    }

    loadPins();
    return () => controller.abort();
  }, [active, editingPin, page, mapId, listVersion, refreshRole]);

  const pageReady = result?.page === page && result.mapId === mapId && result.listVersion === listVersion;
  const pins = pageReady ? result.data?.slice(0, PAGE_SIZE) ?? [] : [];
  const hasNextPage = pageReady && result.data?.length > PAGE_SIZE;
  const controlsDisabled = editingPin !== null || pendingAction !== null;

  async function savePin(edits) {
    if (!editingPin || pendingAction) return;
    const pin = editingPin;
    setPendingAction({ id: pin.id, type: "save" });
    setFeedback(null);
    try {
      let query = supabase.from("pins").update(edits).eq("id", pin.id).eq("title", pin.title).eq("kind", pin.kind);
      if ("content" in edits) query = pin.content === null ? query.is("content", null) : query.eq("content", pin.content);
      const { data, error } = await query.select("id, title, content").maybeSingle();
      if (error?.code === "42501") refreshRole();
      if (error || !data) {
        setFeedback({ error: SAVE_FAILURE });
        return;
      }

      setEditingPin(null);
      setFeedback({ message: "ピンを保存しました。" });
      setListVersion((version) => version + 1);
    } catch {
      setFeedback({ error: SAVE_FAILURE });
    } finally {
      setPendingAction(null);
    }
  }

  async function deletePin(pin) {
    if (controlsDisabled || !window.confirm(`「${pin.title || "無題のピン"}」を削除しますか？ このピンへのコメントも削除されます。`)) return;

    setPendingAction({ id: pin.id, type: "delete" });
    setFeedback(null);
    try {
      const { data, error } = await supabase.from("pins").delete().eq("id", pin.id).select("id").maybeSingle();
      if (error?.code === "42501") refreshRole();
      setFeedback(error || !data
        ? { error: DELETE_FAILURE }
        : { message: "ピンを削除しました。" });
    } catch {
      setFeedback({ error: DELETE_FAILURE });
    } finally {
      setListVersion((version) => version + 1);
      setPendingAction(null);
    }
  }

  return (
    <section aria-label="ピン一覧">
      <div className="mb-4 max-w-sm">
        <label htmlFor="admin-pins-map-filter" className="block text-sm text-ink">マップで絞り込み</label>
        <select
          id="admin-pins-map-filter"
          className="field mt-1"
          value={mapId}
          disabled={controlsDisabled || !mapOptions || Boolean(mapOptions.error)}
          onChange={(event) => {
            setMapId(event.target.value);
            setPage(0);
            setFeedback(null);
          }}
        >
          <option value="">すべてのマップ</option>
          {mapId && !mapOptions?.data.some((map) => map.id === mapId) && <option value={mapId}>選択中のマップ</option>}
          {mapOptions?.data.map((map) => (
            <option key={map.id} value={map.id}>{map.title || "無題のマップ"}（{getMapVisibilityLabel(map)}）</option>
          ))}
        </select>
      </div>
      {mapOptions?.error && <ErrorMessage message="絞り込むマップを取得できませんでした。" />}
      {!editingPin && feedback?.error && <ErrorMessage message={feedback.error} />}
      {feedback?.message && <p role="status" className="mb-3 text-sm text-sub">{feedback.message}</p>}
      {!pageReady ? (
        <Loading />
      ) : result.error ? (
        <ErrorMessage message="ピン一覧を取得できませんでした。" />
      ) : pins.length === 0 ? (
        <p className="text-sm text-sub">ピンはありません。</p>
      ) : (
        <ul className="space-y-2">
          {pins.map((pin) => (
            <li key={pin.id} className="rounded-lg border border-line bg-surface px-4 py-3">
              <Link
                to={`/maps/${encodeURIComponent(pin.map_id)}?${new URLSearchParams({ pin: pin.id })}`}
                className="block rounded-sm hover:text-accent-strong"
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
              {editingPin?.id === pin.id ? (
                <PinEditor
                  pin={editingPin}
                  saving={pendingAction?.type === "save"}
                  error={feedback?.error}
                  onSave={savePin}
                  onCancel={() => {
                    setEditingPin(null);
                    setFeedback(null);
                  }}
                />
              ) : (
                <div className="mt-2 flex justify-end gap-2">
                  <button
                    type="button" className="btn btn-sm" disabled={controlsDisabled}
                    aria-label={`${pin.title || "無題のピン"}を編集`}
                    onClick={() => {
                      setEditingPin(pin);
                      setFeedback(null);
                    }}
                  >
                    編集
                  </button>
                  <button
                    type="button" className="btn btn-sm" disabled={controlsDisabled}
                    aria-label={`${pin.title || "無題のピン"}を削除`}
                    onClick={() => deletePin(pin)}
                  >
                    {pendingAction?.id === pin.id && pendingAction.type === "delete" ? "削除中…" : "削除"}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {(page > 0 || hasNextPage) && (
        <nav aria-label="ピン一覧のページ" className="mt-4 flex items-center gap-3">
          <button type="button" className="btn btn-sm" disabled={!pageReady || page === 0 || controlsDisabled} onClick={() => setPage(page - 1)}>
            前へ
          </button>
          <span className="text-sm text-sub">{page + 1} ページ</span>
          <button type="button" className="btn btn-sm" disabled={!hasNextPage || controlsDisabled} onClick={() => setPage(page + 1)}>
            次へ
          </button>
        </nav>
      )}
    </section>
  );
}
