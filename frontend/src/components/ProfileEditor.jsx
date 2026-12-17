import React, { useEffect, useRef, useState } from "react";
import { Check, Loader2, X } from "lucide-react";

/** How a profile value reads as text. */
export function formatProfileValue(value) {
  if (value === null || value === undefined || value === "") return "";
  if (Array.isArray(value)) return value.join(", ");
  return String(value);
}

export const SOURCE_LABEL = {
  said: "you said",
  inferred: "inferred",
  connector: "from a connector",
  edited: "edited",
};

/** Small tag that says where a value came from; "inferred" stands out so it gets checked. */
export function SourceTag({ source }) {
  if (!source) return null;
  return (
    <span className={`badge ${source === "inferred" ? "badge-warning" : "badge-outline"}`} title="Where this value came from">
      {SOURCE_LABEL[source] || source}
    </span>
  );
}

/**
 * Inline editor for one profile field. Choices are one tap; anything else is a
 * single input. Enter saves, Escape cancels.
 */
export function ProfileValueEditor({ field, onSave, onCancel }) {
  const initial = formatProfileValue(field.value);
  const [draft, setDraft] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const ref = useRef(null);

  useEffect(() => {
    ref.current?.focus();
  }, []);

  const save = async (raw) => {
    const value = raw ?? draft;
    setSaving(true);
    setError("");
    try {
      await onSave(field.kind === "list" ? value.split(",").map((v) => v.trim()).filter(Boolean) : value.trim());
    } catch (err) {
      setError(err?.response?.data?.detail || err?.message || "Could not save.");
      setSaving(false);
    }
  };

  const keys = (e) => {
    if (e.key === "Enter" && !(field.kind === "longtext" && e.shiftKey)) {
      e.preventDefault();
      save();
    }
    if (e.key === "Escape") onCancel();
  };

  return (
    <div className="space-y-2">
      {field.kind === "choice" && field.options?.length > 0 && (
        <div role="group" aria-label={`${field.label} options`} className="flex flex-wrap gap-1.5">
          {field.options.map((opt) => (
            <button
              key={opt}
              type="button"
              disabled={saving}
              onClick={() => save(opt)}
              aria-pressed={initial === opt}
              className={`btn btn-sm ${initial === opt ? "btn-primary" : "btn-secondary"}`}
            >
              {opt}
            </button>
          ))}
        </div>
      )}
      <div className="flex items-start gap-2">
        {field.kind === "longtext" ? (
          <textarea
            ref={ref}
            aria-label={field.label}
            value={draft}
            rows={3}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={keys}
            className="textarea flex-1"
          />
        ) : (
          <input
            ref={ref}
            aria-label={field.label}
            type={field.kind === "number" ? "number" : "text"}
            inputMode={field.kind === "number" ? "numeric" : undefined}
            placeholder={field.kind === "choice" ? "…or type your own" : field.kind === "list" ? "Comma-separated" : ""}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={keys}
            className="input input-sm flex-1"
          />
        )}
        <button type="button" aria-label={`Save ${field.label}`} disabled={saving} onClick={() => save()} className="btn btn-primary btn-sm btn-icon">
          {saving ? <Loader2 className="animate-spin" /> : <Check />}
        </button>
        <button type="button" aria-label="Cancel" onClick={onCancel} className="btn btn-ghost btn-sm btn-icon">
          <X />
        </button>
      </div>
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
    </div>
  );
}
