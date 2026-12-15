import { useState } from "react";
import { supabase } from "../lib/supabase.js";
import { FOLDER_VISIBILITIES } from "../lib/folderAccess.js";
import MapVisibilitySelect from "./MapVisibilitySelect.jsx";

export function FolderSharedRoleSelect({ id, value, onChange, disabled }) {
  return (
    <div className="mt-3">
      <label htmlFor={id} className="label">ほかのユーザーの権限</label>
      <select id={id} className="field mt-1" value={value} onChange={(event) => onChange(event.target.value)}
        aria-describedby={id + "-description"} disabled={disabled}>
        <option value="viewer">閲覧者</option>
        <option value="editor">編集者</option>
      </select>
      <p id={id + "-description"} className="mt-1.5 text-sm text-sub">
        {value === "editor"
          ? "フォルダを閲覧できる人は、ログインすると名前の変更やマップ・子フォルダの追加ができます。"
          : "公開範囲に応じてほかの人が閲覧できます。フォルダを編集できるのは作成者と管理者です。"}
      </p>
    </div>
  );
}

export default function FolderSettings({ folder, showFolderName, onSaved, onClose }) {
  const [draftVisibility, setVisibility] = useState(null);
  const [draftRole, setRole] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const visibility = draftVisibility ?? folder.visibility;
  const sharedRole = visibility === "private" ? "viewer" : draftRole ?? folder.shared_role;
  const changed = visibility !== folder.visibility || sharedRole !== folder.shared_role;

  async function saveSettings(event) {
    event.preventDefault();
    if (busy || !changed) return;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const { data, error } = await supabase.from("folders")
        .update({ visibility, shared_role: sharedRole }).eq("id", folder.id)
        .eq("visibility", folder.visibility).eq("shared_role", folder.shared_role).select().maybeSingle();
      if (error || !data) throw new Error();
      onSaved(data);
      setVisibility(null);
      setRole(null);
      setStatus("フォルダ設定を保存しました。");
    } catch {
      setError("フォルダ設定を保存できませんでした。再読み込みして現在の設定を確認してください。");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-4 max-w-2xl space-y-4 rounded-xl border border-line bg-surface p-4" aria-labelledby="folder-settings-heading">
      <div className="flex items-center justify-between gap-2">
        <h3 id="folder-settings-heading" className="font-bold text-ink">フォルダ設定</h3>
        <button type="button" className="btn btn-sm" onClick={onClose} disabled={busy} autoFocus>閉じる</button>
      </div>
      {showFolderName && <p className="break-words text-sm text-sub">{folder.name}</p>}
      <form onSubmit={saveSettings}>
        <MapVisibilitySelect id="folder-visibility" value={visibility} onChange={setVisibility}
          disabled={busy} options={FOLDER_VISIBILITIES} />
        {visibility !== "private" && <FolderSharedRoleSelect id="folder-shared-role" value={sharedRole} onChange={setRole} disabled={busy} />}
        {folder.visibility !== "unlisted" && visibility === "unlisted" && (
          <p className="mt-2 text-sm text-sub">URL限定公開にすると、新しい共有URLが発行されます。以前に保存した人にも新しいURLを共有してください。</p>
        )}
        {folder.visibility === "unlisted" && visibility === "private" && (
          <p className="mt-2 text-sm text-sub">非公開にすると、これまでの共有URLは使えなくなります。</p>
        )}
        <button type="submit" className="btn btn-primary mt-3" disabled={busy || !changed}>設定を保存</button>
      </form>
      {error && <p role="alert" className="notice-error">{error}</p>}
      {status && <p role="status" className="text-sm text-sub">{status}</p>}
    </section>
  );
}
