import React, { useCallback, useEffect, useState } from "react";
import { Check, Copy, Download, FileText, Loader2, Lock, Pencil, RefreshCw, Send } from "lucide-react";
import { deliverReport, downloadReport, extractErrorMessage, getReport, patchReport } from "../api/client";
import { Markdown } from "../components/Markdown";
import { EmptyState, ErrorBanner, LoadingState } from "../components/StateViews";
import { Notice, PageHeader } from "../components/ui";
import { useProjects } from "../context/ProjectContext";
import { ACTIVE, useRun } from "../context/RunContext";

const DELIVERY_LABEL = { slack: "Slack", telegram: "Telegram" };

export function ReportPage({ onNavigate }) {
  const { readOnly } = useProjects();
  const { run, loading: runLoading, refresh } = useRun();
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");
  const [locked, setLocked] = useState("");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const runId = run?.id;
  const pending = run?.pending_review ?? 0;
  const active = ACTIVE.includes(run?.status);

  const load = useCallback(async () => {
    if (!runId) return;
    setError("");
    setLocked("");
    try {
      setReport(await getReport(runId));
    } catch (err) {
      if (err?.response?.status === 409) setLocked(extractErrorMessage(err, "Review the findings first."));
      else setError(extractErrorMessage(err, "Could not open the report."));
    }
  }, [runId]);

  useEffect(() => {
    setReport(null);
    setEditing(false);
    if (runId && !active) load();
  }, [runId, active, pending, load]);

  if (runLoading) return <LoadingState message="Loading the report..." />;
  if (!run) {
    return (
      <div className="mx-auto w-full max-w-[820px] space-y-6">
        <PageHeader title="Report" description="Built only from the findings you approved." />
        <EmptyState title="No analysis yet" description="Run an analysis, review it, and the report appears here." icon={FileText} />
      </div>
    );
  }

  const step = async (name, fn) => {
    setBusy(name);
    setError("");
    setNote("");
    try {
      await fn();
    } catch (err) {
      setError(extractErrorMessage(err, "That didn't work. Please try again."));
    } finally {
      setBusy("");
    }
  };

  const save = (body) => step("save", async () => setReport(await patchReport(runId, body)));
  const exported = Boolean(report?.report_exported_at);
  const approved = Boolean(report?.report_approved_at);

  if (locked || active) {
    return (
      <div className="mx-auto w-full max-w-[820px] space-y-6">
        <PageHeader title="Report" description="Built only from the findings you approved." />
        <EmptyState
          icon={Lock}
          title={active ? "The analysis is still running" : "Locked until reviewed"}
          description={active ? "The report unlocks after you review the findings." : locked}
          action={
            !active && (
              <button type="button" className="btn btn-primary btn-sm" onClick={() => onNavigate("reviews")}>
                Go to review ({pending})
              </button>
            )
          }
        />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[860px] space-y-5">
      <PageHeader
        title="Report"
        description="Built only from the findings you kept, with sources and your decision log. Edit anything before you export."
        actions={
          report && (
            <span className="badge badge-outline">
              {exported ? "Exported" : approved ? "Approved" : report.edited ? "Edited draft" : "Draft"}
            </span>
          )
        }
      />
      <ErrorBanner message={error} onRetry={!report ? load : undefined} />
      {!report && !error && <LoadingState message="Building the report from your decisions..." />}
      {report?.stale && (
        <Notice tone="warning">
          Your decisions changed after you edited this draft.{" "}
          {!readOnly && (
            <button type="button" className="link" onClick={() => save({ rebuild: true })}>
              Rebuild from decisions
            </button>
          )}{" "}
          (your text edits would be replaced).
        </Notice>
      )}

      {report && (
        <>
          <div className="card flex flex-wrap items-center gap-2 p-3">
            {!readOnly && !editing && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setDraft(report.markdown);
                  setEditing(true);
                }}
              >
                <Pencil aria-hidden="true" /> Edit text
              </button>
            )}
            {!readOnly && !editing && !approved && (
              <button type="button" className="btn btn-primary btn-sm" disabled={Boolean(busy)} onClick={() => save({ approve: true })}>
                <Check aria-hidden="true" /> Approve report
              </button>
            )}
            <span className="flex-1" />
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={Boolean(busy) || editing}
              onClick={() =>
                step("md", async () => {
                  await downloadReport(runId, "md");
                  await Promise.all([load(), refresh()]);
                })
              }
            >
              {busy === "md" ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />} Markdown
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={Boolean(busy) || editing}
              onClick={() =>
                step("pdf", async () => {
                  await downloadReport(runId, "pdf");
                  await Promise.all([load(), refresh()]);
                })
              }
            >
              {busy === "pdf" ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />} PDF
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={editing}
              onClick={() =>
                step("copy", async () => {
                  await navigator.clipboard.writeText(report.markdown);
                  setNote("Copied to the clipboard.");
                })
              }
            >
              <Copy aria-hidden="true" /> Copy
            </button>
          </div>

          {!exported && !readOnly && (
            <p className="text-xs text-fg-subtle">Downloading the Markdown or PDF makes your review decisions final for this analysis.</p>
          )}

          {approved && report.deliver_to?.length > 0 && !readOnly && (
            <div className="flex flex-wrap items-center gap-2">
              {report.deliver_to.map((c) => (
                <button
                  key={c}
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={Boolean(busy)}
                  onClick={() =>
                    step(c, async () => {
                      await deliverReport(runId, c);
                      setNote(`Sent to ${DELIVERY_LABEL[c]}.`);
                    })
                  }
                >
                  {busy === c ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Send aria-hidden="true" />} Send to {DELIVERY_LABEL[c]}
                </button>
              ))}
            </div>
          )}
          {!approved && report.deliver_to?.length > 0 && (
            <p className="text-xs text-fg-subtle">Approve the report to send it to {report.deliver_to.map((c) => DELIVERY_LABEL[c]).join(" or ")}.</p>
          )}
          {note && <p role="status" className="text-sm text-success">{note}</p>}

          {editing ? (
            <div className="space-y-2">
              <textarea
                className="textarea min-h-[420px] font-mono text-xs"
                aria-label="Report text (Markdown)"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={Boolean(busy) || !draft.trim()}
                  onClick={async () => {
                    await save({ markdown: draft });
                    setEditing(false);
                  }}
                >
                  Save changes
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(false)}>
                  Cancel
                </button>
                {report.edited && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => save({ rebuild: true }).then(() => setEditing(false))}>
                    <RefreshCw aria-hidden="true" /> Start again from decisions
                  </button>
                )}
              </div>
            </div>
          ) : (
            <article className="card card-body prose-sm max-w-none">
              <Markdown>{report.markdown}</Markdown>
            </article>
          )}
        </>
      )}
    </div>
  );
}
