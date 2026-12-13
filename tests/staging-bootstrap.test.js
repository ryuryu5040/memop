import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { TERMS_VERSION } from "../src/lib/terms.js";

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
      CREATE TABLE auth.sessions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid REFERENCES auth.users ON DELETE CASCADE,
        not_after timestamptz
      );
      CREATE TABLE auth.identities (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid REFERENCES auth.users ON DELETE CASCADE,
        provider text, identity_data jsonb, created_at timestamptz DEFAULT now()
      );
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
      $$;
      CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
        SELECT coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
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

      await db.exec(await readFile(new URL("../supabase/migrations/20261209032431_how_to_use_section_editor.sql", import.meta.url), "utf8"));
      const readSections = () => db.query("select content, revision, hidden_sections, custom_sections from public.how_to_use_guide where id");
      const saveSections = (sections, revision) => db.query(
        `update public.how_to_use_guide
         set custom_sections = $1::jsonb, hidden_sections = array['create-map-guide'], revision = $2 + 1
         where id and revision = $2 returning revision`,
        [JSON.stringify(sections), revision],
      );
      const customSections = [{ id: 1, title: "追加した項目", body: "利用者向けの案内です。" }];
      await db.exec("set role anon");
      assert.deepEqual((await readSections()).rows, [
        { content: { title: "更新した使い方" }, revision: 1, hidden_sections: [], custom_sections: [] },
      ]);
      await assert.rejects(saveSections(customSections, 1), { code: "42501" });
      await db.exec("reset role; set role authenticated");
      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [visitor]);
      assert.deepEqual((await saveSections(customSections, 1)).rows, []);
      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [admin]);
      await assert.rejects(saveSections([{ id: 1, title: "本文のない項目" }], 1), { code: "23514" });
      assert.deepEqual((await saveSections(customSections, 1)).rows, [{ revision: 2 }]);
      assert.deepEqual((await saveSections([], 1)).rows, []);
      await db.exec("reset role; set role anon");
      assert.deepEqual((await readSections()).rows, [
        { content: { title: "更新した使い方" }, revision: 2, hidden_sections: ["create-map-guide"], custom_sections: customSections },
      ]);
      await db.exec("reset role");

      await db.exec(`update public.how_to_use_guide
        set content = content || '{"create-map-guide":"保存済みの見出し","createMap":"保存済みの説明"}'::jsonb`);
      await db.exec(await readFile(new URL("../supabase/migrations/20261209033551_protect_default_guide_sections.sql", import.meta.url), "utf8"));
      await db.exec("set role authenticated");
      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [admin]);
      await assert.rejects(db.query(`update public.how_to_use_guide
        set content = content || '{"create-map-guide":"見出しの変更"}'::jsonb`), { code: "42501" });
      await assert.rejects(db.query(`update public.how_to_use_guide
        set content = content - 'create-map-guide'`), { code: "42501" });
      await assert.rejects(db.query(`update public.how_to_use_guide
        set hidden_sections = array['folder-guide']`), { code: "42501" });
      await db.exec(`update public.how_to_use_guide
        set content = content || '{"create-map-guide:description":"更新した説明"}'::jsonb, custom_sections = '[]'`);
      assert.deepEqual((await readSections()).rows[0].content, {
        title: "更新した使い方",
        "create-map-guide": "保存済みの見出し",
        createMap: "保存済みの説明",
        "create-map-guide:description": "更新した説明",
      });
      assert.deepEqual((await readSections()).rows[0].custom_sections, []);
      await db.exec("reset role");
    });

    await t.test("規約の同意がログイン機能に必要で、退会は本人の有効なセッションから行える", async () => {
      for (const migration of [
        "20261202060146_admin_content_creator_emails.sql",
        "20261206063115_account_terms_and_withdrawal.sql",
      ]) {
        await db.exec(await readFile(new URL(`../supabase/migrations/${migration}`, import.meta.url), "utf8"));
      }
      const departing = "80000000-0000-4000-8000-000000000001";
      const deleting = "80000000-0000-4000-8000-000000000002";
      const departingSession = "90000000-0000-4000-8000-000000000001";
      const deletingSession = "90000000-0000-4000-8000-000000000002";
      const oldImage = "https://example.test/storage/v1/object/public/map-images/withdrawal-test.webp";
      const liveImageId = "70000000-0000-4000-8000-000000000001";
      const retainedImage = `account-withdrawal/${liveImageId}`;

      const changeRole = async (role, user = "", session = "") => {
        await db.exec(`reset role; set role ${role}`);
        await db.query("select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', $2, false)",
          [user, JSON.stringify({ session_id: session })]);
      };
      const state = async () => (await db.query("select public.account_access_state() state")).rows[0].state;
      const legacyTermsVersion = "2026-12-06";
      const accept = (version = legacyTermsVersion) => db.query("select public.accept_terms($1)", [version]);
      const begin = (remove) => db.query("select public.begin_account_withdrawal($1::boolean)", [remove]);
      const addMap = async (author, title, image = "external.png", visibility = "public", folder = null) => (
        await db.query(
          "insert into public.maps (user_id, title, image_url, visibility, folder_id) values ($1, $2, $3, $4, $5) returning id",
          [author, title, image, visibility, folder],
        )
      ).rows[0].id;

      await db.exec("select set_config('request.jwt.claim.sub', '', false)");
      await db.query("insert into auth.users (id, email) values ($1, 'retire@example.invalid'), ($2, 'delete@example.invalid')", [departing, deleting]);
      await db.query("insert into auth.sessions (id, user_id) values ($1, $2), ($3, $4)", [departingSession, departing, deletingSession, deleting]);
      await db.query("insert into auth.identities (user_id, provider, identity_data) values ($1, 'google', '{}')", [departing]);
      await db.query("insert into storage.objects (id, bucket_id, name, owner_id) values ($1, 'map-images', 'withdrawal-test.webp', $2)", [liveImageId, departing]);
      const retainedMap = await addMap(departing, "残る画像マップ", oldImage);
      const privateRetainedMap = await addMap(departing, "残る非公開マップ", "external.png", "private");
      const { rows: [retainedPin] } = await db.query(
        "insert into public.pins (map_id, user_id, title, creator_username, x, y) values ($1, $2, '残るピン', 'github-user', .5, .5) returning id",
        [retainedMap, departing],
      );
      await db.query(
        "insert into public.pin_comments (pin_id, user_id, content, creator_username) values ($1, $2, '残る本文', 'github-user')",
        [retainedPin.id, departing],
      );
      await db.query("insert into public.feedback_reports (id, title, content, user_id) values (gen_random_uuid(), '残る報告', '報告本文', $1)", [departing]);
      await db.query("insert into public.user_display_names (user_id, display_name) values ($1, '削除する表示名')", [departing]);
      const { rows: [retainedFolder] } = await db.query(
        "insert into public.folders (user_id, name) values ($1, '残るフォルダ') returning id", [departing],
      );

      await changeRole("anon");
      assert.equal((await db.query("select id from public.maps where id = $1", [retainedMap])).rows.length, 1);
      await assert.rejects(begin(false), { code: "42501" });
      await changeRole("authenticated", departing, departingSession);
      assert.deepEqual(await state(), { accepted: false, deletePosts: null });
      assert.equal((await db.query("select id from public.maps where id = $1", [retainedMap])).rows.length, 0);
      await assert.rejects(addMap(departing, "同意前の作成"), { code: "42501" });
      await assert.rejects(accept("obsolete"), { code: "22023" });
      await assert.rejects(db.query("select public.prepare_account_withdrawal($1)", [deleting]), { code: "42501" });
      await accept();
      assert.equal((await state()).accepted, true);
      assert.equal((await db.query("select id from public.maps where id = $1", [retainedMap])).rows.length, 1);
      await begin(false);
      await begin(false);
      await assert.rejects(begin(true), { message: "withdrawal_choice_already_saved" });
      assert.deepEqual(await state(), { accepted: true, deletePosts: false });
      await assert.rejects(addMap(departing, "退会処理中の作成"), { code: "42501" });

      await changeRole("service_role");
      assert.deepEqual((await db.query("select * from public.account_withdrawal_image_copies($1)", [departing])).rows, [
        { source: "withdrawal-test.webp", destination: retainedImage, copied: false },
      ]);
      await assert.rejects(db.query("select public.prepare_account_withdrawal($1)", [departing]), { message: "withdrawal_images_not_copied" });
      await db.exec("reset role");
      assert.equal((await db.query("select user_id from public.maps where id = $1", [retainedMap])).rows[0].user_id, departing);
      // Edge Function の Storage API によるコピーと削除後のメタデータを代用する。
      await db.query("insert into storage.objects (bucket_id, name) values ('map-images', $1)", [retainedImage]);
      await changeRole("service_role");
      const prepare = (id) => db.query("select public.prepare_account_withdrawal($1) as files", [id]);
      const finish = (id) => db.query("select public.finish_account_withdrawal($1)", [id]);
      assert.deepEqual((await prepare(departing)).rows, [{ files: ["withdrawal-test.webp"] }]);
      assert.deepEqual((await prepare(departing)).rows, [{ files: ["withdrawal-test.webp"] }]);
      await assert.rejects(finish(departing), { message: "withdrawal_storage_cleanup_pending" });
      await db.exec("reset role");
      await db.query("insert into storage.objects (bucket_id, name, owner_id) values ('map-images', 'late-upload.webp', $1)", [departing]);
      await changeRole("service_role");
      assert.deepEqual((await prepare(departing)).rows, [{ files: ["late-upload.webp", "withdrawal-test.webp"] }]);
      await db.exec("reset role; delete from storage.objects where name in ('late-upload.webp', 'withdrawal-test.webp')");
      await changeRole("service_role");
      await finish(departing);
      await finish(departing);
      assert.deepEqual((await prepare(departing)).rows, [{ files: [] }]);
      await db.exec("reset role");
      for (const table of ["auth.users", "auth.sessions", "auth.identities", "private.user_terms_acceptances", "public.user_display_names"]) {
        assert.equal((await db.query(`select * from ${table} where ${table === "auth.users" ? "id" : "user_id"} = $1`, [departing])).rows.length, 0, table);
      }
      assert.deepEqual((await db.query("select user_id, creator_username from public.pins where id = $1", [retainedPin.id])).rows, [{ user_id: null, creator_username: null }]);
      assert.deepEqual((await db.query("select content, user_id, creator_username from public.pin_comments where pin_id = $1", [retainedPin.id])).rows, [
        { content: "残る本文", user_id: null, creator_username: null },
      ]);
      assert.deepEqual((await db.query("select user_id, owner_withdrawn from public.folders where id = $1", [retainedFolder.id])).rows, [
        { user_id: null, owner_withdrawn: true },
      ]);
      assert.deepEqual((await db.query("select user_id, author_withdrawn from public.feedback_reports where title = '残る報告'")).rows, [
        { user_id: null, author_withdrawn: true },
      ]);
      assert.equal((await db.query("select image_url from public.maps where id = $1", [retainedMap])).rows[0].image_url.endsWith(retainedImage), true);
      await changeRole("anon");
      assert.equal((await db.query("select id from public.maps where id = $1", [privateRetainedMap])).rows.length, 0);
      assert.equal((await db.query("select id from storage.objects where name = $1", [retainedImage])).rows.length, 1);
      await changeRole("authenticated", departing, departingSession);
      await assert.rejects(state(), { code: "42501" });
      await assert.rejects(begin(false), { code: "42501" });
      await assert.rejects(addMap(departing, "古いトークンから作成"), { code: "42501" });

      await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false)");
      const { rows: [deletingFolder] } = await db.query("insert into public.folders (user_id, name) values ($1, '削除するフォルダ') returning id", [deleting]);
      const deletedMap = await addMap(deleting, "削除するマップ", "external.png", "public", deletingFolder.id);
      const sharedMap = await addMap(deleting, "共同投稿があるマップ", "external.png", "public", deletingFolder.id);
      const { rows: [ownPin] } = await db.query(
        "insert into public.pins (map_id, user_id, title, x, y) values ($1, $2, '他の人がコメントしたピン', .5, .5) returning id",
        [sharedMap, deleting],
      );
      await db.query("insert into public.pin_comments (pin_id, user_id, content) values ($1, $2, '他の人のコメント')", [ownPin.id, visitor]);
      await changeRole("authenticated", deleting, deletingSession);
      // 同意していない既存アカウントも退会できる。
      assert.deepEqual(await state(), { accepted: false, deletePosts: null });
      await begin(true);
      await changeRole("service_role");
      assert.deepEqual((await prepare(deleting)).rows, [{ files: [] }]);
      await finish(deleting);
      await db.exec("reset role");
      assert.equal((await db.query("select id from public.maps where id = $1", [deletedMap])).rows.length, 0);
      assert.equal((await db.query("select id from public.folders where id = $1", [deletingFolder.id])).rows.length, 0);
      assert.deepEqual((await db.query("select user_id, folder_id from public.maps where id = $1", [sharedMap])).rows, [{ user_id: null, folder_id: null }]);
      assert.deepEqual((await db.query("select user_id from public.pins where id = $1", [ownPin.id])).rows, [{ user_id: null }]);
      assert.deepEqual((await db.query("select user_id from public.pin_comments where pin_id = $1", [ownPin.id])).rows, [{ user_id: visitor }]);

      const adminSession = (await db.query("select id from auth.sessions where user_id = $1", [admin])).rows[0].id;
      await changeRole("authenticated", admin, adminSession);
      await accept();
      assert.equal((await db.query("select owner_withdrawn from public.admin_list_folders(0, 51) where id = $1", [retainedFolder.id])).rows[0].owner_withdrawn, true);
      await db.query("select public.admin_set_map_admin($1, false)", [owner]);
      await assert.rejects(begin(false), { message: "last_map_admin" });

      const legacyPending = "80000000-0000-4000-8000-000000000003";
      const legacySession = "90000000-0000-4000-8000-000000000003";
      const newDeparture = "80000000-0000-4000-8000-000000000004";
      const newSession = "90000000-0000-4000-8000-000000000004";
      const privateImage = "https://example.test/storage/v1/object/public/map-images/private-withdrawal.webp";
      const publicImage = "https://example.test/storage/v1/object/public/map-images/public-withdrawal.webp";
      const publicImageId = "70000000-0000-4000-8000-000000000002";
      const publicImageCopy = `account-withdrawal/${publicImageId}`;
      await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false)");
      await db.query("insert into auth.users (id) values ($1), ($2)", [legacyPending, newDeparture]);
      await db.query("insert into auth.sessions (id, user_id) values ($1, $2), ($3, $4)", [legacySession, legacyPending, newSession, newDeparture]);
      const legacyMap = await addMap(legacyPending, "移行前に残すと選んだ非公開マップ", "external.png", "private");
      await changeRole("authenticated", legacyPending, legacySession);
      await begin(false);

      await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false)");
      await db.exec(await readFile(
        new URL("../supabase/migrations/20261209025543_withdrawal_visibility_policy.sql", import.meta.url), "utf8",
      ));
      await changeRole("authenticated", legacyPending, legacySession);
      assert.deepEqual(await state(), { accepted: false, deletePosts: false, withdrawalPolicy: "legacy" });
      await begin(false);
      await assert.rejects(begin(true), { message: "withdrawal_terms_changed" });
      await changeRole("service_role");
      await prepare(legacyPending);
      await finish(legacyPending);
      await db.exec("reset role");
      assert.deepEqual((await db.query("select user_id, visibility from public.maps where id = $1", [legacyMap])).rows, [
        { user_id: null, visibility: "private" },
      ]);

      await db.query("insert into storage.objects (bucket_id, name, owner_id) values ('map-images', 'private-withdrawal.webp', $1)", [newDeparture]);
      await db.query("insert into storage.objects (id, bucket_id, name, owner_id) values ($1, 'map-images', 'public-withdrawal.webp', $2)", [publicImageId, newDeparture]);
      const publicMapToKeep = await addMap(newDeparture, "公開のまま残るマップ", publicImage);
      const privateMapToDelete = await addMap(newDeparture, "削除する非公開マップ", privateImage, "private");
      const linkedMapToDelete = await addMap(newDeparture, "削除するURL限定公開マップ", "external.png", "unlisted");
      const otherMap = await addMap(visitor, "別の作成者のマップ");
      const { rows: newPins } = await db.query(`
        insert into public.pins (map_id, user_id, title, creator_username, x, y)
        values ($1,$5,'公開マップの本人のピン','old-handle',.5,.5),
               ($1,$6,'公開マップの他の人のピン',null,.5,.5),
               ($2,$6,'非公開マップの他の人のピン',null,.5,.5),
               ($3,$6,'URL限定公開マップの他の人のピン',null,.5,.5),
               ($4,$5,'別の作成者のマップに追加した本人のピン','old-handle',.5,.5)
        returning id, map_id
      `, [publicMapToKeep, privateMapToDelete, linkedMapToDelete, otherMap, newDeparture, visitor]);
      for (const { id } of newPins) {
        await db.query(`
          insert into public.pin_comments (pin_id, user_id, content)
          values ($1, $2, '本人のコメント'), ($1, $3, '他の人のコメント')
        `, [id, newDeparture, visitor]);
      }
      await db.query("insert into public.folders (user_id, name) values ($1, '引き継ぐフォルダ')", [newDeparture]);
      await db.query("insert into public.feedback_reports (id, title, content, user_id) values (gen_random_uuid(), '引き継ぐ報告', '本文', $1)", [newDeparture]);

      const startNew = (version = TERMS_VERSION) => db.query("select public.begin_account_withdrawal($1::text)", [version]);
      await changeRole("anon");
      await assert.rejects(startNew(), { code: "42501" });
      await changeRole("authenticated", admin, adminSession);
      assert.equal((await state()).accepted, false);
      await accept(TERMS_VERSION);
      assert.equal((await state()).accepted, true);
      await assert.rejects(startNew(), { message: "last_map_admin" });
      await changeRole("authenticated", newDeparture, newSession);
      await assert.rejects(begin(false), { message: "withdrawal_terms_changed" });
      await assert.rejects(startNew(legacyTermsVersion), { message: "withdrawal_terms_changed" });
      assert.deepEqual(await state(), { accepted: false, deletePosts: null, withdrawalPolicy: null });
      await startNew();
      await startNew();
      await assert.rejects(begin(false), { message: "withdrawal_terms_changed" });
      assert.deepEqual(await state(), { accepted: false, deletePosts: false, withdrawalPolicy: "visibility" });

      await changeRole("service_role");
      assert.deepEqual((await db.query("select * from public.account_withdrawal_image_copies($1)", [newDeparture])).rows, [
        { source: "public-withdrawal.webp", destination: publicImageCopy, copied: false },
      ]);
      await assert.rejects(prepare(newDeparture), { message: "withdrawal_images_not_copied" });
      await db.exec("reset role");
      assert.equal((await db.query("select id from public.maps where id in ($1, $2)", [privateMapToDelete, linkedMapToDelete])).rows.length, 2);
      await db.query("insert into storage.objects (bucket_id, name) values ('map-images', $1)", [publicImageCopy]);
      await changeRole("service_role");
      const expectedCleanup = [{ files: ["private-withdrawal.webp", "public-withdrawal.webp"] }];
      assert.deepEqual((await prepare(newDeparture)).rows, expectedCleanup);
      assert.deepEqual((await prepare(newDeparture)).rows, expectedCleanup);
      await db.exec("reset role; delete from storage.objects where name in ('private-withdrawal.webp', 'public-withdrawal.webp')");
      await changeRole("service_role");
      await finish(newDeparture);
      await db.exec("reset role");
      assert.deepEqual((await db.query("select id from public.maps where id in ($1, $2)", [privateMapToDelete, linkedMapToDelete])).rows, []);
      assert.deepEqual((await db.query("select user_id, visibility from public.maps where id = $1", [publicMapToKeep])).rows, [{ user_id: null, visibility: "public" }]);
      assert.equal((await db.query("select image_url from public.maps where id = $1", [publicMapToKeep])).rows[0].image_url.endsWith(publicImageCopy), true);
      for (const [index, pin] of newPins.entries()) {
        const { rows: pins } = await db.query("select user_id, creator_username from public.pins where id = $1", [pin.id]);
        const { rows: comments } = await db.query("select user_id, content from public.pin_comments where pin_id = $1", [pin.id]);
        if (index === 2 || index === 3) {
          assert.deepEqual(pins, []);
          assert.deepEqual(comments, []);
        } else {
          assert.deepEqual(pins, [{ user_id: index === 1 ? visitor : null, creator_username: null }]);
          assert.deepEqual(comments, [{ user_id: visitor, content: "他の人のコメント" }]);
        }
      }
      assert.deepEqual((await db.query("select user_id, owner_withdrawn from public.folders where name = '引き継ぐフォルダ'")).rows, [{ user_id: null, owner_withdrawn: true }]);
      assert.deepEqual((await db.query("select user_id, author_withdrawn from public.feedback_reports where title = '引き継ぐ報告'")).rows, [{ user_id: null, author_withdrawn: true }]);
      assert.deepEqual((await db.query("select id from auth.users where id = $1", [newDeparture])).rows, []);

      await db.exec(await readFile(
        new URL("../supabase/migrations/20261209030843_editable_legal_documents.sql", import.meta.url), "utf8",
      ));
      await db.exec(await readFile(
        new URL("../supabase/migrations/20261209031818_legal_documents_updated_on.sql", import.meta.url), "utf8",
      ));
      await db.exec(await readFile(
        new URL("../supabase/migrations/20261209083208_legal_update_notice.sql", import.meta.url), "utf8",
      ));
      const { rows: [{ today }] } = await db.query("select to_char(now() at time zone 'Asia/Tokyo', 'YYYY-MM-DD') as today");
      const getLegalDocuments = async () => (await db.query("select public.get_legal_documents() result")).rows[0].result;
      const publishLegalDocument = async (kind, revision, sections) => (await db.query(
        "select public.save_legal_document($1, $2, $3::jsonb) result", [kind, revision, JSON.stringify(sections)],
      )).rows[0].result;
      const terms = [{ title: "利用について", body: "公開した利用規約です。" }];
      const privacy = [{ title: "扱う情報", body: "公開したプライバシーポリシーです。" }];
      const reader = "80000000-0000-4000-8000-000000000006";
      await db.query("insert into auth.users (id, email) values ($1, 'first-acceptance@example.invalid')", [reader]);
      const { rows: [{ id: readerSession }] } = await db.query("insert into auth.sessions (user_id) values ($1) returning id", [reader]);

      await changeRole("anon");
      assert.deepEqual(await getLegalDocuments(), { revision: 0, version: TERMS_VERSION, updatedOn: TERMS_VERSION, documents: {} });
      await assert.rejects(publishLegalDocument("terms", 0, terms), { code: "42501" });
      await assert.rejects(db.query("select * from private.legal_document_revisions"), { code: "42501" });
      await changeRole("authenticated", reader, readerSession);
      assert.deepEqual(await state(), {
        accepted: false, termsUpdated: false, termsVersion: TERMS_VERSION, deletePosts: null, withdrawalPolicy: null,
      });
      await accept(TERMS_VERSION);
      await assert.rejects(publishLegalDocument("terms", 0, terms), { code: "42501" });

      await changeRole("authenticated", admin, adminSession);
      assert.equal((await state()).accepted, true);
      assert.equal((await state()).termsUpdated, false);
      await assert.rejects(publishLegalDocument("terms", 0, [{ title: "見出し", body: " \n　" }]), { code: "22023" });
      assert.deepEqual(await publishLegalDocument("terms", 0, terms), {
        revision: 1, version: `${TERMS_VERSION}.1`, updatedOn: today, documents: { terms },
      });
      assert.equal((await state()).termsVersion, `${TERMS_VERSION}.1`);
      assert.equal((await state()).accepted, false);
      assert.equal((await state()).termsUpdated, true);
      await assert.rejects(accept(TERMS_VERSION), { code: "22023" });
      await assert.rejects(publishLegalDocument("privacy", 1, privacy), { code: "42501" });
      await accept(`${TERMS_VERSION}.1`);
      assert.equal(await publishLegalDocument("privacy", 0, privacy), null);
      assert.equal((await publishLegalDocument("terms", 1, terms)).revision, 1);
      assert.deepEqual(await publishLegalDocument("privacy", 1, privacy), {
        revision: 2, version: `${TERMS_VERSION}.2`, updatedOn: today, documents: { terms, privacy },
      });
      assert.equal((await state()).termsUpdated, true);

      await changeRole("authenticated", reader, readerSession);
      assert.equal((await state()).accepted, false);
      await assert.rejects(accept(`${TERMS_VERSION}.1`), { code: "22023" });
      await accept(`${TERMS_VERSION}.2`);
      assert.equal((await state()).accepted, true);
      assert.equal((await state()).termsUpdated, false);
      await changeRole("anon");
      assert.deepEqual(await getLegalDocuments(), {
        revision: 2, version: `${TERMS_VERSION}.2`, updatedOn: today, documents: { terms, privacy },
      });
      await db.exec("reset role");
      assert.deepEqual((await db.query("select documents from private.legal_document_revisions where revision = 1")).rows, [
        { documents: { terms } },
      ]);
      await db.exec("update private.legal_document_revisions set published_at = '2027-01-01T16:00:00Z' where revision = 2");
      await changeRole("anon");
      assert.equal((await getLegalDocuments()).updatedOn, "2027-01-02");
      await db.exec("reset role");
    });

    await t.test("フォルダを閲覧できる他の利用者に共通の権限を適用し、中のマップに権限を広げない", async () => {
      const editor = "00000000-0000-4000-8000-000000000004";
      const addFolder = async (userId, name, visibility, parent = null) => (
        await db.query(`insert into public.folders (user_id, name, visibility, parent_folder_id)
          values ($1, $2, $3, $4) returning id, visibility`, [userId, name, visibility, parent])
      ).rows[0];
      const addMap = (userId, folderId, visibility) => db.query(`insert into public.maps (user_id, folder_id, title, image_url, visibility)
        values ($1, $2, '共有フォルダ用のマップ', 'test.png', $3) returning id`, [userId, folderId, visibility]);
      const canReadFolder = async (folderId) => (await db.query("select id from public.folders where id = $1", [folderId])).rows.length === 1;
      const changeSharedRole = (folderId, role) => db.query("update public.folders set shared_role = $2 where id = $1 returning id", [folderId, role]);
      const saveFolder = (userId, folderId) => db.query("insert into public.saved_folders (user_id, folder_id) values ($1, $2)", [userId, folderId]);
      const refreshFolderShare = (folderId, token) => db.query("select public.refresh_saved_folder_share($1, $2)", [folderId, token]);
      const canEdit = async (folderId) => (await db.query("select public.can_edit_folder($1) allowed", [folderId])).rows[0].allowed;
      const sessions = new Map();
      const asUser = async (userId = "", share = {}) => {
        await db.exec(userId ? "reset role; set role authenticated" : "reset role; set role anon");
        await db.query(`select set_config('request.jwt.claim.sub', $1, false), set_config('request.headers', $2, false),
          set_config('request.jwt.claims', $3, false)`, [userId, JSON.stringify(share), JSON.stringify({ session_id: sessions.get(userId) })]);
      };
      const tokenFor = async (folderId) => (await db.query("select public.get_folder_share_token($1) token", [folderId])).rows[0].token;
      const shareHeaders = (folderId, token) => ({ "x-folder-share-id": folderId, "x-folder-share-token": token });
      const rename = async (folderId, previous, next) => (
        await db.query("select public.rename_folder($1, $2, $3) folder", [folderId, previous, next])
      ).rows[0].folder;

      const { rows: [{ id: legacyId }] } = await db.query(
        "insert into public.folders (user_id, name) values ($1, '既存共有フォルダ') returning id", [owner],
      );
      await saveFolder(visitor, legacyId);
      await db.query("insert into auth.users (id, email) values ($1, 'editor@example.invalid')", [editor]);
      await db.exec(await readFile(new URL("../supabase/migrations/20261209035545_folder_access.sql", import.meta.url), "utf8"));
      for (const userId of [owner, visitor, editor, admin]) {
        const { rows: [session] } = await db.query("insert into auth.sessions (user_id) values ($1) returning id", [userId]);
        sessions.set(userId, session.id);
        await asUser(userId);
        await db.query("select public.accept_terms($1)", [`${TERMS_VERSION}.2`]);
        await db.exec("reset role");
      }

      await asUser(owner);
      const { rows: [privateFolder] } = await db.query(
        "insert into public.folders (user_id, name) values ($1, '新規フォルダ') returning id, visibility, shared_role", [owner],
      );
      assert.equal(privateFolder.visibility, "private");
      assert.equal(privateFolder.shared_role, "viewer");
      const publicFolder = await addFolder(owner, "公開の子フォルダ", "public", privateFolder.id);
      const unlistedFolder = await addFolder(owner, "限定公開のフォルダ", "unlisted");
      const privateChild = await addFolder(owner, "非公開の子フォルダ", "private", publicFolder.id);
      const { rows: [privateMapInPublic] } = await addMap(owner, publicFolder.id, "private");
      const { rows: [unlistedMapInPublic] } = await addMap(owner, publicFolder.id, "unlisted");
      const { rows: [publicMapInPrivate] } = await addMap(owner, privateFolder.id, "public");
      const token = await tokenFor(unlistedFolder.id);
      assert.ok(token);
      assert.notEqual(token, unlistedFolder.id);
      assert.equal((await changeSharedRole(unlistedFolder.id, "editor")).rows.length, 1);
      await assert.rejects(changeSharedRole(privateFolder.id, "editor"), { code: "23514" });

      await asUser();
      assert.equal(await canReadFolder(publicFolder.id), true);
      assert.equal(await canReadFolder(privateFolder.id), false);
      assert.equal(await canReadFolder(privateChild.id), false);
      assert.equal(await canReadFolder(legacyId), false);
      assert.equal(await canReadFolder(unlistedFolder.id), false);
      assert.equal(await tokenFor(unlistedFolder.id), null);
      await asUser("", shareHeaders(legacyId, legacyId));
      assert.equal(await canReadFolder(legacyId), true);
      await asUser("", shareHeaders(unlistedFolder.id, unlistedFolder.id));
      assert.equal(await canReadFolder(unlistedFolder.id), false);
      await asUser("", shareHeaders(unlistedFolder.id, token));
      assert.equal(await canReadFolder(unlistedFolder.id), true);
      await assert.rejects(canEdit(unlistedFolder.id), { code: "42501" });
      assert.equal(await canReadFolder(legacyId), false);
      assert.deepEqual((await db.query("select id from public.maps where id = any($1::uuid[])", [[
        privateMapInPublic.id, unlistedMapInPublic.id, publicMapInPrivate.id,
      ]])).rows, [{ id: publicMapInPrivate.id }]);

      await asUser(visitor);
      assert.equal(await canReadFolder(legacyId), true);
      assert.equal(await canReadFolder(unlistedFolder.id), false);
      assert.equal(await rename(unlistedFolder.id, "限定公開のフォルダ", "改名不可"), null);
      await assert.rejects(addFolder(visitor, "追加不可", "private", unlistedFolder.id), { code: "42501" });
      await assert.rejects(addMap(visitor, publicFolder.id, "public"), /folder_edit_required/);
      assert.equal((await changeSharedRole(publicFolder.id, "editor")).rows.length, 0);
      await asUser(visitor, shareHeaders(unlistedFolder.id, token));
      assert.equal(await canEdit(unlistedFolder.id), true);
      await asUser(visitor, shareHeaders(unlistedFolder.id, publicFolder.id));
      assert.equal(await canEdit(unlistedFolder.id), false);
      await assert.rejects(addMap(visitor, unlistedFolder.id, "public"), /folder_edit_required/);
      await asUser(visitor, shareHeaders(unlistedFolder.id, token));
      await saveFolder(visitor, unlistedFolder.id);
      await asUser(visitor);
      assert.equal(await canEdit(unlistedFolder.id), true);

      await asUser(editor);
      assert.equal(await canEdit(unlistedFolder.id), false);
      await asUser(editor, shareHeaders(unlistedFolder.id, token));
      assert.equal(await canEdit(unlistedFolder.id), true);
      assert.equal((await rename(unlistedFolder.id, "限定公開のフォルダ", "編集者が変更")).name, "編集者が変更");
      const added = await addFolder(editor, "編集者の子フォルダ", "private", unlistedFolder.id);
      assert.equal(added.visibility, "private");
      const { rows: [ownEditorMap] } = await addMap(editor, unlistedFolder.id, "public");
      await db.query("update public.maps set folder_id = null where id = $1", [ownEditorMap.id]);
      assert.equal((await db.query("update public.maps set folder_id = $1 where id = $2 returning id", [unlistedFolder.id, ownEditorMap.id])).rows.length, 1);
      assert.equal((await db.query("update public.folders set visibility = 'public' where id = $1 returning id", [unlistedFolder.id])).rows.length, 0);
      assert.equal((await db.query("select public.delete_folder($1, null) deleted", [unlistedFolder.id])).rows[0].deleted, false);
      assert.equal((await changeSharedRole(unlistedFolder.id, "viewer")).rows.length, 0);

      await asUser(owner);
      await changeSharedRole(publicFolder.id, "editor");
      for (const userId of [visitor, editor]) {
        await asUser(userId);
        assert.equal(await canEdit(publicFolder.id), true);
      }
      await asUser(owner);
      await changeSharedRole(publicFolder.id, "viewer");
      await asUser(visitor);
      assert.equal(await canEdit(publicFolder.id), false);
      await assert.rejects(db.query("insert into public.saved_folders (user_id, folder_id, share_generation) values ($1, $2, 1)",
        [visitor, publicFolder.id]), { code: "42501" });
      await saveFolder(visitor, publicFolder.id);
      await asUser(owner);
      await db.query("update public.folders set visibility = 'unlisted', shared_role = 'editor' where id = $1", [publicFolder.id]);
      const newPublicFolderToken = await tokenFor(publicFolder.id);
      await asUser(visitor);
      assert.equal(await canReadFolder(publicFolder.id), false);
      assert.equal(await canEdit(publicFolder.id), false);
      assert.equal(await tokenFor(publicFolder.id), null);
      await refreshFolderShare(publicFolder.id, token);
      assert.equal(await canReadFolder(publicFolder.id), false);
      await refreshFolderShare(publicFolder.id, newPublicFolderToken);
      assert.equal(await canReadFolder(publicFolder.id), true);
      assert.equal(await canEdit(publicFolder.id), true);

      await asUser(admin);
      assert.equal(await canReadFolder(privateFolder.id), true);
      assert.equal((await rename(privateFolder.id, "新規フォルダ", "管理者が変更")).name, "管理者が変更");
      await addFolder(admin, "管理者の子フォルダ", "private", privateFolder.id);
      await addMap(admin, privateFolder.id, "private");
      assert.equal((await db.query("update public.folders set visibility = 'private', shared_role = 'viewer' where id = $1 returning id", [unlistedFolder.id])).rows.length, 1);
      await asUser(visitor, shareHeaders(unlistedFolder.id, token));
      assert.equal(await canReadFolder(unlistedFolder.id), false);
      await asUser(owner);
      await db.query("update public.folders set visibility = 'unlisted', shared_role = 'editor' where id = $1", [unlistedFolder.id]);
      assert.notEqual(await tokenFor(unlistedFolder.id), token);
      await asUser(visitor, shareHeaders(unlistedFolder.id, token));
      assert.equal(await canReadFolder(unlistedFolder.id), false);
      await asUser(editor, shareHeaders(unlistedFolder.id, token));
      assert.equal(await canReadFolder(unlistedFolder.id), false);
      await asUser(admin);
      assert.equal((await db.query("select public.delete_folder($1, null) deleted", [unlistedFolder.id])).rows[0].deleted, true);
      assert.equal((await db.query("select folder_id from public.maps where id = $1", [ownEditorMap.id])).rows[0].folder_id, null);
      assert.equal((await db.query("select parent_folder_id from public.folders where id = $1", [added.id])).rows[0].parent_folder_id, null);
      await db.exec("reset role");
    });

    await t.test("投稿者名から外部プロフィールの名前を除き、著者と本文を保持する", async () => {
      await db.exec("select set_config('request.jwt.claim.sub', '', false)");
      const addPin = async (author, creatorName, title) => (await db.query(
        `insert into public.pins (map_id, user_id, title, creator_username, x, y)
         values ($1, $2, $3, $4, .5, .5) returning id, title, creator_username, user_id`,
        [publicMap, author, title, creatorName],
      )).rows[0];
      const addComment = async (pinId, author, creatorName) => (await db.query(
        `insert into public.pin_comments (pin_id, user_id, content, creator_username)
         values ($1, $2, 'コメント本文', $3) returning id, content, creator_username, user_id`,
        [pinId, author, creatorName],
      )).rows[0];
      const googlePin = await addPin(visitor, "Google Only", "Google利用者の投稿");
      const dualProviderPin = await addPin(owner, "Sample Google", "複数ログイン手段のある利用者の投稿");
      const githubPin = await addPin(owner, "@Sample-Github", "GitHub利用者の投稿");
      const oldComment = await addComment(googlePin.id, visitor, "Google Only");
      const githubComment = await addComment(githubPin.id, owner, "sample-github");

      await db.exec(await readFile(
        new URL("../supabase/migrations/20261210063840_protect_post_creator_names.sql", import.meta.url), "utf8",
      ));
      const asUser = async (userId) => {
        await db.exec("reset role");
        const { rows: [{ id: sessionId }] } = await db.query("insert into auth.sessions (user_id) values ($1) returning id", [userId]);
        await db.query("select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', $2, false)",
          [userId, JSON.stringify({ session_id: sessionId })]);
        await db.exec("set role authenticated");
      };

      await asUser(visitor);
      const newPin = await addPin(visitor, "Google Only", "旧画面からの新規投稿");
      assert.equal(newPin.creator_username, null);
      const newComment = await addComment(newPin.id, visitor, "Google Only");
      assert.equal(newComment.creator_username, null);
      await asUser(owner);
      assert.equal((await addPin(owner, "sample-github", "連携済みGitHubユーザー名")).creator_username, "sample-github");
      assert.equal((await addPin(owner, "Sample Google", "複数ログイン手段のある利用者の新規投稿")).creator_username, null);
      await assert.rejects(db.query("update public.pins set user_id = $1, creator_username = null where id = $2", [visitor, githubPin.id]), {
        code: "23514",
      });
      await db.exec("reset role; set role anon");
      await db.exec("select set_config('request.jwt.claim.sub', '', false)");
      for (const pin of [googlePin, dualProviderPin, githubPin]) {
        const { rows } = await db.query("select id, title, creator_username, user_id from public.pins where id = $1", [pin.id]);
        assert.deepEqual(rows, [{ ...pin, creator_username: pin.id === githubPin.id ? githubPin.creator_username : null }]);
      }
      for (const comment of [oldComment, githubComment]) {
        const { rows } = await db.query("select id, content, creator_username, user_id from public.pin_comments where id = $1", [comment.id]);
        assert.deepEqual(rows, [{ ...comment, creator_username: comment.id === githubComment.id ? githubComment.creator_username : null }]);
      }
      await assert.rejects(
        db.query("select private.is_github_creator_name($1, 'sample-github')", [owner]), { code: "42501" },
      );
      await db.exec("reset role");
      assert.deepEqual((await db.query("select display_name from public.user_display_names where user_id = $1", [owner])).rows,
        [{ display_name: "めもっぷの名前" }]);
    });

    await t.test("一般ユーザーのマップ作成者は自分のマップのピンとコメントを管理できる", async () => {
      await db.exec(await readFile(
        new URL("../supabase/migrations/20261213051445_map_owner_moderation.sql", import.meta.url), "utf8",
      ));
      const addMap = async (userId) => (await db.query(
        "insert into public.maps (user_id, title, image_url, visibility) values ($1, '確認用', 'test.png', 'public') returning id",
        [userId],
      )).rows[0].id;
      const otherOwnerMap = await addMap(owner);
      const visitorMap = await addMap(visitor);
      const addPost = async (mapId) => {
        const { rows: [pin] } = await db.query(
          "insert into public.pins (map_id, user_id, title, x, y) values ($1, $2, '投稿されたピン', .5, .5) returning *",
          [mapId, visitor],
        );
        const { rows: [comment] } = await db.query(
          "insert into public.pin_comments (pin_id, user_id, content) values ($1, $2, '元の本文') returning *",
          [pin.id, visitor],
        );
        return { pin, comment };
      };
      const { pin, comment } = await addPost(publicMap);
      const other = await addPost(visitorMap);
      const { rows: [{ id: sessionId }] } = await db.query("insert into auth.sessions (user_id) values ($1) returning id", [owner]);
      await db.query("select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', $2, false)",
        [owner, JSON.stringify({ session_id: sessionId })]);
      await db.exec("set role authenticated");
      assert.deepEqual((await db.query("select public.is_map_admin() as allowed")).rows, [{ allowed: false }]);

      const renamePin = (pinId) => db.query("update public.pins set title = '更新したピン' where id = $1 returning *", [pinId]);
      const deletePin = (pinId) => db.query("delete from public.pins where id = $1 returning id", [pinId]);
      const editComment = (commentId, expected) => db.query(
        "select public.edit_pin_comment($1, $2, ' 更新した本文 ') as content", [commentId, expected],
      );
      const deleteComment = (commentId) => db.query("delete from public.pin_comments where id = $1 returning id", [commentId]);
      assert.deepEqual((await renamePin(other.pin.id)).rows, []);
      assert.deepEqual((await editComment(other.comment.id, other.comment.content)).rows, [{ content: null }]);
      assert.deepEqual((await deleteComment(other.comment.id)).rows, []);
      assert.deepEqual((await deletePin(other.pin.id)).rows, []);

      assert.deepEqual((await renamePin(pin.id)).rows, [{ ...pin, title: "更新したピン" }]);
      await assert.rejects(db.query("update public.pins set map_id = $1 where id = $2", [otherOwnerMap, pin.id]), { code: "23514" });
      await assert.rejects(db.query("update public.pins set created_at = created_at - interval '1 day' where id = $1", [pin.id]), { code: "23514" });
      assert.deepEqual((await editComment(comment.id, "古い本文")).rows, [{ content: null }]);
      assert.deepEqual((await editComment(comment.id, comment.content)).rows, [{ content: "更新した本文" }]);
      assert.deepEqual((await db.query("select * from public.pin_comments where id = $1", [comment.id])).rows,
        [{ ...comment, content: "更新した本文" }]);
      assert.deepEqual((await deleteComment(comment.id)).rows, [{ id: comment.id }]);
      assert.deepEqual((await deletePin(pin.id)).rows, [{ id: pin.id }]);
      await db.exec("reset role");
    });

    await t.test("閲覧できるピン・コメントに実際の最終更新者のユーザー名だけを返す", async () => {
      await db.exec("select set_config('request.jwt.claim.sub', '', false)");
      for (const migration of ["20261126000000_pin_categories.sql", "20261127000000_tile_maps.sql", "20261130000000_pin_price_tags.sql"]) {
        await db.exec(await readFile(new URL(`../supabase/migrations/${migration}`, import.meta.url), "utf8"));
      }
      const addMap = async (visibility) => (await db.query(
        "insert into public.maps (user_id, title, image_url, visibility) values ($1, '確認用', 'test.png', $2) returning id",
        [owner, visibility],
      )).rows[0].id;
      const hiddenMap = await addMap("private");
      const sharedMap = await addMap("unlisted");
      const addPin = async (mapId) => (await db.query(
        "insert into public.pins (map_id, user_id, title, x, y) values ($1, $2, '元のピン', .5, .5) returning id",
        [mapId, visitor],
      )).rows[0].id;
      const pinId = await addPin(publicMap);
      const hiddenPinId = await addPin(hiddenMap);
      const sharedPinId = await addPin(sharedMap);
      const { rows: [{ id: commentId }] } = await db.query(
        "insert into public.pin_comments (pin_id, user_id, content) values ($1, $2, '元の本文') returning id",
        [pinId, visitor],
      );
      const { rows: [{ token: shareToken }] } = await db.query(
        "select token from private.map_share_tokens where map_id = $1", [sharedMap],
      );
      await db.exec(await readFile(
        new URL("../supabase/migrations/20261213055205_post_editor_attribution.sql", import.meta.url), "utf8",
      ));

      const setUser = async (userId, headers = {}) => {
        await db.exec("reset role");
        const sessionId = userId ? (await db.query("insert into auth.sessions (user_id) values ($1) returning id", [userId])).rows[0].id : null;
        await db.query(`select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', $2, false),
          set_config('request.headers', $3, false)`, [userId, JSON.stringify({ session_id: sessionId }), JSON.stringify(headers)]);
        await db.exec(userId ? "set role authenticated" : "set role anon");
      };
      const editors = async (target) => (await db.query(
        "select * from public.get_pin_editor_names($1) order by comment_id nulls first", [target],
      )).rows;
      const pinEditor = (editor_name) => ({ comment_id: null, editor_name });
      const commentEditor = (editor_name) => ({ comment_id: commentId, editor_name });

      await setUser(owner);
      assert.deepEqual(await editors(pinId), []);
      await db.query("update public.user_display_names set display_name = '編集担当' where user_id = $1", [owner]);
      await db.query("update public.pins set title = '編集したピン' where id = any($1::uuid[])", [[pinId, hiddenPinId, sharedPinId]]);
      await db.query("select public.edit_pin_comment($1, '元の本文', '編集した本文')", [commentId]);
      assert.deepEqual(await editors(pinId), [pinEditor("編集担当"), commentEditor("編集担当")]);
      assert.deepEqual((await db.query(
        "select pin.user_id as pin_author, comment.user_id as comment_author from public.pins pin join public.pin_comments comment on comment.pin_id = pin.id where comment.id = $1",
        [commentId],
      )).rows, [{ pin_author: visitor, comment_author: visitor }]);

      await setUser("");
      assert.deepEqual(await editors(pinId), [pinEditor("編集担当"), commentEditor("編集担当")]);
      assert.deepEqual(await editors(hiddenPinId), []);
      assert.deepEqual(await editors(sharedPinId), []);
      await setUser("", { "x-map-share-id": sharedMap, "x-map-share-token": shareToken });
      assert.deepEqual(await editors(sharedPinId), [pinEditor("編集担当")]);

      await db.exec("reset role");
      await db.query("delete from public.user_display_names where user_id = $1", [visitor]);
      await setUser(visitor);
      await assert.rejects(db.query("update private.post_editors set editor_id = $1", [visitor]), { code: "42501" });
      await db.query("update public.pins set title = title where id = $1", [pinId]);
      await db.query("insert into public.pin_marks (pin_id, user_id, kind) values ($1, $2, 'want')", [pinId, visitor]);
      await db.query("select public.edit_pin_comment($1, '編集した本文', '編集した本文')", [commentId]);
      assert.deepEqual(await editors(pinId), [pinEditor("編集担当"), commentEditor("編集担当")]);
      await db.query("update public.pins set content = '投稿者による編集' where id = $1", [pinId]);
      await db.query("select public.edit_pin_comment($1, '編集した本文', '投稿者による再編集')", [commentId]);
      assert.deepEqual(await editors(pinId), [pinEditor("名無しさん"), commentEditor("名無しさん")]);

      await db.exec("reset role");
      const { rows: [{ id: departingEditor }] } = await db.query(
        "insert into auth.users (id, email) values (gen_random_uuid(), 'departing-editor@example.invalid') returning id",
      );
      await db.query("insert into public.map_administrators (user_id) values ($1)", [departingEditor]);
      await setUser(departingEditor);
      await db.query("select public.accept_terms($1)", [`${TERMS_VERSION}.2`]);
      await db.query("insert into public.user_display_names (user_id, display_name) values ($1, '引き継ぎ担当')", [departingEditor]);
      await db.query("update public.pins set title = '非公開ピンを編集' where id = $1", [hiddenPinId]);
      await setUser("");
      assert.deepEqual(await editors(hiddenPinId), []);
      assert.deepEqual((await db.query("select display_name from public.user_display_names where user_id = $1", [departingEditor])).rows, []);

      await setUser(departingEditor);
      await db.query("update public.pins set title = '管理者による編集' where id = $1", [pinId]);
      await db.query("select public.edit_pin_comment($1, '投稿者による再編集', '管理者による編集')", [commentId]);
      assert.deepEqual(await editors(pinId), [pinEditor("引き継ぎ担当"), commentEditor("引き継ぎ担当")]);
      await db.exec("reset role");
      await db.query("delete from auth.users where id = $1", [departingEditor]);
      await setUser("");
      assert.deepEqual(await editors(pinId), [pinEditor("退会済みユーザー"), commentEditor("退会済みユーザー")]);
      await db.exec("reset role");
    });
  } finally {
    await db.close();
  }
});

