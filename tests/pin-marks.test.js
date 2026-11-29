import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { createClient } from "@supabase/supabase-js";
import {
  MARK_KINDS,
  RANKING_LIMIT,
  fetchRankedPins,
  formatMarkCount,
  isPinMarkUnavailableError,
  markCount,
  toggleMyMark,
} from "../src/lib/pinMarks.js";

// ---- 計算（画面側） ----

test("人数を読み，表示用の文字にする", () => {
  assert.equal(markCount({ want_count: 8 }, "want"), 8);
  assert.equal(markCount({ been_count: "3" }, "been"), 3, "API から文字で届いても数える");
  assert.equal(markCount({}, "want"), 0, "列がない（SQL 未適用）");
  assert.equal(formatMarkCount({ want_count: 8 }, "want"), "行ってみたい 8");
  assert.equal(formatMarkCount({ been_count: 0 }, "been"), "行った 0");
  assert.deepEqual(Object.keys(MARK_KINDS), ["want", "been"]);
  assert.equal(RANKING_LIMIT, 20);
});

test("ランキングはDBで並びと上位20件を決め，結果の順序を保つ", async () => {
  const pins = [
    { id: "a", title: "た", want_count: 5, been_count: 1 },
    { id: "b", title: "ア", want_count: 5, been_count: 1 },
  ];
  const requests = [];
  const client = createClient("https://fixture.example", "fixture-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (url) => {
        requests.push(new URL(url).searchParams);
        return Response.json(pins);
      },
    },
  });
  const { signal } = new AbortController();
  const { data, error } = await fetchRankedPins(client, { kind: "want", priceRange: "under_1000", category: "food", signal });
  assert.equal(error, null);
  assert.deepEqual(data, pins);
  assert.equal(requests[0].get("order"), "want_count.desc,been_count.desc,title.asc,id.asc");
  assert.equal(requests[0].get("limit"), String(RANKING_LIMIT));
  assert.equal(requests[0].get("want_count"), "gt.0");
  assert.equal(requests[0].get("kind"), "neq.button");
  assert.equal(requests[0].get("price_range"), "eq.under_1000");
  assert.equal(requests[0].get("category"), "eq.food");

  await fetchRankedPins(client, { kind: "been", signal });
  assert.equal(requests[1].get("order"), "been_count.desc,want_count.desc,title.asc,id.asc");
  assert.equal(requests[1].get("been_count"), "gt.0");
  assert.equal(requests[1].has("price_range"), false);
  assert.equal(requests[1].has("category"), false);
});

/** supabase.from("pin_marks") の代わり．呼ばれた操作を記録し，用意した結果を順に返す */
function fakeMarksClient(results) {
  const calls = [];
  const client = {
    from() {
      const ops = [];
      calls.push(ops);
      const builder = {
        insert: (row) => { ops.push(["insert", row]); return builder; },
        delete: () => { ops.push(["delete"]); return builder; },
        eq: (column, value) => { ops.push(["eq", column, value]); return builder; },
        select: () => Promise.resolve(results.shift()),
      };
      return builder;
    },
  };
  return { client, calls };
}

test("押すと追加，もう一度押すと削除する．すでに押されていた・消えていたときも成功とみなす", async () => {
  const on = fakeMarksClient([{ data: [{ pin_id: "p" }], error: null }]);
  assert.equal((await toggleMyMark(on.client, { pinId: "p", userId: "u", kind: "want", on: true })).ok, true);
  assert.deepEqual(on.calls[0][0], ["insert", { pin_id: "p", user_id: "u", kind: "want" }]);

  const duplicate = fakeMarksClient([{ data: null, error: { code: "23505", message: "duplicate key" } }]);
  assert.equal((await toggleMyMark(duplicate.client, { pinId: "p", userId: "u", kind: "want", on: true })).ok, true);

  const off = fakeMarksClient([{ data: [], error: null }]);
  assert.equal((await toggleMyMark(off.client, { pinId: "p", userId: "u", kind: "been", on: false })).ok, true);
  assert.deepEqual(off.calls[0].slice(0, 4), [["delete"], ["eq", "pin_id", "p"], ["eq", "user_id", "u"], ["eq", "kind", "been"]]);

  const blocked = fakeMarksClient([{ data: null, error: { code: "42501", message: "new row violates row-level security policy" } }]);
  const result = await toggleMyMark(blocked.client, { pinId: "p", userId: "u", kind: "want", on: true });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "42501");
});

