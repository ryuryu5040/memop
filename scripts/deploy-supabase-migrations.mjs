import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const projectRefs = {
  "refs/heads/staging": "fxkiivksfqdagijlvnpk",
  "refs/heads/main": "ivaqsjybzkprabuzgaor",
};
const publicVisibilityVersion = "20261124085317";
const stagingHistory = new Map([
  [publicVisibilityVersion, "20261126054006"],
  ["20261126000000", "20261126160257"],
  ["20261127000000", "20261129074319"],
  ["20261128000000", "20261129074323"],
  ["20261129000000", "20261129074329"],
]);
const initialVersions = new Set(stagingHistory.keys());
// 通常のリリースに先立って Supabase に適用した報告フォームの履歴名。
const preappliedNames = new Map([
  ["20261202000000", "feedback_reports_20261202000000"],
]);
const migrationsDirectory = new URL("../supabase/migrations/", import.meta.url);

export async function deploySupabaseMigrations({
  ref,
  token,
  baseline = "",
  planOnly = false,
  request = fetch,
}) {
  const projectRef = Object.hasOwn(projectRefs, ref) && projectRefs[ref];
  if (!projectRef || !token) {
    throw new Error("staging または main を選び、SUPABASE_MIGRATIONS_TOKEN を設定してください。");
  }

  const filenames = (await readdir(migrationsDirectory)).filter((file) => file.endsWith(".sql")).sort();
  const migrations = new Map();
  for (const file of filenames) {
    const version = /^(\d{14})_[A-Za-z0-9_-]+\.sql$/.exec(file)?.[1];
    if (!version || migrations.has(version)) {
      throw new Error(`ファイル名またはマイグレーション番号を確認してください: ${file}`);
    }
    migrations.set(version, { version, file, name: `memop_${file.slice(0, -4)}` });
  }
  if (!migrations.has(publicVisibilityVersion)) {
    throw new Error("公開範囲のマイグレーションファイルが見つかりません。");
  }

  const verifiedVersions = new Set(baseline.trim().split(/\s+/).filter(Boolean));
  for (const version of verifiedVersions) {
    if (ref !== "refs/heads/main" || !initialVersions.has(version) || !migrations.has(version)) {
      throw new Error(`SUPABASE_BASELINE_VERSIONS の値を確認してください: ${version}`);
    }
  }

  const endpoint = `https://api.supabase.com/v1/projects/${projectRef}/database/migrations`;
  const headers = { Authorization: `Bearer ${token}` };
  async function readHistory() {
    const response = await request(endpoint, { headers, signal: AbortSignal.timeout(30_000) });
    if (!response.ok) {
      throw new Error(`Supabase の適用履歴を取得できませんでした (HTTP ${response.status})。`);
    }
    const records = await response.json();
    if (!Array.isArray(records) || records.some((record) =>
      typeof record?.version !== "string" || (record.name != null && typeof record.name !== "string"))) {
      throw new Error("Supabase の適用履歴の形式を確認できませんでした。");
    }
    return records;
  }

  console.log(`Supabase プロジェクト ${projectRef} の適用履歴を確認します。`);
  const history = await readHistory();
  const remoteVersions = new Set(history.map(({ version }) => version));
  const remoteNames = new Set(history.map(({ name }) => name));
  const localNames = new Set(Array.from(migrations.values(), ({ name }) => name));
  for (const name of remoteNames) {
    if (name?.startsWith("memop_") && !localNames.has(name)) {
      throw new Error(`DB にあるマイグレーションがこのコミットにありません: ${name}`);
    }
  }

  const pending = [];
  for (const migration of migrations.values()) {
    const { version, name, file } = migration;
    const stagingVersion = ref === "refs/heads/staging" && stagingHistory.get(version);
    const preappliedName = preappliedNames.get(version);
    if (
      remoteVersions.has(version) || remoteNames.has(name) ||
      (preappliedName && remoteNames.has(preappliedName)) ||
      verifiedVersions.has(version) || remoteVersions.has(stagingVersion)
    ) {
      continue;
    }
    if (version === publicVisibilityVersion) {
      throw new Error("公開範囲のSQLの適用履歴を確認できません。docs/supabase-deployment.md の初回設定を確認してください。");
    }
    pending.push(migration);
    console.log(`適用予定: ${file}`);
  }

  if (pending.length === 0) {
    console.log("未適用のマイグレーションはありません。");
  }
  if (planOnly) return;

  for (const { version, file, name } of pending) {
    const query = await readFile(new URL(file, migrationsDirectory), "utf8");
    const idempotencyKey = createHash("sha256").update(`${projectRef}:${version}`).digest("hex");
    const response = await request(endpoint, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
      body: JSON.stringify({ name, query }),
      signal: AbortSignal.timeout(210_000),
    });
    if (!response.ok) {
      throw new Error(`${file} の適用結果を確認できませんでした (HTTP ${response.status})。Supabase の適用履歴とログを確認してください。`);
    }
    if (!(await readHistory()).some((record) => record.name === name)) {
      throw new Error(`${file} が Supabase の適用履歴に見つかりません。後続の適用を中断します。`);
    }
    console.log(`適用済み: ${file}`);
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    await deploySupabaseMigrations({
      ref: process.env.GITHUB_REF,
      token: process.env.SUPABASE_MIGRATIONS_TOKEN,
      baseline: process.env.SUPABASE_BASELINE_VERSIONS,
      planOnly: process.argv.includes("--plan"),
    });
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
