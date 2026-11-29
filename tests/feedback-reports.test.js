import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const viewer = "00000000-0000-4000-8000-000000000001";
const admin = "00000000-0000-4000-8000-000000000002";
const reportId = "10000000-0000-4000-8000-000000000001";
const newerReportId = "10000000-0000-4000-8000-000000000002";
const unusedId = "10000000-0000-4000-8000-000000000003";
const insertReport = "insert into public.feedback_reports (id, title, content) values ($1, $2, $3)";
const readReports = "select id, title, content, created_at from public.feedback_reports order by created_at desc, id desc";

function asUser(userId, statement, params = []) {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${userId ? "authenticated" : "anon"}`);
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [userId ?? ""]);
    return tx.query(statement, params);
  });
}

before(async () => {
  await db.exec(await readFile(new URL("./fixtures/map-access-schema.sql", import.meta.url), "utf8"));
  await db.query("insert into auth.users (id, is_admin) values ($1, false), ($2, true)", [viewer, admin]);
  await db.exec(await readFile(new URL("../supabase/migrations/20261202000000_feedback_reports.sql", import.meta.url), "utf8"));
});

after(() => db.close());

test("ログイン済みユーザーは報告でき、本人の報告も一覧では読めない", async () => {
  const title = "地図が表示されない";
  const content = "マップを開きました。\n地図が白いままです。";
  await asUser(viewer, insertReport, [reportId, title, content]);
  await assert.rejects(asUser(viewer, insertReport, [reportId, title, content]), { code: "23505" });
  assert.deepEqual((await asUser(viewer, readReports)).rows, []);
  assert.deepEqual((await asUser(viewer, "select title from public.feedback_reports where id = $1", [reportId])).rows, []);

  const { rows } = await asUser(admin, readReports);
  assert.equal(rows.length, 1);
  const { created_at, ...report } = rows[0];
  assert.deepEqual(report, { id: reportId, title, content });
  assert.ok(created_at instanceof Date);

  await db.query(`insert into public.feedback_reports (id, title, content, created_at)
    values ($1, '新しい報告', '要望', $2::timestamptz + interval '1 second')`, [newerReportId, created_at]);
  assert.deepEqual((await asUser(admin, readReports)).rows.map((row) => row.id), [newerReportId, reportId]);
});

test("未ログインの送信と閲覧、および送信日時の指定や投稿の変更を拒否する", async () => {
  await assert.rejects(asUser(null, insertReport, [unusedId, "要望", "本文"]), { code: "42501" });
  await assert.rejects(asUser(null, readReports), { code: "42501" });
  await assert.rejects(asUser(viewer, `insert into public.feedback_reports (id, title, content, created_at)
    values ($1, '要望', '本文', now())`, [unusedId]), { code: "42501" });
  await assert.rejects(asUser(viewer, "update public.feedback_reports set title = '変更'"), { code: "42501" });
  await assert.rejects(asUser(viewer, "delete from public.feedback_reports"), { code: "42501" });
});

test("空白だけの入力や上限を超えた入力を API 側でも拒否する", async () => {
  for (const [title, content] of [
    ["", "本文"],
    ["\t\u3000\u00a0", "本文"],
    ["要望", "\n\u2028\ufeff"],
    ["あ".repeat(121), "本文"],
    ["要望", "あ".repeat(4001)],
  ]) {
    await assert.rejects(asUser(viewer, insertReport, [unusedId, title, content]), { code: "23514" });
  }
});