test("SQL 未適用のエラーかどうかを見分ける", () => {
  assert.equal(isPinMarkUnavailableError({ code: "42P01", message: 'relation "public.pin_marks" does not exist' }), true);
  assert.equal(isPinMarkUnavailableError({ code: "42703", message: 'column pins.want_count does not exist' }), true);
  assert.equal(isPinMarkUnavailableError({ code: "42501", message: "permission denied" }), false);
  assert.equal(isPinMarkUnavailableError(null), false);
});

// ---- DB ----

const db = new PGlite();
const sql = (path) => readFile(new URL(path, import.meta.url), "utf8");
const owner = "00000000-0000-4000-8000-000000000001";
const userA = "00000000-0000-4000-8000-000000000002";
const userB = "00000000-0000-4000-8000-000000000003";
const publicMap = "10000000-0000-4000-8000-000000000001";
const privateMap = "10000000-0000-4000-8000-000000000002";
const pin = "20000000-0000-4000-8000-000000000001";
const buttonPin = "20000000-0000-4000-8000-000000000002";
const privatePin = "20000000-0000-4000-8000-000000000003";

before(async () => {
  // Supabase が用意する領域だけを代用する（tests/tile-maps.test.js と同じ）．
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth;
    CREATE SCHEMA storage;
    CREATE SCHEMA extensions;
    CREATE FUNCTION public.rls_auto_enable() RETURNS void LANGUAGE plpgsql AS $$ BEGIN NULL; END; $$;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, created_at timestamptz DEFAULT now());
    CREATE TABLE auth.identities (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid REFERENCES auth.users,
      provider text, identity_data jsonb, created_at timestamptz DEFAULT now()
    );
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;
    CREATE TABLE storage.buckets (
      id text PRIMARY KEY, name text NOT NULL, public boolean,
      file_size_limit bigint, allowed_mime_types text[]
    );
    CREATE TABLE storage.objects (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text REFERENCES storage.buckets,
      name text, owner_id text
    );
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    GRANT USAGE ON SCHEMA auth, storage TO anon, authenticated;
    GRANT SELECT, INSERT ON storage.objects TO anon, authenticated;
  `);
  const bootstrap = (await sql("../docs/sql/initialize-staging.sql"))
    .replace(/-- BEGIN REALTIME[\s\S]*?-- END REALTIME/, "");
  await db.exec(bootstrap);
  await db.query("insert into auth.users(id) values ($1), ($2), ($3)", [owner, userA, userB]);
  for (const file of ["20261127000000_tile_maps", "20261128000000_address_pins", "20261129000000_pin_ratings", "20261130000000_pin_price_tags"]) {
    await db.exec(await sql(`../supabase/migrations/${file}.sql`));
  }
  for (const [id, title, visibility] of [[publicMap, "グルメ", "public"], [privateMap, "自分用", "private"]]) {
    await db.query("insert into public.maps(id, title, image_url, user_id, visibility) values ($1, $2, $3, $4, $5)",
      [id, title, `${title}.png`, owner, visibility]);
  }
  for (const [id, mapId, kind, title] of [[pin, publicMap, "pin", "ラーメン"], [buttonPin, publicMap, "button", "移動"], [privatePin, privateMap, "pin", "秘密の店"]]) {
    await db.query("insert into public.pins(id, map_id, x, y, title, kind, user_id) values ($1, $2, 0.5, 0.5, $3, $4, $5)",
      [id, mapId, title, kind, owner]);
  }
  await db.exec(await sql("../supabase/migrations/20261201000000_pin_marks.sql"));
});
after(() => db.close());

/** ログインした人（userId が null なら未ログイン）として SQL を実行する（RLS を通す） */
async function asUser(userId, query, params = []) {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${userId ? "authenticated" : "anon"}`);
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [userId ?? ""]);
    return tx.query(query, params);
  });
}

async function errorCode(promise) {
  try {
    await promise;
    return null;
  } catch (error) {
    return error.code;
  }
}

const mark = (userId, pinId, kind) =>
  asUser(userId, "insert into public.pin_marks(pin_id, user_id, kind) values ($1, $2, $3)", [pinId, userId, kind]);
