import { supabase } from "./supabase.js";
import { canManageContent } from "./mapAccess.js";
import { currentFolderShare } from "./folderShareAccess.js";

export const FOLDER_VISIBILITIES = [
  { value: "public", label: "公開", description: "公開一覧に掲載され、誰でも閲覧できます。" },
  { value: "unlisted", label: "URL限定公開", description: "公開一覧には掲載されず、共有URLを知っている人が閲覧できます。" },
  { value: "private", label: "非公開", description: "作成者と管理者だけが閲覧できます。" },
];

// 一覧に取得できたフォルダには、すでにDBの閲覧条件が適用されている。
export function canEditFolder(folder, userId, isAdmin) {
  return canManageContent(folder, userId, isAdmin)
    || Boolean(folder && userId && folder.visibility !== "private" && folder.shared_role === "editor");
}

export function getFolderMapCreationPath(folder) {
  const params = new URLSearchParams({ folder: folder.id });
  const share = currentFolderShare();
  if (folder.visibility === "unlisted" && share?.folderId === folder.id) params.set("share", share.token);
  return `/maps/new?${params}`;
}

export async function getFolderShareUrl(folder) {
  const url = new URL(`/folders/${folder.id}`, window.location.origin);
  if (folder.visibility === "public") return url.href;
  if (folder.visibility !== "unlisted") throw new Error("非公開フォルダは共有できません。");

  const { data: token, error } = await supabase.rpc("get_folder_share_token", { target_folder_id: folder.id });
  if (error || !token) throw new Error("共有URLを取得できませんでした。");
  url.searchParams.set("share", token);
  return url.href;
}
