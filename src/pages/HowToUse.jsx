import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import EditableSection from "../components/EditableSection.jsx";
import Icon from "../components/Icon.jsx";
import { defaultGuideText, guideSections } from "../lib/howToUseContent.js";
import { loginGuidePreference } from "../lib/loginGuide.js";
import { supabase } from "../lib/supabase.js";
import { showToast } from "../lib/toast.js";

const guideColumns = "content,revision,hidden_sections,custom_sections";
const guideSectionClass = "rounded-2xl border border-line bg-surface p-5 sm:p-6";
const paragraphClass = "mt-3 whitespace-pre-line break-words leading-7 text-sub";
const listClass = "mt-3 list-disc space-y-2 pl-6 leading-7 text-sub";
const feedbackLabel = "要望・不具合報告";
const descriptionKey = (id) => `${id}:description`;

function loadGuide() {
  return supabase.from("how_to_use_guide").select(guideColumns).eq("id", true);
}

function GuideFeedback({ text }) {
  const index = text.indexOf(feedbackLabel);
  const link = <Link to="/feedback" className="font-semibold underline">{feedbackLabel}</Link>;

  if (index === -1) {
    return <p className={paragraphClass}>{text}{" "}{link}</p>;
  }

  return (
    <p className={paragraphClass}>
      {text.slice(0, index)}{link}{text.slice(index + feedbackLabel.length)}
    </p>
  );
}

function GuideSectionContent({ fields, values }) {
  if (fields[0].id === "shareIntro") {
    const [intro, ...details] = fields;
    const instructions = details.pop();
    return (
      <>
        <p className={paragraphClass}>{values[intro.id]}</p>
        <ul className={listClass}>
          {details.map(({ id, label }) => (
            <li key={id} className="whitespace-pre-line break-words">
              <strong className="text-ink">{label}：</strong>{values[id]}
            </li>
          ))}
        </ul>
        <p className={paragraphClass}>{values[instructions.id]}</p>
      </>
    );
  }

  return fields.map(({ id, list }) => {
    const value = values[id];
    if (id === "feedback") return <GuideFeedback key={id} text={value} />;
    if (list) {
      return (
        <ul key={id} className={listClass}>
          {value.split("\n").filter((line) => line.trim()).map((line, index) => (
            <li key={index} className="break-words">{line}</li>
          ))}
        </ul>
      );
    }
    return <p key={id} className={paragraphClass}>{value}</p>;
  });
}

function combineGuideDescription(fields, values) {
  if (fields[0].id === "shareIntro") {
    const [intro, ...details] = fields;
    const instructions = details.pop();
    const options = details.map(({ id, label }) => `- ${label}：${values[id]}`).join("\n");
    return [values[intro.id], options, values[instructions.id]].join("\n\n");
  }

  return fields.map(({ id, list }) => {
    const text = values[id];
    if (list) return text.split("\n").filter((line) => line.trim()).map((line) => `- ${line}`).join("\n");
    if (id === "feedback" && !text.includes(feedbackLabel)) return `${text} ${feedbackLabel}`;
    return text;
  }).join("\n\n");
}

function GuideDescription({ text }) {
  return text.split(/\n[ \t]*\n/).map((paragraph, index) => {
    const lines = paragraph.split("\n");
    if (lines.every((line) => line.startsWith("- "))) {
      return (
        <ul key={index} className={listClass}>
          {lines.map((line, lineIndex) => <li key={lineIndex} className="break-words">{line.slice(2)}</li>)}
        </ul>
      );
    }
    if (paragraph.includes(feedbackLabel)) return <GuideFeedback key={index} text={paragraph} />;
    return <p key={index} className={paragraphClass}>{paragraph}</p>;
  });
}

function GuideField({ label, value, onChange, multiline = false, disabled }) {
  const props = {
    value,
    onChange: (event) => onChange(event.target.value),
    className: "field mt-1",
    maxLength: multiline ? 16000 : 100,
    required: true,
    disabled,
  };
  return (
    <label className="block text-sm font-medium text-ink">
      {label}
      {multiline ? <textarea {...props} rows={5} /> : <input {...props} type="text" />}
    </label>
  );
}

