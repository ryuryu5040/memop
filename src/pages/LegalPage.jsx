import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import Icon from "../components/Icon.jsx";
import Loading from "../components/Loading.jsx";
import { defaultLegalDocuments } from "../lib/legalDocuments.js";
import { renderTextWithLinks } from "../lib/linkify.jsx";
import { supabase } from "../lib/supabase.js";
import { showToast } from "../lib/toast.js";

const feedbackLabel = "「要望・不具合報告」";
const email = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
const legalLinks = /(「要望・不具合報告」|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})/gi;

function LegalParagraph({ text }) {
  return (
    <p className="wrap-anywhere whitespace-pre-line">
      {text.split(legalLinks).map((part, index) => {
        if (part === feedbackLabel) return <Link key={index} to="/feedback" className="text-accent-strong underline">{part}</Link>;
        if (email.test(part)) return <a key={index} href={`mailto:${part}`} className="text-accent-strong underline">{part}</a>;
        return <span key={index}>{renderTextWithLinks(part)}</span>;
      })}
    </p>
  );
}

export default function LegalPage({ privacy = false, isAdmin = false, onPublish }) {
  const kind = privacy ? "privacy" : "terms";
  const title = privacy ? "プライバシーポリシー" : "利用規約";
  const [published, setPublished] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [reload, setReload] = useState(0);
  const [draft, setDraft] = useState(null);
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  const nextSectionKey = useRef(0);
  const sections = published?.documents[kind] ?? defaultLegalDocuments[kind];
  const editing = isAdmin && draft !== null;

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const { data, error } = await supabase.rpc("get_legal_documents").abortSignal(controller.signal);
      if (controller.signal.aborted) return;
      if (error || !data) setLoadError(true);
      else setPublished(data);
    }
    load();
    return () => controller.abort();
  }, [reload]);

  function startEditing() {
    setSaveError("");
    setDraft(sections.map((section) => ({ ...section, key: nextSectionKey.current++ })));
  }

  function appendSection() {
    const section = { key: nextSectionKey.current++, title: "", body: "" };
    setDraft((current) => [...current, section]);
  }

  function updateSection(key, field, value) {
    setDraft((current) => current.map((section) => section.key === key ? { ...section, [field]: value } : section));
  }

  async function publish(event) {
    event.preventDefault();
    if (!editing || saving) return;
    const content = draft.map(({ title, body }) => ({ title: title.trim(), body: body.trim() }));
    if (content.some((section) => !section.title || !section.body)) {
      setSaveError("各項目の見出しと本文を入力してください。");
      return;
    }
    if (JSON.stringify(content) === JSON.stringify(sections.map(({ title, body }) => ({ title, body })))) {
      setDraft(null);
      return;
    }

    setSaving(true);
    setSaveError("");
    const { data, error } = await supabase.rpc("save_legal_document", {
      document_kind: kind,
      expected_revision: published.revision,
      sections: content,
    });
    setSaving(false);
    if (error || !data) {
      setSaveError(!data && !error
        ? "他の更新が先に公開されました。編集内容を控えてからページを読み込み直してください。"
        : "公開できませんでした。内容と管理者権限を確認して、もう一度お試しください。");
      return;
    }
    setPublished(data);
    setDraft(null);
    onPublish();
    showToast("変更を公開しました。");
  }

  return (
    <div className="h-full overflow-auto px-4 py-8 sm:py-12">
      <article className="mx-auto max-w-2xl space-y-6 leading-relaxed text-ink">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold">{title}</h1>
          {isAdmin && published && !editing && (
            <button type="button" className="btn-icon" aria-label={`${title}を編集`} onClick={startEditing}>
              <Icon name="edit" />
            </button>
          )}
        </div>
        {loadError ? (
          <div className="space-y-2">
            <p role="alert" className="notice-error">内容を読み込めませんでした。</p>
            <button type="button" className="btn" onClick={() => {
              setLoadError(false);
              setReload((current) => current + 1);
            }}>再読み込み</button>
          </div>
        ) : !published ? <Loading /> : (
          <>
            <p className="text-sm text-sub">版 {published.version}</p>
            {editing ? (
              <form onSubmit={publish} className="space-y-4">
                <p className="text-sm text-sub">保存すると新しい版として公開され、利用者は最新版への同意が必要になります。</p>
                {draft.map((section, index) => (
                  <fieldset key={section.key} className="space-y-3 rounded-xl border border-line bg-surface p-4" disabled={saving}>
                    <legend className="px-2 text-sm font-bold">項目 {index + 1}</legend>
                    <label className="block text-sm font-medium">
                      見出し
                      <input className="field mt-1" value={section.title} maxLength={100} required onChange={(event) => updateSection(section.key, "title", event.target.value)} />
                    </label>
                    <label className="block text-sm font-medium">
                      本文
                      <textarea className="field mt-1 resize-y" rows={5} value={section.body} maxLength={8000} required onChange={(event) => updateSection(section.key, "body", event.target.value)} />
                    </label>
                    <button type="button" className="btn btn-sm btn-danger" disabled={draft.length === 1} onClick={() => setDraft((current) => current.filter(({ key }) => key !== section.key))}>項目を削除</button>
                  </fieldset>
                ))}
                <button type="button" className="btn" disabled={saving || draft.length >= 30} onClick={appendSection}>項目を追加</button>
                {saveError && <p role="alert" className="notice-error">{saveError}</p>}
                <div className="flex flex-wrap gap-2">
                  <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? "公開中…" : "保存して公開"}</button>
                  <button type="button" className="btn" disabled={saving} onClick={() => setDraft(null)}>キャンセル</button>
                </div>
              </form>
            ) : (
              sections.map(({ title: heading, body }, index) => (
                <section key={index} className="space-y-2">
                  <h2 className="wrap-anywhere text-lg font-bold">{heading}</h2>
                  {body.split(/\n\s*\n/).map((paragraph, paragraphIndex) => <LegalParagraph key={paragraphIndex} text={paragraph} />)}
                </section>
              ))
            )}
          </>
        )}
        <nav aria-label="関連ページ" className="flex flex-wrap gap-4 text-sm">
          <Link to={privacy ? "/terms" : "/privacy"} className="text-accent-strong underline">{privacy ? "利用規約" : "プライバシーポリシー"}</Link>
          <Link to="/" className="text-accent-strong underline">ホーム</Link>
        </nav>
      </article>
    </div>
  );
}
