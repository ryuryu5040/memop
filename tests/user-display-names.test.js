import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { getGithubUsername } from "../src/lib/displayName.js";

test("投稿者名は連携済みの GitHub ユーザー名に限る", () => {
  const google = { provider: "google", identity_data: { name: "Sample Google Name" } };
  const github = { provider: "github", identity_data: { user_name: "sample-github", name: "Sample Github Name" } };
  const userMetadata = { user_name: "from-profile", preferred_username: "profile-name", name: "Sample Google Name" };
  assert.equal(getGithubUsername({ identities: [google], user_metadata: userMetadata }), null);
  assert.equal(getGithubUsername({ user_metadata: userMetadata }), null);
  assert.equal(getGithubUsername({ identities: [google, github], user_metadata: userMetadata }), "sample-github");
  assert.equal(getGithubUsername({ identities: [{ provider: "github", identity_data: {
    user_name: " ", preferred_username: " second-handle ",
  } }] }), "second-handle");
  assert.equal(getGithubUsername({ identities: [{ provider: "github", identity_data: { name: "Sample Github Name" } }] }), null);
});

const db = new PGlite();
const owner = "00000000-0000-4000-8000-000000000001";
const sharedAuthor = "00000000-0000-4000-8000-000000000002";
const privateAuthor = "00000000-0000-4000-8000-000000000003";
const viewer = "00000000-0000-4000-8000-000000000004";
const sharedMap = "10000000-0000-4000-8000-000000000002";
const sql = (path) => readFile(new URL(path, import.meta.url), "utf8");
const saveName = `
  insert into public.user_display_names(user_id, display_name) values ($1, $2)
  on conflict (user_id) do update set display_name = excluded.display_name
  returning display_name
`;

async function asUser(id, query, params = [], share = null) {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${id ? "authenticated" : "anon"}`);
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [id ?? ""]);
    await tx.query("select set_config('request.headers', $1, true)", [JSON.stringify({
      "x-map-share-scope": "1",
      ...(share ? { "x-map-share-id": sharedMap, "x-map-share-token": share } : {}),
    })]);
    return tx.query(query, params);
  });
}

before(async () => {
  await db.exec(await sql("./fixtures/map-access-schema.sql"));
  await db.query("insert into auth.users(id) values ($1), ($2), ($3), ($4)", [owner, sharedAuthor, privateAuthor, viewer]);
  await db.exec(await sql("../docs/sql/20261124082657_map_share_scope_prepare.sql"));
  await db.exec("update private.map_share_settings set enforced = true");
  await db.exec(await sql("../supabase/migrations/20261124085317_public_map_visibility.sql"));
  const maps = [
    ["10000000-0000-4000-8000-000000000001", "public", owner, "公開コメント"],
    [sharedMap, "unlisted", sharedAuthor, "共有コメント"],
    ["10000000-0000-4000-8000-000000000003", "private", privateAuthor, "非公開コメント"],
  ];
  for (const [mapId, visibility, author, comment] of maps) {
    await db.query("insert into maps(id, user_id, title, image_url, visibility) values ($1, $2, $3, 'map.png', $4)", [mapId, owner, comment, visibility]);
    const { rows: [pin] } = await db.query("insert into pins(map_id, user_id) values ($1, $2) returning id", [mapId, owner]);
    await db.query("insert into pin_comments(pin_id, user_id, content, creator_username) values ($1, $2, $3, 'old-github-name')", [pin.id, author, comment]);
  }
  await db.exec(await sql("../supabase/migrations/20261129072449_user_display_names.sql"));
  await asUser(owner, saveName, [owner, "公開の投稿者"]);
  await asUser(sharedAuthor, saveName, [sharedAuthor, "共有の投稿者"]);
  await asUser(privateAuthor, saveName, [privateAuthor, "非公開の投稿者"]);
});
after(() => db.close());

test("本人が名前を登録・変更でき、保存した名前を読み直せる", async () => {
  await asUser(viewer, saveName, [viewer, "最初の名前"]);
  await asUser(viewer, saveName, [viewer, "変更後の名前 🍜"]);
  const { rows } = await asUser(viewer, "select display_name from public.user_display_names where user_id = $1", [viewer]);
  assert.deepEqual(rows, [{ display_name: "変更後の名前 🍜" }]);
});

test("名前の変更はマップ・ピン・既存コメントの作成者情報を変えない", async () => {
  await asUser(owner, saveName, [owner, "変更後の公開名"]);
  const { rows } = await db.query(`
    select m.user_id as map_author, p.user_id as pin_author, c.user_id as comment_author, c.creator_username
    from public.pin_comments c join public.pins p on p.id = c.pin_id join public.maps m on m.id = p.map_id
    where c.content = '公開コメント'
  `);
  assert.deepEqual(rows, [{
    map_author: owner, pin_author: owner, comment_author: owner, creator_username: "old-github-name",
  }]);
  assert.deepEqual(
    (await asUser(null, "select display_name from public.user_display_names where user_id = $1", [owner])).rows,
    [{ display_name: "変更後の公開名" }],
  );
});

test("ASCII・全角・Unicode の空白だけの名前と40文字を超える名前はDBでも拒否される", async () => {
  for (const invalid of ["", "\t ", "　", "\u00a0\ufeff", "🍜".repeat(41)]) {
    await assert.rejects(asUser(owner, saveName, [owner, invalid]), { code: "23514" });
  }
});

test("他人の名前の更新と登録、未ログインの登録が拒否される", async () => {
  const { rows } = await asUser(viewer,
    "update public.user_display_names set display_name = '別の名前' where user_id = $1 returning display_name", [owner]);
  assert.deepEqual(rows, []);
  await assert.rejects(asUser(viewer, saveName, [owner, "別の名前"]), { code: "42501" });
  await assert.rejects(asUser(null, saveName, [owner, "別の名前"]), { code: "42501" });
});

test("他の人の名前は、その人のコメントを閲覧できる場合だけ読める", async () => {
  const names = "select user_id from public.user_display_names where user_id <> $1 order by user_id";
  for (const reader of [null, viewer]) {
    assert.deepEqual((await asUser(reader, names, [viewer])).rows, [{ user_id: owner }]);
  }
  const { rows: [share] } = await asUser(owner, "select public.get_map_share_token($1) as token", [sharedMap]);
  assert.ok(share.token);
  assert.deepEqual((await asUser(null, names, [viewer], share.token)).rows, [
    { user_id: owner }, { user_id: sharedAuthor },
  ]);
  assert.deepEqual((await asUser(privateAuthor, names, [viewer])).rows, [
    { user_id: owner }, { user_id: privateAuthor },
  ]);
});