export default function HowToUse({ currentUser, isAdmin }) {
  const returnTo = useLocation().state?.returnTo;
  const [pendingPreference, setPendingPreference] = useState(null);
  const [guide, setGuide] = useState(null);
  const [editor, setEditor] = useState(null);
  const [opening, setOpening] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const hideOnLogin = currentUser?.user_metadata?.[loginGuidePreference] === true;
  const editing = Boolean(isAdmin && editor);
  const values = editing ? editor.values : { ...defaultGuideText, ...guide?.content };
  const layout = editing ? editor : guide;
  const visibleSections = guideSections.filter(({ id }) => !layout?.hidden_sections.includes(id));
  const customSections = layout?.custom_sections ?? [];
  const canRemoveSection = visibleSections.length + customSections.length > 1;

  useEffect(() => {
    const controller = new AbortController();
    async function readGuide() {
      const { data, error } = await loadGuide().abortSignal(controller.signal).maybeSingle();
      if (!controller.signal.aborted && !error && data) setGuide((current) => current ?? data);
    }
    readGuide();
    return () => controller.abort();
  }, []);

  async function handleLoginGuidePreference(event) {
    const checked = event.target.checked;
    setPendingPreference(checked);
    try {
      const { error } = await supabase.auth.updateUser({ data: { [loginGuidePreference]: checked } });
      if (error) throw error;
    } catch {
      showToast("表示設定を保存できませんでした。もう一度お試しください。", { tone: "error" });
    } finally {
      setPendingPreference(null);
    }
  }

  async function startEditing() {
    setOpening(true);
    const { data, error } = await loadGuide().maybeSingle();
    setOpening(false);
    if (error || !data) {
      showToast("使い方の内容を読み込めませんでした。もう一度お試しください。", { tone: "error" });
      return;
    }
    setGuide(data);
    setSaveError("");
    const values = { ...defaultGuideText, ...data.content };
    for (const { id, fields } of guideSections) {
      values[descriptionKey(id)] ??= combineGuideDescription(fields, values);
    }
    setEditor({ ...data, values });
  }

  function updateField(id, value) {
    setEditor((current) => ({ ...current, values: { ...current.values, [id]: value } }));
  }

  function addSection() {
    setEditor((current) => {
      const id = Math.max(0, ...current.custom_sections.map((section) => section.id)) + 1;
      return { ...current, custom_sections: [...current.custom_sections, { id, title: "", body: "" }] };
    });
  }

  function hideSection(id) {
    setEditor((current) => ({ ...current, hidden_sections: [...current.hidden_sections, id] }));
  }

  function updateCustomSection(id, field, value) {
    setEditor((current) => ({
      ...current,
      custom_sections: current.custom_sections.map((section) =>
        section.id === id ? { ...section, [field]: value } : section),
    }));
  }

  function removeCustomSection(id) {
    setEditor((current) => ({ ...current, custom_sections: current.custom_sections.filter((section) => section.id !== id) }));
  }

  async function saveGuide(event) {
    event.preventDefault();
    if (!editing || saving) return;
    const fieldIds = ["title", ...visibleSections.flatMap(({ id }) => [id, descriptionKey(id)])];
    const fields = fieldIds.map((id) => [id, editor.values[id].trim()]);
    const custom = customSections.map(({ id, title, body }) => ({ id, title: title.trim(), body: body.trim() }));
    if (fields.some(([, text]) => !text) || custom.some(({ title, body }) => !title || !body)) {
      setSaveError("空欄の項目に内容を入力してください。");
      return;
    }

    setSaving(true);
    setSaveError("");
    // 旧形式で保存済みの説明を基準にし、変更した説明だけを上書きする。
    const previousValues = { ...defaultGuideText, ...editor.content };
    const defaults = { ...defaultGuideText };
    for (const { id, fields } of visibleSections) {
      defaults[descriptionKey(id)] = combineGuideDescription(fields, previousValues).trim();
    }
    const content = { ...editor.content };
    for (const [id, text] of fields) {
      if (text === defaults[id]) {
        delete content[id];
      } else {
        content[id] = text;
      }
    }
    const { data, error } = await supabase
      .from("how_to_use_guide")
      .update({ content, hidden_sections: editor.hidden_sections, custom_sections: custom, revision: editor.revision + 1 })
      .eq("id", true)
      .eq("revision", editor.revision)
      .select(guideColumns)
      .maybeSingle();
    setSaving(false);
    if (error) {
      setSaveError("変更を保存できませんでした。もう一度お試しください。");
      return;
    }
    if (!data) {
      setSaveError("保存できませんでした。他の管理者が更新した場合は、編集内容を控え、キャンセルしてから開き直してください。");
      return;
    }
    setGuide(data);
    setEditor(null);
    showToast("使い方を更新しました。");
  }

  return (
    <div className="mx-auto h-full w-full max-w-4xl overflow-y-auto px-4 py-8 sm:px-6">
      <form onSubmit={saveGuide}>
        <div className="mb-8">
          {editing ? (
            <GuideField label="ページのタイトル" value={values.title} onChange={(value) => updateField("title", value)} disabled={saving} />
          ) : (
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold text-ink sm:text-3xl">{values.title}</h1>
              {isAdmin && (
                <button type="button" className="btn-icon" aria-label="使い方を編集" title="使い方を編集" onClick={startEditing} disabled={opening}>
                  <Icon name="edit" />
                </button>
              )}
            </div>
          )}
          {currentUser && !editing && (
            <div className="mt-3">
              <label className="flex min-h-10 w-fit items-center gap-2 text-sm text-ink">
                <input
                  type="checkbox"
                  className="size-4 accent-accent"
                  checked={pendingPreference ?? hideOnLogin}
                  disabled={pendingPreference !== null}
                  onChange={handleLoginGuidePreference}
                  aria-describedby="login-guide-preference-note"
                />
                次のログインからは表示しない
              </label>
              <p id="login-guide-preference-note" className="text-sm text-sub">
                （この画面は右上のメニューからいつでも確認できます）
              </p>
            </div>
          )}
        </div>

        <div className="space-y-6">
          {editing ? (
            <>
              {visibleSections.map(({ id }, index) => (
                <EditableSection key={id} index={index} saving={saving} canRemove={canRemoveSection} onRemove={() => hideSection(id)}>
                  <GuideField label="見出し" value={values[id]} onChange={(value) => updateField(id, value)} />
                  <GuideField label="説明" value={values[descriptionKey(id)]} onChange={(value) => updateField(descriptionKey(id), value)} multiline />
                </EditableSection>
              ))}
              {customSections.map(({ id, title, body }, index) => (
                <EditableSection key={id} index={visibleSections.length + index} saving={saving} canRemove={canRemoveSection} onRemove={() => removeCustomSection(id)}>
                  <GuideField label="見出し" value={title} onChange={(value) => updateCustomSection(id, "title", value)} />
                  <GuideField label="説明" value={body} onChange={(value) => updateCustomSection(id, "body", value)} multiline />
                </EditableSection>
              ))}
              <button type="button" className="btn" disabled={saving || customSections.length >= 30} onClick={addSection}>項目を追加</button>
            </>
          ) : (
            <>
              {visibleSections.map(({ id, icon, fields, link }) => (
                <section key={id} aria-labelledby={id} className={guideSectionClass}>
                  <h2 id={id} className="break-words text-xl font-bold text-ink">
                    {icon && <span aria-hidden="true" className="mr-2">{icon}</span>}
                    {values[id]}
                  </h2>
                  {values[descriptionKey(id)] == null
                    ? <GuideSectionContent fields={fields} values={values} />
                    : <GuideDescription text={values[descriptionKey(id)]} />}
                  {link && (
                    <Link to={link.to} state={link.to === "/settings/profile" ? { fromGuide: true, returnTo } : undefined} className={link.className}>
                      {link.label}
                    </Link>
                  )}
                </section>
              ))}
              {customSections.map(({ id, title, body }) => (
                <section key={id} aria-labelledby={`custom-guide-${id}`} className={guideSectionClass}>
                  <h2 id={`custom-guide-${id}`} className="wrap-anywhere text-xl font-bold text-ink">{title}</h2>
                  <p className={paragraphClass}>{body}</p>
                </section>
              ))}
            </>
          )}
        </div>

        <div className="mt-8">
          {editing ? (
            <>
              {saveError && <p role="alert" className="mb-3 text-sm text-danger">{saveError}</p>}
              <div className="flex flex-wrap gap-2">
                <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? "保存中…" : "保存"}</button>
                <button type="button" className="btn" disabled={saving} onClick={() => setEditor(null)}>キャンセル</button>
              </div>
            </>
          ) : (
            <Link to={returnTo || "/"} className="btn btn-primary">戻る</Link>
          )}
        </div>
      </form>
    </div>
  );
}
