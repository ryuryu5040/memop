import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import {
  PIN_TAGS,
  PRICE_RANGES,
  formatPriceRange,
  getPinTagLabels,
  isPinPriceTagsColumnMissingError,
  matchesPriceFilter,
  matchesTagFilter,
  normalizeTags,
  pinDetailLabels,
  visibleFilterOptions,
} from "../src/lib/pinPriceTags.js";

// ---- 計算（画面側） ----

test("詳細情報（カテゴリ・予算・こだわり）で選んだものを，折りたたみ中の表示用に並べる", () => {
  assert.deepEqual(pinDetailLabels({}), []);
  assert.deepEqual(pinDetailLabels(null), []);
  assert.deepEqual(
    pinDetailLabels({ category: "food", subcategory: "ramen", price_range: "under_1000", tags: ["non_smoking", "private_room"] }),
    ["🍽️ 食事 › ラーメン", "〜1,000円", "個室あり", "禁煙"],
  );
  // 一覧にない値（定義を消したなど）は出さない
  assert.deepEqual(pinDetailLabels({ category: "unknown", price_range: "free", tags: ["unknown"] }), []);
});

test("予算を表示用の文字にする", () => {
  assert.equal(formatPriceRange("under_1000"), "〜1,000円");
  assert.equal(formatPriceRange("over_5000"), "5,000円〜");
  assert.equal(formatPriceRange(null), null);
  assert.equal(formatPriceRange("unknown"), null, "一覧にない値は出さない");
});

test("タグを一覧の順にそろえ，重複や一覧にない値を取り除く", () => {
  assert.deepEqual(normalizeTags(["takeout", "solo", "takeout", "unknown"]), ["solo", "takeout"]);
  assert.deepEqual(normalizeTags(null), []);
  assert.deepEqual(getPinTagLabels({ tags: ["cashless", "solo"] }), ["一人でもOK", "カード・電子マネー可"]);
  assert.deepEqual(getPinTagLabels({}), [], "列がない（SQL 未適用）");
});

test("予算の絞り込みは，選んだもののどれかに当てはまるピンだけを出す", () => {
  const cheap = { price_range: "under_1000" };
  const none = { price_range: null };
  assert.equal(matchesPriceFilter(cheap, new Set()), true, "何も選ばなければすべて");
  assert.equal(matchesPriceFilter(none, new Set()), true);
  assert.equal(matchesPriceFilter(cheap, new Set(["under_1000", "1000_3000"])), true);
  assert.equal(matchesPriceFilter(cheap, new Set(["3000_5000"])), false);
  assert.equal(matchesPriceFilter(none, new Set(["under_1000"])), false, "予算を選んでいる間は予算なしを出さない");
});

test("こだわりの絞り込みは，選んだものをすべて持つピンだけを出す", () => {
  const pin = { tags: ["solo", "takeout"] };
  assert.equal(matchesTagFilter(pin, new Set()), true);
  assert.equal(matchesTagFilter(pin, new Set(["solo"])), true);
  assert.equal(matchesTagFilter(pin, new Set(["solo", "takeout"])), true);
  assert.equal(matchesTagFilter(pin, new Set(["solo", "private_room"])), false);
  assert.equal(matchesTagFilter({}, new Set(["solo"])), false, "タグなし");
});

test("絞り込みには使われている値を出し，選んだままの値は使われなくなっても残す（解除できるように）", () => {
  const used = new Set(["1000_3000"]);
  assert.deepEqual(visibleFilterOptions(PRICE_RANGES, used, new Set()).map((p) => p.value), ["1000_3000"]);
  // 「〜1,000円」で絞り込み中に，そのピンの予算が変わって使われなくなった
  assert.deepEqual(
    visibleFilterOptions(PRICE_RANGES, used, new Set(["under_1000"])).map((p) => p.value),
    ["under_1000", "1000_3000"],
  );
});

