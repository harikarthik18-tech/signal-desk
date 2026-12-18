import React, { useCallback, useContext, useEffect, useState } from "react";
import { History, Pencil, RotateCcw, X } from "lucide-react";
import {
  extractErrorMessage,
  getProfile,
  getProfileHistory,
  restartIntake,
  revertProfileField,
  updateProfile,
} from "../api/client";
import { ProfileValueEditor, SOURCE_LABEL, SourceTag, formatProfileValue } from "../components/ProfileEditor";
import { ErrorBanner, LoadingState } from "../components/StateViews";
import { CardHeader, Notice, PageHeader } from "../components/ui";
import { useProjects } from "../context/ProjectContext";
import { RunContext } from "../context/RunContext";

function when(iso) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  } catch {
    return iso;
  }
}

/** Versions of one field, newest first, each restorable. */
function HistoryPanel({ projectId, field, readOnly, onClose, onReverted }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    getProfileHistory(projectId, field.field)
      .then((r) => active && setRows(r))
      .catch((err) => active && setError(extractErrorMessage(err, "Could not load the history.")));
    return () => {
      active = false;
    };
  }, [projectId, field.field]);

  return (
    <div className="mt-3 rounded-md border border-line bg-subtle p-3" role="region" aria-label={`History of ${field.label}`}>
      <div className="mb-2 flex items-center justify-between">
        <p className="text-xs font-medium text-fg-muted">History of {field.label}</p>
        <button type="button" aria-label="Close history" onClick={onClose} className="btn btn-ghost btn-sm btn-icon">
          <X />
        </button>
      </div>
      <ErrorBanner message={error} />
      {rows === null && !error && <p className="text-xs text-fg-subtle">Loading…</p>}
      {rows?.length === 0 && <p className="text-xs text-fg-subtle">No changes yet.</p>}
      <ol className="space-y-1.5">
        {rows?.map((r, i) => (
          <li key={r.version} className="flex items-center gap-2 text-sm">
            <span className="min-w-0 flex-1 truncate text-fg">{formatProfileValue(r.value) || "(cleared)"}</span>
            <span className="shrink-0 text-xs text-fg-subtle">
              {SOURCE_LABEL[r.source] || r.source} · {when(r.created_at)}
            </span>
            {i === 0 ? (
              <span className="badge badge-outline">current</span>
            ) : (
              !readOnly && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  aria-label={`Restore version ${r.version}`}
                  onClick={async () => {
                    try {
                      onReverted(await revertProfileField(projectId, field.field, r.version));
                    } catch (err) {
                      setError(extractErrorMessage(err, "Could not restore."));
                    }
                  }}
                >
                  <RotateCcw aria-hidden="true" /> Restore
                </button>
              )
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

export function WhatIKnowPage({ onNavigate }) {
  const { currentProject, readOnly, refresh } = useProjects();
  const runCtx = useContext(RunContext);
  const projectId = currentProject?.id;
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState(null);
  const [historyOf, setHistoryOf] = useState(null);

  const recheckIfAnalyzed = () => {
    if (runCtx?.run && !runCtx.active && !runCtx.loading) {
      setNotice("Change saved — running a fresh analysis so Overview and sections reflect it.");
      runCtx.start().catch(() => {});
    }
  };

  const load = useCallback(async () => {
    if (!projectId) return;
    setError("");
    try {
      setProfile(await getProfile(projectId));
    } catch (err) {
      setError(extractErrorMessage(err, "Could not load what I know."));
    }
  }, [projectId]);

  useEffect(() => {
    setProfile(null);
    setEditing(null);
    setHistoryOf(null);
    load();
  }, [load]);

  if (!profile && !error) return <LoadingState message="Loading what I know..." />;

  const known = (profile || []).filter((f) => formatProfileValue(f.value) !== "").length;

  return (
    <div className="mx-auto w-full max-w-[820px] space-y-6">
      <PageHeader
        title="What I know"
        description="Everything SignalDesk uses about this startup. Click a value to change it; every change is kept in its history."
        actions={
          !readOnly && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={async () => {
                try {
                  await restartIntake(projectId);
                  onNavigate?.("chat");
                } catch (err) {
                  setError(extractErrorMessage(err, "Could not restart the welcome chat."));
                }
              }}
            >
              Redo the welcome chat
            </button>
          )
        }
      />
      <ErrorBanner message={error} onRetry={load} />
      {notice && <Notice tone="success">{notice}</Notice>}
      {profile && (
        <section className="card overflow-hidden">
          <CardHeader
            title={currentProject?.name || "This project"}
            description={`${known} of ${profile.length} details known. “Inferred” values are guesses worth checking.`}
          />
          <ul className="list">
            {profile.map((f) => {
              const text = formatProfileValue(f.value);
              const isEditing = editing === f.field;
              return (
                <li key={f.field} className="list-row flex-col items-stretch">
                  <div className="flex flex-col gap-1 sm:flex-row sm:items-center">
                    <span className="w-44 shrink-0 text-sm text-fg-muted">{f.label}</span>
                    {!isEditing && (
                      <span className="flex min-w-0 flex-1 items-center gap-2">
                        <button
                          type="button"
                          disabled={readOnly}
                          onClick={() => setEditing(f.field)}
                          aria-label={`Edit ${f.label}`}
                          className={`min-w-0 flex-1 cursor-pointer truncate rounded-md px-1.5 py-0.5 text-left text-sm hover:bg-subtle disabled:cursor-default ${
                            text ? "text-fg" : "text-fg-subtle"
                          }`}
                        >
                          {text || "Not known yet"}
                        </button>
                        <SourceTag source={text ? f.source : null} />
                        {!readOnly && (
                          <button type="button" aria-label={`Change ${f.label}`} onClick={() => setEditing(f.field)} className="btn btn-ghost btn-sm btn-icon">
                            <Pencil />
                          </button>
                        )}
                        {f.version > 0 && (
                          <button
                            type="button"
                            aria-label={`History of ${f.label}`}
                            aria-expanded={historyOf === f.field}
                            onClick={() => setHistoryOf(historyOf === f.field ? null : f.field)}
                            className="btn btn-ghost btn-sm btn-icon"
                          >
                            <History />
                          </button>
                        )}
                      </span>
                    )}
                  </div>
                  {isEditing && (
                    <div className="mt-2">
                      <ProfileValueEditor
                        field={f}
                        onCancel={() => setEditing(null)}
                        onSave={async (value) => {
                          setProfile(await updateProfile(projectId, { [f.field]: value }));
                          setEditing(null);
                          if (f.field === "startup_name") refresh().catch(() => {});
                          recheckIfAnalyzed();
                        }}
                      />
                    </div>
                  )}
                  {historyOf === f.field && (
                    <HistoryPanel
                      projectId={projectId}
                      field={f}
                      readOnly={readOnly}
                      onClose={() => setHistoryOf(null)}
                      onReverted={(next) => {
                        setProfile(next);
                        setHistoryOf(null);
                        if (f.field === "startup_name") refresh().catch(() => {});
                        recheckIfAnalyzed();
                      }}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <p className="text-xs text-fg-subtle">
        Tip: you can also just say it in Chat, for example “we're 8 people now” or “focus on Germany”.
      </p>
    </div>
  );
}
