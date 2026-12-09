export default function EditableSection({ index, saving, canRemove, onRemove, children }) {
  return (
    <fieldset className="space-y-3 rounded-xl border border-line bg-surface p-4" disabled={saving}>
      <legend className="px-2 text-sm font-bold">項目 {index + 1}</legend>
      {children}
      {onRemove && (
        <button type="button" className="btn btn-sm btn-danger" disabled={!canRemove} onClick={onRemove}>
          項目を削除
        </button>
      )}
    </fieldset>
  );
}
