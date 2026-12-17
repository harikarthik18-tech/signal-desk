import React, { useEffect, useRef, useState } from "react";
import { Check, ExternalLink, Loader2, Pencil, RefreshCw, Send, X } from "lucide-react";
import {
  changePassword,
  createTelegramLink,
  deleteAccount,
  exportAccountData,
  extractErrorMessage,
  getTelegramStatus,
  unlinkTelegram,
  updateCurrentUser,
} from "../api/client";
import { useProjects } from "../context/ProjectContext";
import { ErrorBanner } from "../components/StateViews";
import { CardHeader, Notice, PageHeader } from "../components/ui";
import { useAuth } from "../context/AuthContext";

/** One account value shown as text; click the pencil to edit it in place. */
function EditableRow({ label, value, type = "text", hint, disabled, onSave }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const ref = useRef(null);

  useEffect(() => {
    if (editing) ref.current?.focus();
  }, [editing]);

  const cancel = () => {
    setDraft(value || "");
    setEditing(false);
    setError("");
  };

  const save = async () => {
    const next = draft.trim();
    if (!next || next === value) return cancel();
    setSaving(true);
    setError("");
    try {
      await onSave(next);
      setEditing(false);
    } catch (err) {
      setError(extractErrorMessage(err, "Could not save."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="list-row flex-col items-stretch gap-1 sm:flex-row sm:items-center">
      <span className="w-40 shrink-0 text-sm text-fg-muted">{label}</span>
      {editing ? (
        <span className="flex flex-1 items-center gap-2">
          <input
            ref={ref}
            type={type}
            aria-label={label}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") save();
              if (e.key === "Escape") cancel();
            }}
            className="input input-sm flex-1"
          />
          <button type="button" aria-label={`Save ${label}`} onClick={save} disabled={saving} className="btn btn-primary btn-sm btn-icon">
            {saving ? <Loader2 className="animate-spin" /> : <Check />}
          </button>
          <button type="button" aria-label="Cancel" onClick={cancel} className="btn btn-ghost btn-sm btn-icon">
            <X />
          </button>
        </span>
      ) : (
        <span className="flex flex-1 items-center gap-2">
          <span className="flex-1 truncate text-sm text-fg">{value || "—"}</span>
          {!disabled && (
            <button type="button" aria-label={`Edit ${label}`} onClick={() => setEditing(true)} className="btn btn-ghost btn-sm btn-icon">
              <Pencil />
            </button>
          )}
        </span>
      )}
      {(error || hint) && (
        <span className={`text-xs sm:basis-full sm:pl-40 ${error ? "text-danger" : "text-fg-subtle"}`}>{error || hint}</span>
      )}
    </div>
  );
}

function PasswordChange() {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  if (!open) {
    return (
      <div className="list-row">
        <span className="w-40 shrink-0 text-sm text-fg-muted">Password</span>
        <span className="flex flex-1 items-center gap-2">
          <span className="flex-1 text-sm text-fg">••••••••</span>
          {done && <span className="text-xs text-success">Changed</span>}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(true)}>
            Change
          </button>
        </span>
      </div>
    );
  }

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await changePassword({ current_password: current, new_password: next });
      setOpen(false);
      setDone(true);
      setCurrent("");
      setNext("");
    } catch (err) {
      setError(extractErrorMessage(err, "Could not change the password."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="list-row flex-col items-stretch gap-2">
      <ErrorBanner message={error} />
      <input
        type="password"
        aria-label="Current password"
        placeholder="Current password"
        autoComplete="current-password"
        value={current}
        onChange={(e) => setCurrent(e.target.value)}
        className="input input-sm"
        required
      />
      <input
        type="password"
        aria-label="New password"
        placeholder="New password (8+ characters)"
        autoComplete="new-password"
        minLength={8}
        value={next}
        onChange={(e) => setNext(e.target.value)}
        className="input input-sm"
        required
      />
      <span className="flex gap-2">
        <button type="submit" disabled={busy} className="btn btn-primary btn-sm">
          {busy && <Loader2 className="animate-spin" aria-hidden="true" />} Save password
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </span>
    </form>
  );
}

function DataSection({ readOnly, onLoggedOut }) {
  const { currentProject, removeProject } = useProjects();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [confirmProject, setConfirmProject] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");

  const act = async (name, fn) => {
    setBusy(name);
    setError("");
    setNote("");
    try {
      await fn();
    } catch (err) {
      setError(extractErrorMessage(err, "That didn't work."));
    } finally {
      setBusy("");
    }
  };

  return (
    <section className="card overflow-hidden">
      <CardHeader title="Your data" description="Download everything SignalDesk stores about you, or remove it." />
      <div className="card-body space-y-4">
        <ErrorBanner message={error} />
        {note && <p role="status" className="text-sm text-success">{note}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-secondary btn-sm" disabled={Boolean(busy)} onClick={() => act("export", async () => {
            await exportAccountData();
            setNote("Your data was downloaded (projects, profile history, analyses, decisions, Knowledge Hub). Connector secrets are never included.");
          })}>
            {busy === "export" && <Loader2 className="animate-spin" aria-hidden="true" />} Export all my data (JSON)
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onLoggedOut}>
            Log out
          </button>
        </div>
        {!readOnly && currentProject && (
          <div className="flex flex-wrap items-center gap-2">
            {confirmProject ? (
              <>
                <span className="text-sm text-fg">Delete “{currentProject.name}”? You can restore it from the project switcher for 30 days.</span>
                <button type="button" className="btn btn-sm btn-secondary text-danger" onClick={() => act("project", async () => {
                  await removeProject(currentProject.id);
                  setConfirmProject(false);
                })}>
                  Delete project
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmProject(false)}>
                  Cancel
                </button>
              </>
            ) : (
              <button type="button" className="btn btn-ghost btn-sm text-danger" onClick={() => setConfirmProject(true)}>
                Delete this project…
              </button>
            )}
          </div>
        )}
        {!readOnly && (
          deleting ? (
            <form
              className="space-y-2 rounded-md border border-danger-line bg-danger-bg p-3"
              onSubmit={(e) => {
                e.preventDefault();
                act("account", async () => {
                  await deleteAccount(password, confirm);
                  onLoggedOut();
                });
              }}
            >
              <p className="text-sm text-fg">This permanently deletes your account, every project, analysis, connector and Knowledge Hub note. It cannot be undone.</p>
              <input className="input input-sm" type="password" aria-label="Your password" placeholder="Your password" value={password} onChange={(e) => setPassword(e.target.value)} />
              <input className="input input-sm" aria-label="Type DELETE to confirm" placeholder="Type DELETE" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
              <div className="flex gap-2">
                <button type="submit" className="btn btn-sm btn-primary" disabled={!password || confirm.trim().toUpperCase() !== "DELETE" || Boolean(busy)}>
                  Delete my account
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDeleting(false)}>
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <button type="button" className="btn btn-ghost btn-sm text-danger" onClick={() => setDeleting(true)}>
              Delete my account…
            </button>
          )
        )}
      </div>
    </section>
  );
}

