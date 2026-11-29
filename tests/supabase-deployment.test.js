import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import test from "node:test";
import { deploySupabaseMigrations } from "../scripts/deploy-supabase-migrations.mjs";

const staging = "refs/heads/staging";
const production = "refs/heads/main";
const visibilityVersion = "20261124085317";
const firstReleaseVersion = "20261126000000";
const releaseNames = (await readdir(new URL("../supabase/migrations/", import.meta.url)))
  .filter((file) => file.endsWith(".sql") && file > visibilityVersion)
  .sort()
  .filter((file) => !file.startsWith(visibilityVersion))
  .map((file) => `memop_${file.slice(0, -4)}`);

function migrationApi(history = []) {
  const records = [...history];
  const attempts = [];
  let failNext;
  return {
    attempts,
    failOn(name) {
      failNext = name;
    },
    async request(url, options) {
      if (options.method !== "POST") return Response.json(records);
      const { name, query } = JSON.parse(options.body);
      assert.match(options.headers["Idempotency-Key"], /^[a-f0-9]{64}$/);
      assert.ok(query.trim());
      attempts.push(name);
      if (name === failNext) {
        failNext = undefined;
        return new Response("", { status: 500 });
      }
      records.push({ version: String(20261129120000 + records.length), name });
      return Response.json({});
    },
  };
}

test("staging recognizes the already-applied SQL recorded under historical versions", async () => {
  const historicalVersions = [
    "20261126054006", "20261126054117", "20261126160257",
    "20261129074319", "20261129074323", "20261129074329",
  ];
  const api = migrationApi(historicalVersions.map((version) => ({ version })));
  await deploySupabaseMigrations({ ref: staging, token: "test", request: api.request });
  assert.deepEqual(api.attempts, releaseNames.filter((name) => name > "memop_20261129000000_pin_ratings"));
});

test("production plans against the verified baseline and resumes after a failed file", async () => {
  const api = migrationApi();
  const options = { ref: production, token: "test", baseline: visibilityVersion, request: api.request };
  await deploySupabaseMigrations({ ...options, planOnly: true });
  assert.deepEqual(api.attempts, []);

  api.failOn(releaseNames[1]);
  await assert.rejects(deploySupabaseMigrations(options), /HTTP 500/);
  assert.deepEqual(api.attempts, releaseNames.slice(0, 2));
  await deploySupabaseMigrations(options);
  await deploySupabaseMigrations(options);
  assert.deepEqual(api.attempts, [...releaseNames.slice(0, 2), ...releaseNames.slice(1)]);
});

test("a feedback migration applied before release is not applied a second time", async () => {
  const history = [{ version: "20261129123000", name: "feedback_reports_20261202000000" }];
  const api = migrationApi(history);
  await deploySupabaseMigrations({ ref: production, token: "test", baseline: visibilityVersion, request: api.request });
  assert.deepEqual(api.attempts, releaseNames.filter((name) => name !== "memop_20261202000000_feedback_reports"));
});

test("missing baseline, feature branches, and stale commits cannot write to the DB", async () => {
  const api = migrationApi([{ version: firstReleaseVersion }]);
  const options = { ref: production, token: "test", request: api.request };
  await assert.rejects(deploySupabaseMigrations(options), /公開範囲/);
  await assert.rejects(deploySupabaseMigrations({ ...options, ref: "refs/heads/feature" }), /staging または main/);

  const newerApi = migrationApi([{ version: "20400101000000", name: "memop_20400101000000_newer" }]);
  await assert.rejects(
    deploySupabaseMigrations({ ...options, baseline: visibilityVersion, request: newerApi.request }),
    /このコミットにありません/,
  );
  assert.deepEqual(api.attempts, []);
  assert.deepEqual(newerApi.attempts, []);
});