test("SQL 未適用のエラーかどうかを見分ける", () => {
  assert.equal(isPinPriceTagsColumnMissingError({ code: "PGRST204", message: "Could not find the 'price_range' column of 'pins'" }), true);
  assert.equal(isPinPriceTagsColumnMissingError({ code: "42703", message: 'column "tags" does not exist' }), true);
  assert.equal(isPinPriceTagsColumnMissingError({ code: "23514", message: "check constraint" }), false);
  assert.equal(isPinPriceTagsColumnMissingError(null), false);
});

test("値は重複がなく，DB に保存する値として使える文字だけでできている", () => {
  for (const list of [PRICE_RANGES, PIN_TAGS]) {
    const values = list.map((item) => item.value);
    assert.equal(new Set(values).size, values.length);
    for (const value of values) assert.match(value, /^[a-z0-9_]+$/);
  }
});

// ---- DB ----

const db = new PGlite();
const sql = (path) => readFile(new URL(path, import.meta.url), "utf8");

before(async () => {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create table public.pins (id serial primary key, title text not null default '', kind text not null default 'pin');
    -- 本番と同じく，ログインした人と管理用の役割はピンを読み書きできる（どの行かは RLS で決まる）
    grant select, insert, update on table public.pins to authenticated, service_role;
    grant usage on sequence public.pins_id_seq to authenticated, service_role;
    insert into public.pins(title) values ('既存のピン');
  `);
  await db.exec(await sql("../supabase/migrations/20261130000000_pin_price_tags.sql"));
});
after(() => db.close());

async function canSave(priceRange, tags, kind = "pin") {
  try {
    await db.query("insert into public.pins(kind, price_range, tags) values ($1, $2, $3)", [kind, priceRange, tags]);
    return true;
  } catch (error) {
    if (error.code === "23514") return false; // check 制約違反
    throw error;
  }
}

/** 指定した役割で SQL を実行する（check 制約が呼ぶ関数の実行権限も確かめるため） */
async function asRole(role, query, params) {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${role}`);
    return tx.query(query, params);
  });
}

test("ログインした人と管理用の役割で，予算・タグ付きのピンを保存・更新できる", async () => {
  for (const role of ["authenticated", "service_role"]) {
    const { rows } = await asRole(role,
      "insert into public.pins(title, price_range, tags) values ($1, 'under_1000', array['solo']) returning id",
      [`${role}のピン`]);
    await asRole(role, "update public.pins set tags = array['solo', 'takeout'] where id = $1", [rows[0].id]);
    await asRole(role, "update public.pins set title = 'タグに触れない更新' where id = $1", [rows[0].id]);
  }
});

test("既存のピンは予算なし・タグなしのまま残る", async () => {
  const { rows } = await db.query("select price_range, tags from public.pins where title = '既存のピン'");
  assert.deepEqual(rows[0], { price_range: null, tags: [] });
});

test("アプリの一覧にある予算とタグは，すべて保存できる", async () => {
  for (const price of PRICE_RANGES) assert.equal(await canSave(price.value, []), true, price.value);
  assert.equal(await canSave(null, PIN_TAGS.map((tag) => tag.value)), true, "タグをすべて");
  assert.equal(await canSave(null, []), true, "どちらもなし");
});

test("一覧にない値・重複したタグ・ボタンのピンへの予算やタグは保存できない", async () => {
  assert.equal(await canSave("cheap", []), false, "一覧にない予算");
  assert.equal(await canSave(null, ["unknown"]), false, "一覧にないタグ");
  assert.equal(await canSave(null, ["solo", "solo"]), false, "重複したタグ");
  assert.equal(await canSave("under_1000", [], "button"), false, "ボタンに予算");
  assert.equal(await canSave(null, ["solo"], "button"), false, "ボタンにタグ");
  assert.equal(await canSave(null, [], "button"), true, "ボタンは予算・タグなしなら保存できる");
});