function TelegramSection({ readOnly }) {
  const [status, setStatus] = useState(null);
  const [linkData, setLinkData] = useState(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState(null);

  const loadStatus = async () => {
    setBusy("refresh");
    setErr(null);
    try {
      const data = await getTelegramStatus();
      setStatus(data);
      if (data?.linked) setLinkData(null);
    } catch (e) {
      setErr(extractErrorMessage(e));
    } finally {
      setBusy("");
    }
  };

  useEffect(() => {
    let active = true;
    getTelegramStatus()
      .then((data) => {
        if (active) setStatus(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const connect = async () => {
    setBusy("link");
    setErr(null);
    try {
      const data = await createTelegramLink();
      setLinkData(data);
    } catch (e) {
      setErr(extractErrorMessage(e));
    } finally {
      setBusy("");
    }
  };

  const disconnect = async () => {
    setBusy("unlink");
    setErr(null);
    try {
      await unlinkTelegram();
      setLinkData(null);
      setStatus((prev) => ({ ...(prev || {}), linked: false, chat_id_masked: null }));
    } catch (e) {
      setErr(extractErrorMessage(e));
    } finally {
      setBusy("");
    }
  };

  return (
    <section className="card overflow-hidden">
      <CardHeader
        title="Telegram bot"
        description="Get run completion alerts, review findings, and ask research questions right from Telegram."
      />
      <div className="space-y-3 p-4">
        <ErrorBanner message={err} onDismiss={() => setErr(null)} />
        {status && !status.configured ? (
          <p className="text-sm text-fg-muted">Telegram bot token is not configured on this server yet.</p>
        ) : status?.linked ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-sm font-medium text-fg">
                Connected {status.bot_username ? `to @${status.bot_username}` : ""}
              </p>
              <p className="text-xs text-fg-muted">
                Chat ID {status.chat_id_masked || "linked"} · Try /status, /review, /approve, /report, or /ask in Telegram.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" className="btn btn-ghost btn-sm" disabled={Boolean(busy)} onClick={loadStatus}>
                <RefreshCw className={`h-3.5 w-3.5 ${busy === "refresh" ? "animate-spin" : ""}`} aria-hidden="true" /> Refresh
              </button>
              {!readOnly && (
                <button type="button" className="btn btn-secondary btn-sm text-danger" disabled={Boolean(busy)} onClick={disconnect}>
                  {busy === "unlink" && <Loader2 className="animate-spin" aria-hidden="true" />} Disconnect
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {!readOnly && (
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className="btn btn-secondary btn-sm" disabled={Boolean(busy)} onClick={connect}>
                  {busy === "link" ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Send className="h-3.5 w-3.5" aria-hidden="true" />}
                  {" "}Connect Telegram
                </button>
                <button type="button" className="btn btn-ghost btn-sm" disabled={Boolean(busy)} onClick={loadStatus}>
                  <RefreshCw className={`h-3.5 w-3.5 ${busy === "refresh" ? "animate-spin" : ""}`} aria-hidden="true" /> Check status
                </button>
              </div>
            )}
            {linkData && (
              <div className="space-y-2 rounded-md border border-line bg-surface-muted/40 p-3 text-sm">
                {linkData.deep_link && (
                  <a
                    href={linkData.deep_link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-primary btn-sm inline-flex items-center gap-1.5"
                  >
                    Open @{linkData.bot_username || "Telegram"} <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                )}
                <p className="text-xs text-fg-muted">
                  Tap <strong>Start</strong> in Telegram, or send <code className="rounded bg-surface px-1 py-0.5">/link {linkData.token}</code> to the bot.
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

export function AccountPage() {
  const { user, setUser, logout } = useAuth();
  const readOnly = Boolean(user?.is_demo);

  const save = (field) => async (value) => {
    setUser(await updateCurrentUser({ [field]: value }));
  };

  return (
    <div className="mx-auto w-full max-w-[820px] space-y-6">
      <PageHeader title="Account" description="Your name appears on every report you export." />
      {readOnly && <Notice tone="warning">The demo account is read-only.</Notice>}
      <section className="card overflow-hidden">
        <CardHeader title="You" description="Click the pencil to edit a value." />
        <div className="list">
          <EditableRow
            label="Name on reports"
            value={user?.full_name}
            disabled={readOnly}
            hint="Shown as the organiser on exported reports."
            onSave={save("full_name")}
          />
          <EditableRow label="Email" type="email" value={user?.email} disabled={readOnly} onSave={save("email")} />
          {!readOnly && <PasswordChange />}
        </div>
      </section>
      <TelegramSection readOnly={readOnly} />
      <DataSection readOnly={readOnly} onLoggedOut={logout} />
    </div>
  );
}
