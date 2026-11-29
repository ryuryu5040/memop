/**
 * ピンの予算とこだわりタグ．どちらも「お店の情報」で，選ばなくてよい．
 *
 * 予算は1つだけ選ぶ（ランチ・ディナーで分けない）．こだわりタグは複数選べる．
 * マップ移動のボタンは場所ではないので，どちらも持たない．
 *
 * 保存できる値は supabase/migrations/20261130000000_pin_price_tags.sql の check 制約と同じにする．
 * value は DB に保存する値なので，一度使い始めたら変えない（表示名の label は変えてよい）．
 */
import { formatPinCategory } from "./pinCategories.js";
export const PRICE_RANGES = [
  { value: "under_1000", label: "〜1,000円" },
  { value: "1000_3000", label: "1,000〜3,000円" },
  { value: "3000_5000", label: "3,000〜5,000円" },
  { value: "over_5000", label: "5,000円〜" },
];

export const PIN_TAGS = [
  { value: "solo", label: "一人でもOK" },
  { value: "takeout", label: "テイクアウト" },
  { value: "large_group", label: "大人数OK" },
  { value: "private_room", label: "個室あり" },
  { value: "non_smoking", label: "禁煙" },
  { value: "cashless", label: "カード・電子マネー可" },
];

const PRICE_LABELS = new Map(PRICE_RANGES.map((price) => [price.value, price.label]));
const TAG_ORDER = PIN_TAGS.map((tag) => tag.value);
const TAG_LABELS = new Map(PIN_TAGS.map((tag) => [tag.value, tag.label]));

/** 予算を「〜1,000円」のような文字にする．未設定や一覧にない値なら null */
export function formatPriceRange(value) {
  return PRICE_LABELS.get(value) ?? null;
}

/**
 * ピン作成画面の「詳細情報」（カテゴリ・予算・こだわり）で選んだものを，表示用の文字の一覧にする．
 * 折りたたんでいる間に何を選んだかを見せるのと，編集時に最初から開くかどうか（1つでもあれば開く）に使う．
 */
export function pinDetailLabels(pin) {
  return [formatPinCategory(pin), formatPriceRange(pin?.price_range), ...getPinTagLabels(pin)].filter(Boolean);
}

/** タグを一覧の順にそろえ，重複や一覧にない値を取り除く */
export function normalizeTags(values) {
  const selected = new Set(values ?? []);
  return TAG_ORDER.filter((value) => selected.has(value));
}

/** ピンのタグの表示名の一覧（一覧の順） */
export function getPinTagLabels(pin) {
  return normalizeTags(pin?.tags).map((value) => TAG_LABELS.get(value));
}

/** 予算の絞り込み．選んだもの（selected）のどれかに当てはまれば表示．何も選んでいなければすべて表示 */
export function matchesPriceFilter(pin, selected) {
  return selected.size === 0 || selected.has(pin?.price_range);
}

/** こだわりの絞り込み．選んだもの（required）をすべて持つピンだけ表示 */
export function matchesTagFilter(pin, required) {
  if (required.size === 0) return true;
  const tags = new Set(pin?.tags ?? []);
  return [...required].every((tag) => tags.has(tag));
}

/**
 * 絞り込みに出す選択肢．このマップで使われているもの（usedValues）に加えて，選んだまま（selected）のものも残す．
 * 絞り込み中にそのピンが編集・削除されて使われなくなっても，ボタンが消えて解除できなくなるのを防ぐ．
 */
export function visibleFilterOptions(options, usedValues, selected) {
  return options.filter((option) => usedValues.has(option.value) || selected.has(option.value));
}

export const PIN_PRICE_TAGS_UNAVAILABLE_MESSAGE =
  "予算・こだわりの保存は現在利用できません。どちらも外すと保存できます。運営担当者にお問い合わせください。";

/** Supabase に price_range・tags 列がまだ無い（SQL 未適用の）ときのエラーか */
export function isPinPriceTagsColumnMissingError(error) {
  return Boolean(error)
    && (error.code === "PGRST204" || error.code === "42703")
    && /\b(price_range|tags)\b/.test(String(error.message ?? ""));
}