const counts = async (pinId) => {
  const { rows } = await db.query("select want_count, been_count from public.pins where id = $1", [pinId]);
  return { want: Number(rows[0].want_count), been: Number(rows[0].been_count) };
};

test("既存のピンの人数は 0 から始まる", async () => {
  assert.deepEqual(await counts(pin), { want: 0, been: 0 });
});

test("行ってみたい・行ったを別々に押せて，押す・取り消すで人数が変わる", async () => {
  await mark(userA, pin, "want");
  await mark(userA, pin, "been");
  await mark(userB, pin, "want");
  assert.deepEqual(await counts(pin), { want: 2, been: 1 });
  await asUser(userB, "delete from public.pin_marks where pin_id = $1 and user_id = $2 and kind = 'want'", [pin, userB]);
  assert.deepEqual(await counts(pin), { want: 1, been: 1 });
});

test("同じ種類を2回押せず，決められた種類以外は保存できない", async () => {
  assert.equal(await errorCode(mark(userA, pin, "want")), "23505");
  assert.equal(await errorCode(mark(userB, pin, "like")), "23514");
});

test("自分の記録しか読めず，未ログインでは表を読めない", async () => {
  const own = await asUser(userA, "select kind from public.pin_marks order by kind");
  assert.deepEqual(own.rows.map((row) => row.kind), ["been", "want"]);
  const other = await asUser(userB, "select kind from public.pin_marks where user_id = $1", [userA]);
  assert.equal(other.rows.length, 0);
  assert.equal(await errorCode(asUser(null, "select kind from public.pin_marks")), "42501");
});

test("ほかの人の分・未ログイン・ボタンのピン・見られないマップには押せない", async () => {
  const forOther = asUser(userB, "insert into public.pin_marks(pin_id, user_id, kind) values ($1, $2, 'been')", [pin, userA]);
  assert.equal(await errorCode(forOther), "42501", "ほかの人の分");
  assert.equal(await errorCode(asUser(null, "insert into public.pin_marks(pin_id, user_id, kind) values ($1, $2, 'been')", [pin, userA])), "42501", "未ログイン");
  assert.equal(await errorCode(mark(userB, buttonPin, "want")), "42501", "ボタンのピン");
  assert.equal(await errorCode(mark(userB, privatePin, "want")), "42501", "他人の非公開マップ");
});

test("ピンの投稿者でも人数を直接書き換えられず，新しいピンは 0 から始まる", async () => {
  await asUser(owner, "update public.pins set want_count = 99, been_count = 99, title = '名前を変更' where id = $1", [pin]);
  assert.deepEqual(await counts(pin), { want: 1, been: 1 });
  const { rows } = await asUser(owner,
    "insert into public.pins(map_id, x, y, title, user_id, want_count, been_count) values ($1, 0.2, 0.2, '新しいピン', $2, 50, 50) returning want_count, been_count",
    [publicMap, owner]);
  assert.deepEqual({ want: Number(rows[0].want_count), been: Number(rows[0].been_count) }, { want: 0, been: 0 });
});

test("ランキングの読み込みには，見られないマップのピンが出ない", async () => {
  // 作成者自身が自分の非公開マップのピンに押しておく
  await mark(owner, privatePin, "want");
  const ranking = "select id from public.pins where want_count > 0 order by want_count desc";
  assert.deepEqual((await asUser(userB, ranking)).rows.map((row) => row.id), [pin], "ほかの人には公開マップのピンだけ");
  assert.deepEqual((await asUser(owner, ranking)).rows.map((row) => row.id).sort(), [pin, privatePin].sort(), "作成者には自分の非公開マップのピンも");
});

test("評価の集計と人数の集計が同じピンでぶつからない", async () => {
  await db.query("update public.maps set rating_enabled = true where id = $1", [publicMap]);
  await asUser(userB, "insert into public.pin_ratings(pin_id, user_id, rating) values ($1, $2, 4.0)", [pin, userB]);
  await mark(userB, pin, "been");
  const { rows } = await db.query("select rating_sum, rating_count, want_count, been_count from public.pins where id = $1", [pin]);
  assert.deepEqual(rows[0].rating_count, 1);
  assert.deepEqual({ want: rows[0].want_count, been: rows[0].been_count }, { want: 1, been: 2 });
});
