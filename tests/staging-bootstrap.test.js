import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("空DBの初期化SQLが完走し、公開・共有・管理者の権限を適用する", async (t) => {
  const db = new PGlite();
  try {
    // Supabaseが提供する領域だけを代用し、アプリ構造は初期化SQLそのものから作る。
    await db.exec(`
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE ROLE service_role BYPASSRLS;
      CREATE SCHEMA auth;
      CREATE SCHEMA storage;
      CREATE SCHEMA extensions;
      CREATE FUNCTION public.rls_auto_enable() RETURNS void LANGUAGE plpgsql AS $$ BEGIN NULL; END; $$;
      CREATE TABLE auth.users (
        id uuid PRIMARY KEY, email text, created_at timestamptz DEFAULT now(), banned_until timestamptz
      );
      CREATE TABLE auth.sessions (user_id uuid REFERENCES auth.users);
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
    const source = await readFile(new URL("../docs/sql/initialize-staging.sql", import.meta.url), "utf8");
    // RealtimeのpublicationはSupabase上で検証する。PGliteにはレプリケーションがない。
    const bootstrap = source.replace(/-- BEGIN REALTIME[\s\S]*?-- END REALTIME/, "");
    await db.exec(bootstrap);
    const count = async (sql) => Number((await db.query(sql)).rows[0].count);
    assert.equal(await count("SELECT count(*) FROM pg_tables WHERE schemaname IN ('public', 'private')"), 12);
    assert.equal(await count("SELECT count(*) FROM pg_tables WHERE schemaname IN ('public', 'private') AND NOT rowsecurity"), 0);
    assert.equal(await count("SELECT count(*) FROM pg_policies WHERE schemaname IN ('public', 'private', 'storage')"), 33);
    assert.equal((await db.query("SELECT enforced FROM private.map_share_settings")).rows[0].enforced, true);
    assert.equal((await db.query("SELECT has_function_privilege('anon', 'public.rls_auto_enable()', 'EXECUTE') AS allowed")).rows[0].allowed, false);
    assert.equal((await db.query("SELECT has_function_privilege('authenticated', 'public.rls_auto_enable()', 'EXECUTE') AS allowed")).rows[0].allowed, false);
    assert.equal((await db.query("SELECT has_table_privilege('anon', 'public.maps', 'TRUNCATE') AS allowed")).rows[0].allowed, false);
    const bucket = (await db.query("SELECT * FROM storage.buckets")).rows[0];
    assert.equal(bucket.public, false);
    assert.equal(Number(bucket.file_size_limit), 10485760);

    const owner = "00000000-0000-4000-8000-000000000001";
    const visitor = "00000000-0000-4000-8000-000000000002";
    const admin = "00000000-0000-4000-8000-000000000003";
    const publicMap = "10000000-0000-4000-8000-000000000001";
    const unlistedMap = "10000000-0000-4000-8000-000000000002";
    const privateMap = "10000000-0000-4000-8000-000000000003";
    await db.exec(`
      INSERT INTO auth.users (id, email) VALUES
        ('${owner}', 'owner@example.invalid'),
        ('${visitor}', 'visitor@example.invalid'),
        ('${admin}', 'admin@example.invalid');
      INSERT INTO public.map_administrators VALUES ('${admin}');
      INSERT INTO storage.objects (bucket_id, name, owner_id) VALUES
        ('map-images', 'public.png', '${owner}'),
        ('map-images', 'unlisted.png', '${owner}'),
        ('map-images', 'private.png', '${owner}');
      INSERT INTO public.maps (id, title, image_url, user_id, visibility) VALUES
        ('${publicMap}', 'public', 'https://example.invalid/storage/v1/object/public/map-images/public.png', '${owner}', 'public'),
        ('${unlistedMap}', 'unlisted', 'https://example.invalid/storage/v1/object/public/map-images/unlisted.png', '${owner}', 'unlisted'),
        ('${privateMap}', 'private', 'https://example.invalid/storage/v1/object/public/map-images/private.png', '${owner}', 'private');
    `);
    const token = (await db.query("SELECT token FROM private.map_share_tokens WHERE map_id = $1", [unlistedMap])).rows[0].token;
    await db.exec("SET ROLE anon");
    assert.equal(await count("SELECT count(*) FROM public.maps"), 1);
    assert.equal(await count("SELECT count(*) FROM storage.objects"), 1);
    await assert.rejects(db.query("SELECT * FROM private.map_share_tokens"), /permission denied/);
    await assert.rejects(db.query("SELECT public.admin_list_users(0, 50)"), /permission denied/);
    await db.query("SELECT set_config('request.headers', $1, false)", [JSON.stringify({
      "x-map-share-id": unlistedMap, "x-map-share-token": token,
    })]);
    assert.equal(await count("SELECT count(*) FROM public.maps"), 2);
    assert.equal(await count("SELECT count(*) FROM storage.objects"), 2);

    await db.exec("RESET ROLE; SET ROLE authenticated");
    await db.query("SELECT set_config('request.headers', '{}', false)");
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [visitor]);
    assert.equal(await count("SELECT count(*) FROM public.maps"), 1);
    await assert.rejects(db.query("SELECT * FROM public.admin_list_users(0, 50)"), /map_admin_required/);
    await assert.rejects(db.query(
      "INSERT INTO public.pins (map_id, x, y, title, user_id) VALUES ($1, 0.5, 0.5, 'blocked', $2)",
      [privateMap, visitor],
    ), /row-level security/);
    assert.equal((await db.query("SELECT public.accept_map_share_link($1, $2) AS accepted", [unlistedMap, token])).rows[0].accepted, true);
    assert.equal(await count("SELECT count(*) FROM public.maps"), 2);
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [owner]);
    assert.equal(await count("SELECT count(*) FROM public.maps"), 3);
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [admin]);
    assert.equal(await count("SELECT count(*) FROM public.maps"), 3);
    assert.equal((await db.query("SELECT * FROM public.admin_list_users(0, 50)")).rows.length, 3);

    await db.exec("RESET ROLE");
    await assert.rejects(db.exec(bootstrap), /空のプロジェクト/);
    await db.exec("ROLLBACK");
    assert.equal(await count("SELECT count(*) FROM public.maps"), 3);

    await t.test("ユーザー情報の追加列を管理者だけが両方の一覧で取得できる", async () => {
      for (const migration of [
        "20261129072449_user_display_names.sql",
        "20261129073903_admin_user_display_names.sql",
      ]) {
        await db.exec(await readFile(new URL(`../supabase/migrations/${migration}`, import.meta.url), "utf8"));
      }
      await db.query("insert into public.user_display_names(user_id, display_name) values ($1, 'めもっぷの名前')", [owner]);
      await db.query(`
        insert into auth.identities(user_id, provider, identity_data)
        values
          ($1, 'github', '{"user_name":"sample-github"}'::jsonb),
          ($1, 'google', '{"name":"Sample Google"}'::jsonb),
          ($2, 'google', '{"name":" ","full_name":"Google Only"}'::jsonb)
      `, [owner, visitor]);

      await db.exec("set role anon");
      await assert.rejects(db.query("select * from public.admin_list_users(0, 51)"), { code: "42501" });
      await assert.rejects(db.query("select * from public.admin_list_users_at_user($1, 50)", [owner]), { code: "42501" });

      await db.exec("reset role; set role authenticated");
      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [visitor]);
      await assert.rejects(db.query("select * from public.admin_list_users(0, 51)"), /map_admin_required/);
      await assert.rejects(db.query("select * from public.admin_list_users_at_user($1, 50)", [owner]), /map_admin_required/);

      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [admin]);
      const { rows } = await db.query("select * from public.admin_list_users(0, 51)");
      assert.deepEqual(rows.find((row) => row.user_id === owner), {
        user_id: owner,
        email: "owner@example.invalid",
        is_admin: false,
        github_username: "sample-github",
        display_name: "めもっぷの名前",
        google_display_name: "Sample Google",
      });
      assert.equal(rows.find((row) => row.user_id === visitor).google_display_name, "Google Only");
      assert.equal(rows.find((row) => row.user_id === admin).google_display_name, null);
      assert.equal(rows.find((row) => row.user_id === visitor).display_name, null);
      const { rows: linkedRows } = await db.query("select * from public.admin_list_users_at_user($1, 1)", [visitor]);
      assert.deepEqual(linkedRows, rows.slice(1, 3).map((row) => ({ page_number: 1, ...row })));
      await assert.rejects(db.query("select * from public.admin_list_users(0, 52)"), { code: "22023" });
      await assert.rejects(db.query("select * from public.admin_list_users_at_user($1, 51)", [owner]), { code: "22023" });
      await db.exec("reset role");
    });

    await t.test("作成制限の設定・解除を管理者に限定し、4種類の作成をDBで止める", async () => {
      await db.exec(await readFile(new URL("../supabase/migrations/20261129074753_user_creation_restrictions.sql", import.meta.url), "utf8"));
      const setActor = (id) => db.query("select set_config('request.jwt.claim.sub', $1, false)", [id]);
      const setRestriction = (id, restricted) => db.query("select public.admin_set_creation_restriction($1, $2)", [id, restricted]);

      await db.exec("set role authenticated");
      await setActor(owner);
      const { rows: [oldPin] } = await db.query(
        "insert into public.pins(map_id, user_id, title, x, y) values ($1, $2, '既存のピン', .5, .5) returning id",
        [publicMap, owner],
      );
      const { rows: [oldFolder] } = await db.query(
        "insert into public.folders(user_id, name) values ($1, '既存のフォルダ') returning id", [owner],
      );
      await db.query("insert into public.pin_comments(pin_id, user_id, content) values ($1, $2, '既存コメント')", [oldPin.id, owner]);
      await assert.rejects(setRestriction(visitor, true), /map_admin_required/);
      await assert.rejects(db.query("delete from public.user_creation_restrictions where user_id = $1", [owner]), { code: "42501" });

      await setActor(admin);
      await assert.rejects(setRestriction(admin, true), /creation_restriction_target_is_admin/);
      await setRestriction(owner, true);
      await setRestriction(owner, true);
      assert.deepEqual((await db.query("select user_id from public.user_creation_restrictions")).rows, [{ user_id: owner }]);
      await assert.rejects(db.query("select public.admin_set_map_admin($1, true)", [owner]), /cannot_promote_creation_restricted_user/);
      await db.query("insert into public.folders(user_id, name) values ($1, '管理者フォルダ')", [admin]);

      await setActor(visitor);
      assert.deepEqual((await db.query("select user_id from public.user_creation_restrictions")).rows, []);
      await db.query("insert into public.folders(user_id, name) values ($1, '別の利用者のフォルダ')", [visitor]);
      await setActor(owner);
      assert.deepEqual((await db.query("select user_id from public.user_creation_restrictions")).rows, [{ user_id: owner }]);
      await assert.rejects(setRestriction(owner, false), /map_admin_required/);
      const createRequests = [
        ["insert into public.maps(user_id, title, image_url, visibility) values ($1, '新しいマップ', 'new.png', 'public')", [owner]],
        ["insert into public.pins(map_id, user_id, title, x, y) values ($1, $2, '新しいピン', .5, .5)", [publicMap, owner]],
        ["insert into public.pin_comments(pin_id, user_id, content) values ($1, $2, '新しいコメント')", [oldPin.id, owner]],
        ["insert into public.folders(user_id, name) values ($1, '新しいフォルダ')", [owner]],
      ];
      for (const [query, params] of createRequests) {
        await assert.rejects(db.query(query, params), { code: "42501", message: "content_creation_restricted" });
      }

      assert.equal((await db.query("select id from public.maps where id = $1", [publicMap])).rows.length, 1);
      const { rows: [updatedMap] } = await db.query(`
        insert into public.maps(id, user_id, title, image_url, visibility)
        select id, user_id, '既存マップを更新', image_url, visibility from public.maps where id = $1
        on conflict (id) do update set title = excluded.title returning title
      `, [publicMap]);
      assert.equal(updatedMap.title, "既存マップを更新");
      assert.equal((await db.query("update public.pins set title = '既存ピンを更新' where id = $1 returning id", [oldPin.id])).rows.length, 1);
      assert.equal((await db.query("delete from public.folders where id = $1 returning id", [oldFolder.id])).rows.length, 1);
      assert.equal((await db.query("select content from public.pin_comments where pin_id = $1", [oldPin.id])).rows[0].content, "既存コメント");

      await setActor(admin);
      await setRestriction(owner, false);
      await setRestriction(owner, false);
      await setActor(owner);
      for (const [query, params] of createRequests) await db.query(query, params);
      await setActor(admin);
      await db.query("select public.admin_set_map_admin($1, true)", [owner]);
      await assert.rejects(setRestriction(owner, true), /creation_restriction_target_is_admin/);

      await db.exec("reset role; set role anon");
      await assert.rejects(db.query("select * from public.user_creation_restrictions"), { code: "42501" });
      await assert.rejects(setRestriction(visitor, true), { code: "42501" });
      await db.exec("reset role");
    });

    await t.test("アカウント停止が既存のセッションからの編集・削除を拒否し、解除で元に戻る", async () => {
      const setActor = (id) => db.query("select set_config('request.jwt.claim.sub', $1, false)", [id]);
      const setRestriction = (id, restricted) => db.query("select public.admin_set_creation_restriction($1, $2)", [id, restricted]);

      for (const migration of [
        "20261129000000_pin_ratings.sql",
        "20261201000000_pin_marks.sql",
        "20261202000000_feedback_reports.sql",
      ]) {
        await db.exec(await readFile(new URL(`../supabase/migrations/${migration}`, import.meta.url), "utf8"));
      }
      await db.query("insert into auth.sessions(user_id) values ($1), ($2)", [visitor, admin]);
      await db.exec("set role authenticated");
      await setActor(visitor);
      const { rows: [pin] } = await db.query(
        "insert into public.pins(map_id, user_id, title, x, y) values ($1, $2, '停止前のピン', .5, .5) returning id",
        [publicMap, visitor],
      );
      await setActor(admin);
      await setRestriction(visitor, true);
      await db.exec("reset role");

      // 旧バージョンで設定した制限も停止に移行する。
      await db.exec(await readFile(new URL("../supabase/migrations/20261202065835_account_suspensions.sql", import.meta.url), "utf8"));
      assert.equal((await db.query("select banned_until > now() as banned from auth.users where id = $1", [visitor])).rows[0].banned, true);
      assert.deepEqual((await db.query("select user_id from auth.sessions")).rows, [{ user_id: admin }]);
      await db.exec("set role authenticated");
      await setActor(visitor);
      assert.equal((await db.query("select id from public.pins where id = $1", [pin.id])).rows.length, 0);
      assert.equal((await db.query("update public.pins set title = '停止後の編集' where id = $1 returning id", [pin.id])).rows.length, 0);
      assert.equal((await db.query("delete from public.pins where id = $1 returning id", [pin.id])).rows.length, 0);
      await assert.rejects(db.query("insert into public.folders(user_id, name) values ($1, '停止後の作成')", [visitor]), { code: "42501" });
      await assert.rejects(db.query("select public.accept_map_share_link($1, $2)", [unlistedMap, token]), { code: "42501" });

      await db.exec("reset role; set role anon");
      await setActor("");
      assert.equal((await db.query("select id from public.pins where id = $1", [pin.id])).rows.length, 1);

      await db.exec("reset role; set role authenticated");
      await setActor(admin);
      assert.equal((await db.query("update public.pins set title = '管理者の編集' where id = $1 returning title", [pin.id])).rows[0].title, "管理者の編集");
      await setRestriction(visitor, false);
      await db.exec("reset role");
      assert.equal((await db.query("select banned_until from auth.users where id = $1", [visitor])).rows[0].banned_until, null);

      // 新しい停止と解除も、Auth 側で設定済みの期限を復元する。
      await db.query("update auth.users set banned_until = now() + interval '1 day' where id = $1", [visitor]);
      const prior = (await db.query("select banned_until from auth.users where id = $1", [visitor])).rows[0].banned_until;
      await db.exec("set role authenticated");
      await setRestriction(visitor, true);
      await setRestriction(visitor, true);
      await setRestriction(visitor, false);
      await db.exec("reset role");
      assert.deepEqual((await db.query("select banned_until from auth.users where id = $1", [visitor])).rows[0].banned_until, prior);
      await db.query("update auth.users set banned_until = null where id = $1", [visitor]);

      await db.exec("set role authenticated");
      await setActor(visitor);
      assert.equal((await db.query("update public.pins set title = '解除後の編集' where id = $1 returning title", [pin.id])).rows[0].title, "解除後の編集");
      await db.exec("reset role");
    });

    await t.test("使い方は全員が閲覧でき、管理者だけが最新の版を更新できる", async () => {
      await db.exec(await readFile(new URL("../supabase/migrations/20261202075429_editable_how_to_use.sql", import.meta.url), "utf8"));
      const readGuide = () => db.query("select content, revision from public.how_to_use_guide where id");
      const saveGuide = (title, revision) => db.query(
        "update public.how_to_use_guide set content = jsonb_build_object('title', $1::text), revision = $2 + 1 where id and revision = $2 returning revision",
        [title, revision],
      );

      await db.exec("set role anon");
      assert.deepEqual((await readGuide()).rows, [{ content: {}, revision: 0 }]);
      await assert.rejects(saveGuide("未ログインの編集", 0), { code: "42501" });

      await db.exec("reset role; set role authenticated");
      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [visitor]);
      assert.deepEqual((await saveGuide("一般利用者の編集", 0)).rows, []);

      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [admin]);
      await assert.rejects(db.query("update public.how_to_use_guide set content = '{\"title\": 5}' where id"), { code: "23514" });
      assert.deepEqual((await saveGuide("更新した使い方", 0)).rows, [{ revision: 1 }]);
      assert.deepEqual((await saveGuide("古い画面からの編集", 0)).rows, []);

      await db.exec("reset role; set role anon");
      assert.deepEqual((await readGuide()).rows, [{ content: { title: "更新した使い方" }, revision: 1 }]);
      await db.exec("reset role");
    });
  } finally {
    await db.close();
  }
});

