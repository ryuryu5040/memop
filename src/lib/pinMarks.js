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
 * ランキングの順に並べる．人数が 0 のピンは出さない．
 * 同じ人数なら，もう一方の人数が多い順（「行った人も多い店」を上に），それも同じならタイトル順．
 */
export function rankPins(pins, kind) {
  const other = kind === "want" ? "been" : "want";
  return pins
    .filter((pin) => pin.kind !== "button" && markCount(pin, kind) > 0)
    .toSorted((a, b) =>
      markCount(b, kind) - markCount(a, kind)
      || markCount(b, other) - markCount(a, other)
      || String(a.title ?? "").localeCompare(String(b.title ?? ""), "ja"));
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
