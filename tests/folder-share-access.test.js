import assert from "node:assert/strict";
import { test } from "node:test";
import { folderHref, folderShareHeaders } from "../src/lib/folderShareAccess.js";

const folderId = "00000000-0000-4000-8000-000000000001";
const otherFolderId = "00000000-0000-4000-8000-000000000002";
const token = "00000000-0000-4000-8000-000000000003";
const share = { folderId, token };

test("共有キーはマップが所属する共有フォルダの取得と戻りリンクに使う", () => {
  assert.deepEqual(folderShareHeaders(folderId, share), {
    "x-folder-share-id": folderId,
    "x-folder-share-token": token,
  });
  assert.equal(folderHref(folderId, share), `/folders/${folderId}?share=${token}`);
});

test("別フォルダや無効な共有情報にはキーを添付しない", () => {
  assert.deepEqual(folderShareHeaders(otherFolderId, share), {});
  assert.equal(folderHref(otherFolderId, share), `/folders/${otherFolderId}`);
  assert.deepEqual(folderShareHeaders(folderId, { ...share, token: "invalid" }), {});
  assert.deepEqual(folderShareHeaders(null, share), {});
});
