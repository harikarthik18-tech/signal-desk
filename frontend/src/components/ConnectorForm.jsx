import React, { useState } from "react";
import { Loader2 } from "lucide-react";

/**
 * The few values one connector needs. Secrets are never shown back: when a
 * secret is already stored, leaving the field blank keeps it.
 */
export function ConnectorFields({ connector, values, onChange, editing = false }) {
  return (
    <div className="space-y-2">
      {connector.fields.map((f) => {
        const id = `conn-${connector.type}-${f.key}`;
        const keepHint = editing && f.secret && connector.credential_hint;
        return (
          <div key={f.key}>
            <label htmlFor={id} className="field-label">
              {f.label}
            </label>
            <input
              id={id}
              type={f.secret ? "password" : "text"}
              autoComplete="off"
              placeholder={keepHint ? `Leave blank to keep ${connector.credential_hint}` : f.placeholder}
              value={values[f.key] ?? ""}
              onChange={(e) => onChange({ ...values, [f.key]: e.target.value })}
              className="input input-sm"
            />
          </div>
        );
      })}
    </div>
  );
}

/** Connect (or edit) one connector in place, inside its card. */
export function ConnectorForm({ connector, editing = false, onSubmit, onCancel }) {
  const [values, setValues] = useState(() => (editing ? { ...connector.settings } : {}));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const payload = Object.fromEntries(Object.entries(values).filter(([, v]) => String(v ?? "").trim() !== "" || !editing));
      await onSubmit(payload);
    } catch (err) {
      setError(err?.response?.data?.detail || err?.message || "Could not connect.");
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <ConnectorFields connector={connector} values={values} onChange={setValues} editing={editing} />
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className="btn btn-primary btn-sm">
          {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
          {editing ? "Save" : `Connect ${connector.name}`}
        </button>
        <button type="button" onClick={onCancel} className="btn btn-ghost btn-sm">
          Cancel
        </button>
      </div>
    </form>
  );
}
