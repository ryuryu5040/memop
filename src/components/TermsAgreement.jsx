import { Link } from "react-router-dom";

export default function TermsAgreement({ checked, onChange, disabled }) {
  return (
    <div className="space-y-2">
      <p className="text-sm leading-relaxed text-sub">
        <Link to="/terms" target="_blank" rel="noopener" className="text-accent-strong underline">利用規約</Link>
        と
        <Link to="/privacy" target="_blank" rel="noopener" className="text-accent-strong underline">プライバシーポリシー</Link>
        をご確認ください。
      </p>
      <label className="flex min-h-10 items-center gap-2 text-sm text-ink">
        <input type="checkbox" className="size-4 accent-accent" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
        利用規約に同意する
      </label>
    </div>
  );
}
