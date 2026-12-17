import React, { useCallback, useEffect, useState } from "react";
import { ArchiveRestore, GitCompare, Loader2, Pin, PinOff, Play, Trash2, X } from "lucide-react";
import { compareRuns, deleteRun, extractErrorMessage, listRuns, patchRun, restoreRun } from "../api/client";
import { SECTION_LABEL } from "../components/RunProgress";
import { EmptyState, ErrorBanner, LoadingState } from "../components/StateViews";
import { CardHeader, PageHeader } from "../components/ui";
import { useProjects } from "../context/ProjectContext";
import { ACTIVE, SECTIONS, useRun } from "../context/RunContext";

const REVIEW_LABEL = {
  not_started: "Not reviewed",
  in_progress: "Review in progress",
  reviewed: "Reviewed",
  approved: "Report approved",
  exported: "Report exported",
};

const STATUS_FILTERS = [
  ["", "Any status"],
  ["completed", "Completed"],
  ["partial", "Partial"],
  ["failed", "Failed"],
  ["not_started", "Not reviewed"],
  ["reviewed", "Reviewed"],
  ["exported", "Exported"],
];

function when(iso) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  } catch {
    return iso;
  }
}

function Title({ row, readOnly, onRename }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(row.title);
  if (!editing || readOnly) {
    return (
      <button
        type="button"
        disabled={readOnly}
        aria-label={`Rename ${row.title}`}
        onClick={() => {
          setValue(row.title);
          setEditing(true);
        }}
        className="max-w-full cursor-pointer truncate rounded px-1 text-left text-sm font-medium text-fg hover:bg-subtle disabled:cursor-default"
      >
        {row.title}
      </button>
    );
  }
  return (
    <form
      className="flex gap-1"
      onSubmit={async (e) => {
        e.preventDefault();
        if (value.trim() && value.trim() !== row.title) await onRename(value.trim());
        setEditing(false);
      }}
    >
      <input className="input input-sm" aria-label="Analysis title" autoFocus value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setEditing(false)} />
      <button type="submit" className="btn btn-primary btn-sm">
        Save
      </button>
    </form>
  );
}

