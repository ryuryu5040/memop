import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../lib/supabase.js";

const updateDateFormat = new Intl.DateTimeFormat("ja-JP", { dateStyle: "long", timeZone: "Asia/Tokyo" });

export default function TermsAgreement({ agreedVersion, onChange, disabled, version }) {
  const [latest, setLatest] = useState(null);
  const [request, setRequest] = useState(0);
  const currentVersion = version ?? latest?.version;

  useEffect(() => {
    if (version) return;
    const controller = new AbortController();
    async function loadVersion() {
      const { data, error } = await supabase.rpc("get_legal_documents").abortSignal(controller.signal);
      if (!controller.signal.aborted) {
        setLatest({ version: data?.version, updatedOn: data?.updatedOn, error: Boolean(error || !data) });
      }
    }
    loadVersion();
    return () => controller.abort();
  }, [request, version]);

  useEffect(() => {
    if (currentVersion && agreedVersion && agreedVersion !== currentVersion) onChange(null);
  }, [agreedVersion, currentVersion, onChange]);

  return (
    <div className="space-y-2">
      <p className="text-sm leading-relaxed text-sub">
        <Link to="/terms" target="_blank" rel="noopener" className="text-accent-strong underline">利用規約</Link>
        と
        <Link to="/privacy" target="_blank" rel="noopener" className="text-accent-strong underline">プライバシーポリシー</Link>
        をご確認ください。{currentVersion && `（版 ${currentVersion}）`}
      </p>
      {latest?.version && (
        <p className="text-sm text-sub">
          更新日 {latest.updatedOn
            ? <time dateTime={latest.updatedOn}>{updateDateFormat.format(new Date(latest.updatedOn))}</time>
            : "未記録"}
        </p>
      )}
      {!currentVersion && latest?.error && (
        <div className="space-y-2">
          <p role="alert" className="text-sm text-danger">現在の規約を確認できませんでした。</p>
          <button type="button" className="btn btn-sm" onClick={() => {
            setLatest(null);
            setRequest((previous) => previous + 1);
          }}>再読み込み</button>
        </div>
      )}
      <label className="flex min-h-10 items-center gap-2 text-sm text-ink">
        <input type="checkbox" className="size-4 accent-accent" checked={Boolean(currentVersion && agreedVersion === currentVersion)}
          disabled={disabled || !currentVersion} onChange={(event) => onChange(event.target.checked ? currentVersion : null)} />
        利用規約に同意する
      </label>
    </div>
  );
}
