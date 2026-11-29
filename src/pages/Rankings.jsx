import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../lib/supabase.js";
import AuthButton from "../components/AuthButton.jsx";
import Icon from "../components/Icon.jsx";
import Loading from "../components/Loading.jsx";
import { PIN_CATEGORIES } from "../lib/pinCategories.js";
import { PRICE_RANGES, formatPriceRange } from "../lib/pinPriceTags.js";
import { MARK_KINDS, RANKING_LIMIT, isPinMarkUnavailableError, markCount, rankPins } from "../lib/pinMarks.js";

/**
 * 「行ってみたい」「行った」のランキング（全体）．
 *
 * 自分が見られるすべてのマップのピンを，人数の多い順に上位 20 件まで並べる．
 * どのピンを見られるかは pins の RLS（公開範囲）がそのまま決めるので，見られないマップのピンは出ない．
 * 未ログインの人には見せず，ログインを案内する．
 * 開いたとき（タブや絞り込みを変えたとき）の人数で並べる．
 */
export default function Rankings({ currentUser, authChecked }) {
  const [kind, setKind] = useState("want");
  const [priceRange, setPriceRange] = useState(null);
  const [category, setCategory] = useState(null);
  const [result, setResult] = useState({ key: null, pins: [], mapTitles: new Map(), error: "" });
  const key = JSON.stringify([kind, priceRange, category]);
  const loading = Boolean(currentUser) && result.key !== key;
  // ログイン情報の定期更新（同じ人のまま）では読み直さないよう，人の ID だけを見る
  const userId = currentUser?.id;

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    const other = kind === "want" ? "been" : "want";
    (async () => {
      let query = supabase
        .from("pins")
        .select("id, title, map_id, kind, category, price_range, want_count, been_count")
        // あとからマップ移動のボタンに変えたピンは，人数が残っていても出さない
        .neq("kind", "button")
        .gt(`${kind}_count`, 0)
        .order(`${kind}_count`, { ascending: false })
        .order(`${other}_count`, { ascending: false })
        .order("title")
        .limit(RANKING_LIMIT)
        .abortSignal(controller.signal);
      if (priceRange) query = query.eq("price_range", priceRange);
      if (category) query = query.eq("category", category);
      const { data: pins, error: pinsError } = await query;
      if (controller.signal.aborted) return;
      if (pinsError) {
        console.error("ランキングの読み込みに失敗", pinsError);
        setResult({ key, pins: [], mapTitles: new Map(), error: isPinMarkUnavailableError(pinsError)
          ? "ランキングは現在利用できません。運営担当者にお問い合わせください。"
          : "ランキングを読み込めませんでした。時間をおいて、もう一度お試しください。" });
        return;
      }

      // どのマップのピンかを出すため，マップの名前をまとめて読む
      const mapIds = [...new Set(pins.map((pin) => pin.map_id))];
      const mapTitles = new Map();
      if (mapIds.length > 0) {
        const { data: maps } = await supabase.from("maps").select("id, title").in("id", mapIds).abortSignal(controller.signal);
        if (controller.signal.aborted) return;
        for (const map of maps ?? []) mapTitles.set(map.id, map.title);
      }
      setResult({ key, pins: rankPins(pins, kind), mapTitles, error: "" });
    })();
    return () => controller.abort();
  }, [userId, key, kind, priceRange, category]);

  if (!authChecked) return <Loading />;

  if (!currentUser) {
    return (
      <div className="h-full overflow-auto px-4 py-10 sm:py-16">
        <section className="mx-auto w-full max-w-sm" aria-labelledby="rankings-login">
          <h1 id="rankings-login" className="text-xl font-bold text-ink">
            ランキングを見るにはログインしてください
          </h1>
          <div className="mt-6">
            <AuthButton centered />
          </div>
        </section>
      </div>
    );
  }

  const chip = (selected) => `min-h-10 shrink-0 whitespace-nowrap rounded-full border px-3 text-sm transition ${selected
    ? "border-accent bg-accent-soft font-bold text-accent-strong"
    : "border-line bg-surface text-ink hover:bg-ink/5"}`;

  return (
    <div className="h-full overflow-auto">
      <div className="mx-auto w-full max-w-2xl px-4 py-6 sm:px-6">
        <h1 className="text-xl font-bold text-ink sm:text-2xl">ランキング</h1>
        <p className="mt-1 text-sm text-sub">見られるマップのピンを、人数の多い順に{RANKING_LIMIT}件まで表示します。</p>

        {/* 行ってみたい／行った（スマホでも押しやすいよう，幅いっぱいの2つのタブ） */}
        <div role="tablist" aria-label="ランキングの種類" className="mt-4 grid grid-cols-2 gap-2">
          {Object.entries(MARK_KINDS).map(([value, { label, icon }]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={kind === value}
              onClick={() => setKind(value)}
              className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border text-sm transition ${kind === value
                ? "border-accent bg-accent-soft font-bold text-accent-strong"
                : "border-line bg-surface text-ink hover:bg-ink/5"}`}
            >
              <Icon name={icon} className="size-4" />
              {label}
            </button>
          ))}
        </div>

        {/* 絞り込み．スマホでは折り返さずに横へスクロールさせる */}
        <div className="mt-4 space-y-2">
          <div>
            <p id="rankings-price" className="text-xs font-bold text-sub">予算</p>
            <div role="group" aria-labelledby="rankings-price" className="-mx-4 mt-1.5 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
              <button type="button" aria-pressed={priceRange === null} onClick={() => setPriceRange(null)} className={chip(priceRange === null)}>すべて</button>
              {PRICE_RANGES.map((price) => (
                <button key={price.value} type="button" aria-pressed={priceRange === price.value} onClick={() => setPriceRange(price.value)} className={chip(priceRange === price.value)}>
                  {price.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p id="rankings-category" className="text-xs font-bold text-sub">カテゴリ</p>
            <div role="group" aria-labelledby="rankings-category" className="-mx-4 mt-1.5 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
              <button type="button" aria-pressed={category === null} onClick={() => setCategory(null)} className={chip(category === null)}>すべて</button>
              {PIN_CATEGORIES.map((option) => (
                <button key={option.value} type="button" aria-pressed={category === option.value} onClick={() => setCategory(option.value)} className={chip(category === option.value)}>
                  {option.emoji} {option.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 一覧 */}
        <div className="mt-5" aria-live="polite">
          {loading ? (
            <Loading />
          ) : result.error ? (
            <p role="alert" className="notice-error">{result.error}</p>
          ) : result.pins.length === 0 ? (
            <p className="rounded-lg border border-line bg-surface px-4 py-6 text-center text-sm text-sub">
              まだ「{MARK_KINDS[kind].label}」が押されたピンはありません。
            </p>
          ) : (
            <ol className="space-y-2">
              {result.pins.map((pin, index) => (
                <li key={pin.id}>
                  <Link
                    to={`/maps/${pin.map_id}?pin=${pin.id}`}
                    className="flex min-h-14 items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2.5 transition hover:bg-ink/5"
                  >
                    <span className={`grid size-8 shrink-0 place-items-center rounded-full text-sm font-bold ${index < 3 ? "bg-accent text-white" : "bg-paper text-sub"}`}>
                      {index + 1}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-bold text-ink">{pin.title}</span>
                      <span className="block truncate text-xs text-sub">
                        {[result.mapTitles.get(pin.map_id), formatPriceRange(pin.price_range)].filter(Boolean).join("・")}
                      </span>
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 text-sm font-bold text-accent-strong">
                      <Icon name={MARK_KINDS[kind].icon} className="size-4" />
                      {markCount(pin, kind)}人
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </div>
  );
}
