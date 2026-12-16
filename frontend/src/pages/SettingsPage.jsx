import React, { useState } from "react";
import { Bot, Download, Settings as SettingsIcon, Trash2 } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { KEYS, loadSettings, saveSettings } from "../lib/researchStore";

const card = "rounded-2xl border border-[#ecdcc8] bg-white/85 p-5 shadow-sm backdrop-blur-sm sm:p-6";
const FIELD =
  "w-full rounded-xl border border-[#ddc9ae] bg-[#fdfaf3] px-3.5 py-2.5 text-sm text-[#241a12] placeholder-[#9b8a76] focus:border-[#67132b] focus:outline-none";
const LABEL = "mb-1.5 block text-sm font-bold text-[#241a12]";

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
    <div className="space-y-6 text-[#241a12]">
      <div>
        <h1 className="font-display-serif flex items-center gap-3 text-3xl font-bold tracking-tight text-[#5c1126] sm:text-4xl">
          <SettingsIcon className="h-8 w-8" />
          Settings
        </h1>
        {notice && (
          <p role="status" className="mt-3 inline-block rounded-full bg-emerald-100 px-4 py-1.5 text-sm font-semibold text-emerald-800">{notice}</p>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className={card}>
          <h2 className="font-display-serif text-xl font-bold text-[#5c1126]">Account</h2>
          <p className="mt-3 text-sm text-[#6b5844]">Signed in as</p>
          <p className="font-bold">{user?.full_name || "SignalDesk founder"}</p>
          <p className="text-sm text-[#6b5844]">{user?.email}</p>
          <form className="mt-5 space-y-3" onSubmit={handlePassword}>
            <div>
              <label htmlFor="settings-current-password" className={LABEL}>Current password</label>
              <input id="settings-current-password" type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} className={FIELD} />
            </div>
            <div>
              <label htmlFor="settings-new-password" className={LABEL}>New password</label>
              <input id="settings-new-password" type="password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} className={FIELD} placeholder="At least 8 characters" />
            </div>
            <div>
              <label htmlFor="settings-confirm-password" className={LABEL}>Confirm new password</label>
              <input id="settings-confirm-password" type="password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} className={FIELD} />
            </div>
            {pwError && <p role="alert" className="text-sm font-medium text-rose-600">{pwError}</p>}
            <button type="submit" className="rounded-full bg-[#67132b] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#7d1a36]">
              Change password
            </button>
          </form>
        </section>

        <section className={card}>
          <h2 className="font-display-serif flex items-center gap-2 text-xl font-bold text-[#5c1126]">
            <Bot className="h-5 w-5" /> AI provider & models
          </h2>
          <dl className="mt-4 space-y-2.5 text-sm">
            <div className="flex justify-between gap-3"><dt className="text-[#6b5844]">Provider</dt><dd className="font-bold">Ollama (self-hosted, open-weight)</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-[#6b5844]">Primary model</dt><dd className="font-bold">Qwen3 4B</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-[#6b5844]">Secondary model</dt><dd className="font-bold">Qwen2.5 3B</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-[#6b5844]">Runtime cost</dt><dd className="font-bold">Free — no API keys, no per-token charges</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-[#6b5844]">Secrets</dt><dd className="font-bold">Environment variables only (backend)</dd></div>
          </dl>
          <p className="mt-3 text-xs text-[#9b8a76]">
            Token usage and provider latency are recorded on the backend `/metrics` endpoint.
            Model names are configurable via `OLLAMA_PRIMARY_MODEL` / `OLLAMA_SECONDARY_MODEL`.
          </p>
        </section>

        <section className={card}>
          <h2 className="font-display-serif text-xl font-bold text-[#5c1126]">Notifications</h2>
          <div className="mt-4 space-y-3">
            {NOTIFICATION_OPTIONS.map((opt) => (
              <label key={opt.key} className="flex cursor-pointer items-center gap-3 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={Boolean(settings.notifications?.[opt.key])}
                  onChange={(e) =>
                    update({ ...settings, notifications: { ...settings.notifications, [opt.key]: e.target.checked } })
                  }
                  className="h-4 w-4 accent-[#67132b]"
                />
                {opt.label}
              </label>
            ))}
          </div>
          <div className="mt-6">
            <label htmlFor="settings-baseline" className={LABEL}>Manual-time baseline (minutes per task)</label>
            <input
              id="settings-baseline"
              type="number"
              min="1"
              placeholder="Per-activity defaults used when empty"
              value={settings.baselineMinutes ?? ""}
              onChange={(e) => update({ ...settings, baselineMinutes: e.target.value === "" ? null : Number(e.target.value) })}
              className={FIELD}
            />
            <p className="mt-1.5 text-xs text-[#9b8a76]">
              Used for <em>estimated</em> time saved. Measured AI + review time is always reported separately on the dashboard.
            </p>
          </div>
        </section>

        <section className={card}>
          <h2 className="font-display-serif text-xl font-bold text-[#5c1126]">Privacy & your data</h2>
          <p className="mt-2 text-sm leading-relaxed text-[#6b5844]">
            Your research data is scoped to your account. Export everything stored for
            this workspace on this device, or delete it completely.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#67132b] px-4 py-2 text-xs font-bold text-white hover:bg-[#7d1a36]"
            >
              <Download className="h-3.5 w-3.5" /> Export my data (JSON)
            </button>
            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1.5 rounded-full border border-rose-300 bg-rose-50 px-4 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100"
              >
                <Trash2 className="h-3.5 w-3.5" /> Delete workspace data
              </button>
            ) : (
              <span className="inline-flex items-center gap-2">
                <span className="text-sm font-semibold text-rose-700">Delete everything on this device?</span>
                <button type="button" onClick={handleDelete} className="rounded-full bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-500">
                  Yes, delete &amp; sign out
                </button>
                <button type="button" onClick={() => setConfirmDelete(false)} className="rounded-full border border-[#ddc9ae] px-4 py-2 text-xs font-bold text-[#3d2c1c]">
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
