/**
 * ピンの「行ってみたい」「行った」と，そのランキング．
 *
 * ログインした人は，ピンごとに「行ってみたい」「行った」を別々にオン・オフできる（両方押してもよい）．
 * 「誰が押したか」は本人以外に見せないので，画面に届くのはピンごとの人数だけ
 * （pins.want_count・pins.been_count．DB のトリガーが数え直す）．
 * 押した記録そのもの（pin_marks）は，本人の分しか読めない．
 *
 * 保存できる種類は supabase/migrations/20261201000000_pin_marks.sql の check 制約と同じにする．
 */
export const MARK_KINDS = {
  want: { label: "行ってみたい", icon: "heart" },
  been: { label: "行った", icon: "check" },
};

/** ランキングに出す件数 */
export const RANKING_LIMIT = 20;

/** ピンの人数．列がない（SQL 未適用）ときは 0 */
export function markCount(pin, kind) {
  return Number(pin?.[`${kind}_count`] ?? 0);
}

/** 「行ってみたい 8」のような文字 */
export function formatMarkCount(pin, kind) {
  return `${MARK_KINDS[kind].label} ${markCount(pin, kind)}`;
}

/**
 * DB が決めた順のまま上位を表示する．同票はもう一方の人数，タイトル，ID の順で決める．
 */
export function fetchRankedPins(client, { kind, priceRange, category, signal }) {
  const other = kind === "want" ? "been" : "want";
  let query = client
    .from("pins")
    .select("id, title, map_id, kind, category, price_range, want_count, been_count")
    .neq("kind", "button")
    .gt(`${kind}_count`, 0)
    .order(`${kind}_count`, { ascending: false })
    .order(`${other}_count`, { ascending: false })
    .order("title", { ascending: true })
    .order("id", { ascending: true })
    .limit(RANKING_LIMIT)
    .abortSignal(signal);
  if (priceRange) query = query.eq("price_range", priceRange);
  if (category) query = query.eq("category", category);
  return query;
}

/**
 * 自分の「行ってみたい」「行った」を押す（on: true）・取り消す（on: false）．client は supabase．
 * すでに押されていた（主キーの重複）・すでに消えていたときも，望んだ状態になっているので成功とみなす．
 * 戻り値は { ok, error }．権限がない（見られないピンなど）ときは ok: false．
 */
export async function toggleMyMark(client, { pinId, userId, kind, on }) {
  const table = client.from("pin_marks");
  const { error } = on
    ? await table.insert({ pin_id: pinId, user_id: userId, kind }).select("pin_id")
    : await table.delete().eq("pin_id", pinId).eq("user_id", userId).eq("kind", kind).select("pin_id");
  if (error && !(on && error.code === "23505")) return { ok: false, error };
  return { ok: true, error: null };
}

export const PIN_MARK_UNAVAILABLE_MESSAGE =
  "「行ってみたい」「行った」は現在利用できません。運営担当者にお問い合わせください。";

/** Supabase にまだ人数の列・記録の表がない（SQL 未適用の）ときのエラーか */
export function isPinMarkUnavailableError(error) {
  return Boolean(error)
    && ["PGRST204", "PGRST205", "42703", "42P01"].includes(error.code)
    && /\b(want_count|been_count|pin_marks)\b/.test(String(error.message ?? ""));
}