function Compare({ data, onClose }) {
  const Col = ({ items, tone }) =>
    items.length ? (
      <ul className="space-y-1">
        {items.map((x) => (
          <li key={x.id} className={`rounded border px-2 py-1 text-xs ${tone}`}>
            {x.text}
          </li>
        ))}
      </ul>
    ) : (
      <p className="text-xs text-fg-subtle">None</p>
    );
  return (
    <section className="card overflow-hidden" aria-label="Comparison">
      <CardHeader
        title={`${data.a.title} → ${data.b.title}`}
        description={`${data.totals.new} new · ${data.totals.removed} removed · ${data.totals.changed} changed · ${data.totals.same} unchanged`}
        actions={
          <button type="button" aria-label="Close comparison" className="btn btn-ghost btn-sm btn-icon" onClick={onClose}>
            <X />
          </button>
        }
      />
      <div className="divide-y divide-line">
        {SECTIONS.map((s) => {
          const sec = data.sections[s];
          return (
            <div key={s} className="space-y-2 p-4">
              <h3 className="text-sm font-semibold text-fg">{SECTION_LABEL[s]}</h3>
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <p className="mb-1 text-xs font-medium text-success">New in “{data.b.title}”</p>
                  <Col items={sec.new} tone="border-success-line bg-success-bg text-fg" />
                </div>
                <div>
                  <p className="mb-1 text-xs font-medium text-danger">Gone since “{data.a.title}”</p>
                  <Col items={sec.removed} tone="border-line bg-subtle text-fg-muted line-through" />
                </div>
                <div>
                  <p className="mb-1 text-xs font-medium text-warning">Changed</p>
                  {sec.changed.length ? (
                    <ul className="space-y-1">
                      {sec.changed.map((c) => (
                        <li key={c.after.id} className="rounded border border-warning-line bg-warning-bg px-2 py-1 text-xs">
                          <span className="block text-fg-muted line-through">{c.before.text}</span>
                          <span className="block text-fg">{c.after.text}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-fg-subtle">None</p>
                  )}
                </div>
              </div>
              {sec.same > 0 && <p className="text-xs text-fg-subtle">{sec.same} unchanged</p>}
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function HistoryPage({ onNavigate }) {
  const { currentProject, readOnly } = useProjects();
  const runCtx = useRun();
  const projectId = currentProject?.id;
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [since, setSince] = useState("");
  const [showBin, setShowBin] = useState(false);
  const [picked, setPicked] = useState([]);
  const [comparison, setComparison] = useState(null);
  const [busy, setBusy] = useState("");
  const [undo, setUndo] = useState(null);

  const load = useCallback(async () => {
    if (!projectId) return;
    setError("");
    try {
      const params = { deleted: showBin || undefined, q: q.trim() || undefined, status: statusFilter || undefined, since: since || undefined };
      setRows(await listRuns(projectId, params));
    } catch (err) {
      setError(extractErrorMessage(err, "Could not load the history."));
    }
  }, [projectId, showBin, q, statusFilter, since]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    // Keep the list in step with the open analysis (new runs, renames, review progress).
    if (runCtx.run && !showBin) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runCtx.run?.id, runCtx.run?.status, runCtx.run?.review_state]);

  const act = async (name, fn) => {
    setBusy(name);
    setError("");
    try {
      await fn();
    } catch (err) {
      setError(extractErrorMessage(err, "That didn't work."));
    } finally {
      setBusy("");
    }
  };

  const toggle = (id) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= 2 ? [p[1], id] : [...p, id]));

  if (!rows && !error) return <LoadingState message="Loading the history..." />;

  return (
    <div className="mx-auto w-full max-w-[860px] space-y-5">
      <PageHeader
        title="History"
        description="Every analysis of this project. Rename, pin, compare two, re-run with what I know now, or restore a deleted one."
        actions={
          !readOnly && (
            <button type="button" className="btn btn-primary btn-sm" disabled={runCtx.active} onClick={() => act("new", async () => {
              await runCtx.start();
              onNavigate("chat");
            })}>
              <Play aria-hidden="true" /> Re-run with the current profile
            </button>
          )
        }
      />
      <ErrorBanner message={error || runCtx.error} onRetry={error ? load : undefined} />

      <div className="flex flex-wrap items-center gap-2">
        <input className="input input-sm w-48" type="search" aria-label="Search analyses" placeholder="Search titles…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input input-sm w-40" aria-label="Filter by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          {STATUS_FILTERS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1 text-xs text-fg-muted">
          Since
          <input className="input input-sm w-36" type="date" aria-label="Since date" value={since} onChange={(e) => setSince(e.target.value)} />
        </label>
        <span className="flex-1" />
        <button type="button" className={`btn btn-sm ${showBin ? "btn-secondary" : "btn-ghost"}`} aria-pressed={showBin} onClick={() => {
          setShowBin((b) => !b);
          setPicked([]);
        }}>
          <Trash2 aria-hidden="true" /> Deleted
        </button>
      </div>

      {!showBin && picked.length === 2 && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={busy === "compare"}
            onClick={() =>
              act("compare", async () => {
                const ordered = rows.filter((r) => picked.includes(r.id)).sort((x, y) => (x.created_at < y.created_at ? -1 : 1));
                setComparison(await compareRuns(projectId, ordered[0].id, ordered[1].id));
              })
            }
          >
            {busy === "compare" ? <Loader2 className="animate-spin" aria-hidden="true" /> : <GitCompare aria-hidden="true" />} Compare the two selected
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPicked([])}>
            Clear selection
          </button>
        </div>
      )}
      {!showBin && picked.length === 1 && <p className="text-xs text-fg-subtle">Select one more analysis to compare.</p>}

      {comparison && <Compare data={comparison} onClose={() => setComparison(null)} />}

      {undo && (
        <div role="status" className="notice flex items-center gap-2">
          <span className="flex-1 text-sm">Deleted “{undo.title}”. It stays in Deleted for 30 days.</span>
          <button type="button" className="link text-sm" onClick={() => act("undo", async () => {
            await restoreRun(undo.id);
            setUndo(null);
            await load();
          })}>
            Undo
          </button>
        </div>
      )}

      {rows?.length === 0 ? (
        <EmptyState
          title={showBin ? "Nothing deleted" : "No analyses yet"}
          description={showBin ? "Deleted analyses can be restored for 30 days." : "Run your first analysis from Chat."}
        />
      ) : (
        <section className="card overflow-hidden">
          <ul className="list">
            {rows?.map((r) => {
              const open = runCtx.run?.id === r.id;
              const total = Object.values(r.counts || {}).reduce((a, b) => a + b, 0);
              return (
                <li key={r.id} className={`list-row gap-3 ${open ? "bg-subtle" : ""}`}>
                  {!showBin && (
                    <input type="checkbox" aria-label={`Select ${r.title} to compare`} checked={picked.includes(r.id)} onChange={() => toggle(r.id)} />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1">
                      {r.pinned && <Pin className="h-3.5 w-3.5 shrink-0 text-fg-subtle" aria-label="Pinned" />}
                      <Title row={r} readOnly={readOnly || showBin} onRename={(title) => act("rename", async () => {
                        await patchRun(r.id, { title });
                        await load();
                        if (open) await runCtx.refresh(r.id);
                      })} />
                    </div>
                    <p className="px-1 text-xs text-fg-subtle">
                      {when(r.created_at)} · {ACTIVE.includes(r.status) ? "running" : r.status} · {total} findings · {REVIEW_LABEL[r.review_state] || ""}
                      {r.pending_review > 0 && r.review_state !== "not_started" ? ` (${r.pending_review} left)` : ""}
                      {showBin && r.deleted_at ? ` · deleted ${when(r.deleted_at)}` : ""}
                    </p>
                  </div>
                  {showBin ? (
                    !readOnly && (
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => act(`restore${r.id}`, async () => {
                        await restoreRun(r.id);
                        await load();
                      })}>
                        <ArchiveRestore aria-hidden="true" /> Restore
                      </button>
                    )
                  ) : (
                    <div className="flex shrink-0 items-center gap-1">
                      <button type="button" className="btn btn-secondary btn-sm" disabled={open} onClick={() => act(`open${r.id}`, async () => {
                        await runCtx.openRun(r.id);
                        onNavigate("overview");
                      })}>
                        {open ? "Open now" : "Open"}
                      </button>
                      {["reviewed", "approved", "exported"].includes(r.review_state) && (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => act(`report${r.id}`, async () => {
                          if (!open) await runCtx.openRun(r.id);
                          onNavigate("report");
                        })}>
                          Report
                        </button>
                      )}
                      {!readOnly && (
                        <>
                          <button type="button" className="btn btn-ghost btn-sm btn-icon" aria-label={r.pinned ? `Unpin ${r.title}` : `Pin ${r.title}`} onClick={() => act("pin", async () => {
                            await patchRun(r.id, { pinned: !r.pinned });
                            await load();
                          })}>
                            {r.pinned ? <PinOff /> : <Pin />}
                          </button>
                          <button type="button" className="btn btn-ghost btn-sm btn-icon" aria-label={`Delete ${r.title}`} disabled={ACTIVE.includes(r.status)} onClick={() => act("delete", async () => {
                            await deleteRun(r.id);
                            setUndo({ id: r.id, title: r.title });
                            setPicked((p) => p.filter((x) => x !== r.id));
                            await load();
                            if (open) await runCtx.reloadLatest();
                          })}>
                            <Trash2 />
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
