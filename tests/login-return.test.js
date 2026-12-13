import assert from "node:assert/strict";
import { test } from "node:test";
import { getBannedLoginReturn } from "../src/lib/loginReturn.js";

test("Supabase の停止エラーをクエリとフラグメントから消し、共有リンクを保つ", () => {
  assert.deepEqual(getBannedLoginReturn({
    pathname: "/maps/test",
    search: "?share=map-key&error=access_denied&error_code=user_banned&error_description=User+is+banned",
    hash: "#error=access_denied&error_code=user_banned&error_description=User+is+banned&sb=",
  }), { pathname: "/maps/test", search: "share=map-key", hash: "" });
});

test("停止エラーが片方だけに入るコールバックにも対応する", () => {
  assert.deepEqual(getBannedLoginReturn({
    pathname: "/",
    search: "?keep=1",
    hash: "#error_code=user_banned",
  }), { pathname: "/", search: "?keep=1", hash: "" });
  assert.deepEqual(getBannedLoginReturn({
    pathname: "/",
    search: "?error_code=user_banned",
    hash: "#section",
  }), { pathname: "/", search: "", hash: "#section" });
});

test("成功したログインと別の失敗理由は変更しない", () => {
  assert.equal(getBannedLoginReturn({ pathname: "/", search: "?code=success", hash: "" }), null);
  assert.equal(getBannedLoginReturn({
    pathname: "/", search: "", hash: "#error=access_denied&error_code=signup_disabled",
  }), null);
});
