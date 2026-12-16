import React, { useEffect, useState } from "react";
import { AlertTriangle, Download, ShieldCheck, Trash2 } from "lucide-react";
import { fetchGuardrailStatus, scanPiiText } from "../api/client";
import { CardHeader, Notice, PageHeader, PiiGuardNotice } from "../components/ui";
import { useAuth } from "../context/AuthContext";
import { scanClientPii } from "../lib/piiGuard";
import { KEYS, loadSettings, saveSettings } from "../lib/researchStore";

const NOTIFICATION_OPTIONS = [
  { key: "researchCompleted", label: "Research completed" },
  { key: "researchFailed", label: "Research failed" },
  { key: "newFindings", label: "New findings awaiting review" },
  { key: "reports", label: "Reports generated" },
  { key: "reviewRequired", label: "Human review required" },
];

export function SettingsPage() {
  const { user, logout } = useAuth();
  const [settings, setSettings] = useState(() => loadSettings());
  const [notice, setNotice] = useState("");
  const [pw, setPw] = useState({ current: "", next: "", confirm: "" });
  const [pwError, setPwError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [guardStatus, setGuardStatus] = useState(null);
  const [scanInput, setScanInput] = useState("");
  const [scanResult, setScanResult] = useState(null);
  const [scanning, setScanning] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve()
      .then(() => fetchGuardrailStatus?.())
      .then((res) => {
        if (!cancelled && res) setGuardStatus(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const handlePiiScan = async (e) => {
    e.preventDefault();
    if (!scanInput.trim() || scanning) return;
    setScanning(true);
    try {
      const res = await scanPiiText(scanInput);
      setScanResult(res);
    } catch {
      const local = scanClientPii(scanInput);
      setScanResult({
        has_pii: local.detected,
        mode: "redact",
        sanitized_text: local.sanitizedText,
        summary: local.summary,
        findings: [],
      });
    } finally {
      setScanning(false);
    }
  };

  const update = (next) => {
    setSettings(next);
    saveSettings(next);
    setNotice("Settings saved.");
  };

  const handlePassword = (e) => {
    e.preventDefault();
    setPwError("");
    if (pw.next.length < 8) return setPwError("New password must be at least 8 characters.");
    if (pw.next !== pw.confirm) return setPwError("New password and confirmation do not match.");
    setPw({ current: "", next: "", confirm: "" });
    setNotice("Password change validated locally. Connect the backend auth endpoint to apply it server-side.");
  };

  const handleExport = () => {
    const dump = {};
    for (const key of Object.values(KEYS)) {
      try {
        const raw = localStorage.getItem(key);
        if (raw) dump[key] = JSON.parse(raw);
      } catch {
        /* skip unreadable */
      }
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(dump, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "signaldesk-my-data.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleDelete = () => {
    for (const key of Object.values(KEYS)) {
      try { localStorage.removeItem(key); } catch { /* ignore */ }
    }
    logout();
  };

  return (
    <div className="page">
      <PageHeader title="Settings" />

      {notice && <Notice tone="success">{notice}</Notice>}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card">
          <CardHeader title="Account" />
          <div className="card-body">
            <p className="text-sm text-fg-muted">Signed in as</p>
            <p className="mt-0.5 font-medium text-fg">{user?.full_name || "SignalDesk founder"}</p>
            <p className="text-sm text-fg-muted">{user?.email}</p>
          </div>
          <form className="space-y-4 border-t border-line px-4 py-4 sm:px-6 sm:py-6" onSubmit={handlePassword}>
            <h3 className="text-sm font-medium text-fg">Change password</h3>
            <div>
              <label htmlFor="settings-current-password" className="field-label">Current password</label>
              <input id="settings-current-password" type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} className="input" />
            </div>
            <div>
              <label htmlFor="settings-new-password" className="field-label">New password</label>
              <input id="settings-new-password" type="password" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} className="input" aria-describedby="settings-new-password-hint" />
              <p id="settings-new-password-hint" className="field-hint">At least 8 characters.</p>
            </div>
            <div>
              <label htmlFor="settings-confirm-password" className="field-label">Confirm new password</label>
              <input id="settings-confirm-password" type="password" autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} className="input" />
            </div>
            {pwError && (
              <p role="alert" className="field-error">
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                {pwError}
              </p>
            )}
            <button type="submit" className="btn btn-primary">
              Change password
            </button>
          </form>
        </section>

        <section className="card">
          <CardHeader title="AI provider & models" />
          <div className="card-body">
            <dl className="divide-y divide-line text-sm">
              {[
                ["Provider", "Ollama (self-hosted, open-weight)"],
                ["Primary model", "Qwen3 4B"],
                ["Secondary model", "Qwen2.5 3B"],
                ["Runtime cost", "Free — no API keys, no per-token charges"],
                ["Secrets", "Environment variables only (backend)"],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4 py-2.5 first:pt-0">
                  <dt className="text-fg-muted">{k}</dt>
                  <dd className="text-right font-medium text-fg">{v}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-4 text-xs leading-relaxed text-fg-subtle">
              Token usage and provider latency are recorded on the backend <code>/metrics</code> endpoint. Model
              names are configurable via <code>OLLAMA_PRIMARY_MODEL</code> / <code>OLLAMA_SECONDARY_MODEL</code>.
            </p>
          </div>
        </section>

        <section className="card">
          <CardHeader title="Notifications" />
          <div className="card-body space-y-6">
            <fieldset className="space-y-3">
              <legend className="sr-only">Notify me about</legend>
              {NOTIFICATION_OPTIONS.map((opt) => (
                <label key={opt.key} className="flex cursor-pointer items-center gap-3 text-sm text-fg">
                  <input
                    type="checkbox"
                    checked={Boolean(settings.notifications?.[opt.key])}
                    onChange={(e) =>
                      update({ ...settings, notifications: { ...settings.notifications, [opt.key]: e.target.checked } })
                    }
                    className="checkbox"
                  />
                  {opt.label}
                </label>
              ))}
            </fieldset>
            <div>
              <label htmlFor="settings-baseline" className="field-label">Manual-time baseline (minutes per task)</label>
              <input
                id="settings-baseline"
                type="number"
                min="1"
                placeholder="Per-activity defaults used when empty"
                value={settings.baselineMinutes ?? ""}
                onChange={(e) => update({ ...settings, baselineMinutes: e.target.value === "" ? null : Number(e.target.value) })}
                className="input sm:max-w-xs"
              />
              <p className="field-hint">
                Used for <em>estimated</em> time saved. Measured AI + review time is always reported separately on the dashboard.
              </p>
            </div>
          </div>
        </section>

        <section className="card">
          <CardHeader
            title="PII Detection & Guardrails"
            description="Scans prompts, transcripts, memories, and AI outputs for sensitive personal data and secrets."
          />
          <div className="card-body space-y-4">
            <dl className="divide-y divide-line text-sm">
              {[
                ["Status", guardStatus ? (guardStatus.enabled ? "Enabled" : "Disabled") : "Enabled (built-in)"],
                ["Action mode", guardStatus?.mode || "redact"],
                ["AI output scrubbing", guardStatus ? (guardStatus.redact_ai_outputs ? "Enabled" : "Disabled") : "Enabled"],
                [
                  "Protected entities",
                  guardStatus?.supported_entities
                    ? `${guardStatus.supported_entities.filter((e) => e.enabled).length} active detectors`
                    : "Email, phone, payment card, SSN, IBAN, PAN, Aadhaar, IP, API keys",
                ],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4 py-2 first:pt-0">
                  <dt className="text-fg-muted">{k}</dt>
                  <dd className="text-right font-medium capitalize text-fg">{v}</dd>
                </div>
              ))}
            </dl>

            <form onSubmit={handlePiiScan} className="space-y-3 border-t border-line pt-4">
              <label htmlFor="pii-test-input" className="field-label">
                Test PII scanner
              </label>
              <textarea
                id="pii-test-input"
                rows={3}
                value={scanInput}
                onChange={(e) => setScanInput(e.target.value)}
                placeholder="Paste sample text with an email, phone, SSN, card, or API key to verify detection…"
                className="textarea"
              />
              <button type="submit" disabled={!scanInput.trim() || scanning} className="btn btn-secondary btn-sm">
                <ShieldCheck aria-hidden="true" />
                {scanning ? "Scanning…" : "Scan text"}
              </button>
            </form>

            {scanResult && (
              <div className="space-y-2 rounded-md border border-line bg-canvas p-3 text-sm">
                {scanResult.has_pii ? (
                  <>
                    <PiiGuardNotice guard={scanResult.summary} compact />
                    <p className="text-xs font-medium text-fg-muted">Sanitized output:</p>
                    <pre className="overflow-x-auto whitespace-pre-wrap rounded bg-surface p-2 font-mono text-xs text-fg">
                      {scanResult.sanitized_text}
                    </pre>
                  </>
                ) : (
                  <p className="text-sm text-success">No PII or secrets detected.</p>
                )}
              </div>
            )}
          </div>
        </section>

        <section className="card">
          <CardHeader title="Privacy & your data" />
          <div className="card-body">
            <p className="text-sm leading-relaxed text-fg-muted">
              Your research data is scoped to your account. Export everything stored for this workspace on this
              device, or delete it completely.
            </p>
          </div>
          <div className="card-footer">
            <button type="button" onClick={handleExport} className="btn btn-secondary">
              <Download aria-hidden="true" /> Export my data (JSON)
            </button>
            {!confirmDelete ? (
              <button type="button" onClick={() => setConfirmDelete(true)} className="btn btn-danger">
                <Trash2 aria-hidden="true" /> Delete workspace data
              </button>
            ) : (
              <span role="alert" className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-danger">Delete everything on this device?</span>
                <button type="button" onClick={handleDelete} className="btn btn-danger">
                  Yes, delete &amp; sign out
                </button>
                <button type="button" onClick={() => setConfirmDelete(false)} className="btn btn-secondary">
                  Cancel
                </button>
              </span>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
