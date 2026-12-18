import React, { useState } from "react";
import { Check, CheckCheck, Loader2, Pencil, Scale, Trash2, Undo2 } from "lucide-react";
import { EvidenceBadge, SourceChip, SourceDrawer } from "../components/Evidence";
import { SECTION_LABEL, sectionDotClass } from "../components/RunProgress";
import { EmptyState, ErrorBanner, LoadingState } from "../components/StateViews";
import { Notice, PageHeader } from "../components/ui";
import { useProjects } from "../context/ProjectContext";
import { ACTIVE, useRun } from "../context/RunContext";

const FILTERS = [
  ["pending", "To review"],
  ["kept", "Kept"],
  ["dropped", "Dropped"],
  ["all", "All"],
];

const VERDICT = {
  supports: { label: "Supports", cls: "text-success" },
  contradicts: { label: "Contradicts", cls: "text-danger" },
  unclear: { label: "Unclear", cls: "text-fg-muted" },
};

function ChallengeResult({ challenge }) {
  if (!challenge) return null;
  const v = VERDICT[challenge.verdict] || VERDICT.unclear;
  return (
    <div className="rounded-md border border-line bg-subtle p-3 text-xs" role="status" aria-label="Challenge result">
      <p>
        <span className="font-medium text-fg">Counter-evidence check: </span>
        <span className={`font-semibold ${v.cls}`}>{v.label}</span>
        {challenge.reason ? <span className="text-fg-muted"> · {challenge.reason}</span> : null}
      </p>
      {challenge.sources?.length > 0 && (
        <ul className="mt-1.5 space-y-0.5">
          {challenge.sources.map((s) => (
            <li key={s.url} className="truncate">
              <a href={s.url} target="_blank" rel="noopener noreferrer" className="link">
                {s.title}
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ReviewRow({ finding, source, locked, onDecide, onChallenge, onOpenSource }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(finding.edited_text || finding.claim);
  const [busy, setBusy] = useState("");
  const decided = finding.decision !== "pending";

  const act = async (name, fn) => {
    setBusy(name);
    try {
      await fn();
    } catch {
      /* error shown by the context banner */
    } finally {
      setBusy("");
    }
  };

  return (
    <li
      className={`card flex flex-col gap-2.5 rounded-xl border border-line-strong bg-surface p-4 shadow-xs ${
        finding.decision === "dropped" ? "opacity-60" : ""
      }`}
    >
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="badge badge-outline inline-flex items-center gap-1.5">
          <span aria-hidden="true" className={`h-2 w-2 rounded-full ${sectionDotClass(finding.section)}`} />
          {SECTION_LABEL[finding.section]}
        </span>
        <EvidenceBadge status={finding.verified} />
        {decided && (
          <span className={`font-medium ${finding.decision === "dropped" ? "text-danger" : "text-success"}`}>
            {finding.decision === "dropped" ? "Dropped" : finding.decision === "edited" ? "Kept (edited)" : "Kept"}
          </span>
        )}
      </div>
      {editing ? (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            act("edit", async () => {
              await onDecide({ edited_text: text });
              setEditing(false);
            });
          }}
        >
          <textarea className="textarea" rows={2} aria-label="Edit finding" value={text} onChange={(e) => setText(e.target.value)} />
          <div className="flex gap-2">
            <button type="submit" className="btn btn-primary btn-sm" disabled={!text.trim() || Boolean(busy)}>
              Save and keep
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <p className={`text-sm text-fg ${finding.decision === "dropped" ? "line-through" : ""}`}>{finding.edited_text || finding.claim}</p>
      )}
      {finding.edited_text && !editing && <p className="text-xs text-fg-subtle">Original: “{finding.claim}”</p>}
      {finding.quote && <blockquote className="border-l-2 border-line-strong pl-3 text-xs italic text-fg-muted">“{finding.quote}”</blockquote>}
      <ChallengeResult challenge={finding.challenge} />
      <div className="flex flex-wrap items-center gap-1.5">
        <SourceChip source={source} onOpen={(ref) => onOpenSource({ ref, quote: finding.quote })} />
        <span className="flex-1" />
        {!locked && !editing && (
          <>
            {finding.decision !== "kept" && finding.decision !== "edited" && (
              <button type="button" className="btn btn-secondary btn-sm" disabled={Boolean(busy)} onClick={() => act("keep", () => onDecide({ decision: "kept" }))} aria-label={`Keep: ${finding.claim}`}>
                {busy === "keep" ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Check aria-hidden="true" />} Keep
              </button>
            )}
            <button type="button" className="btn btn-ghost btn-sm" disabled={Boolean(busy)} onClick={() => setEditing(true)} aria-label={`Edit: ${finding.claim}`}>
              <Pencil aria-hidden="true" /> Edit
            </button>
            {finding.decision !== "dropped" && (
              <button type="button" className="btn btn-ghost btn-sm" disabled={Boolean(busy)} onClick={() => act("drop", () => onDecide({ decision: "dropped" }))} aria-label={`Drop: ${finding.claim}`}>
                <Trash2 aria-hidden="true" /> Drop
              </button>
            )}
            <button type="button" className="btn btn-ghost btn-sm" disabled={Boolean(busy)} onClick={() => act("challenge", onChallenge)} aria-label={`Challenge: ${finding.claim}`}>
              {busy === "challenge" ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Scale aria-hidden="true" />} Challenge
            </button>
            {decided && (
              <button type="button" className="btn btn-ghost btn-sm" disabled={Boolean(busy)} onClick={() => act("undo", () => onDecide({ decision: "pending" }))} aria-label={`Undo decision: ${finding.claim}`}>
                <Undo2 aria-hidden="true" /> Undo
              </button>
            )}
          </>
        )}
      </div>
    </li>
  );
}

export function ReviewPage({ onNavigate, onStart }) {
  const { readOnly } = useProjects();
  const { run, loading, error, review, decide, challenge } = useRun();
  const [filter, setFilter] = useState("pending");
  const [drawer, setDrawer] = useState(null);
  const [bulkBusy, setBulkBusy] = useState("");

  if (loading) return <LoadingState message="Loading the review..." />;
  if (!run) {
    return (
      <div className="mx-auto w-full max-w-[820px] space-y-6">
        <PageHeader title="Review" description="Keep, edit, drop or challenge each finding before anything is final." />
        <EmptyState
          title="Nothing to review yet"
          description="Run an analysis first."
          action={!readOnly && <button type="button" className="btn btn-primary btn-sm" onClick={onStart}>Run the analysis</button>}
        />
      </div>
    );
  }

  const active = ACTIVE.includes(run.status);
  const locked = readOnly || Boolean(run.report_exported_at);
  const findings = run.findings || [];
  const byRef = Object.fromEntries((run.sources || []).map((s) => [s.ref, s]));
  const d = run.decisions || { pending: 0, kept: 0, edited: 0, dropped: 0 };
  const pendingVerified = findings.filter((f) => f.decision === "pending" && f.verified === "verified").length;
  const visible = findings.filter((f) =>
    filter === "all" ? true : filter === "kept" ? ["kept", "edited"].includes(f.decision) : f.decision === filter
  );
  const bulk = async (action) => {
    setBulkBusy(action);
    try {
      await review(action);
    } catch {
      /* banner */
    } finally {
      setBulkBusy("");
    }
  };

  return (
    <div className="mx-auto w-full max-w-[820px] space-y-5">
      <PageHeader
        title="Review"
        description="Nothing becomes a report until you decide. Keep what's right, edit what's almost right, drop the rest, challenge anything doubtful."
      />
      <ErrorBanner message={error} />
      {active && <LoadingState message="The analysis is still running. Review opens when it finishes." />}
      {run.report_exported_at && <Notice tone="neutral">The report was exported, so these decisions are final. Run a new analysis to revisit them.</Notice>}

      {!active && findings.length > 0 && (
        <div className="card flex flex-wrap items-center gap-3 p-4">
          <p className="flex-1 text-sm text-fg">
            <span className="font-semibold">{d.pending}</span> to review · {d.kept + d.edited} kept · {d.dropped} dropped
          </p>
          {!locked && pendingVerified > 0 && (
            <button type="button" className="btn btn-primary btn-sm" disabled={Boolean(bulkBusy)} onClick={() => bulk("approve_verified")}>
              {bulkBusy === "approve_verified" ? <Loader2 className="animate-spin" aria-hidden="true" /> : <CheckCheck aria-hidden="true" />}
              Approve all verified ({pendingVerified})
            </button>
          )}
          {!locked && d.pending > 0 && (
            <button type="button" className="btn btn-secondary btn-sm" disabled={Boolean(bulkBusy)} onClick={() => bulk("keep_pending")}>
              Keep the rest ({d.pending})
            </button>
          )}
          {d.pending === 0 && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => onNavigate("report")}>
              Review complete · Open the report
            </button>
          )}
        </div>
      )}

      {!active && findings.length > 0 && (
        <div role="tablist" aria-label="Filter findings" className="flex flex-wrap gap-1.5">
          {FILTERS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={filter === id}
              onClick={() => setFilter(id)}
              className={`btn btn-sm ${filter === id ? "btn-secondary" : "btn-ghost"}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {!active && findings.length === 0 && <EmptyState title="No findings in this analysis" description="Every section was unavailable. Retry a section from its page." />}

      {visible.length > 0 ? (
        <ul className="space-y-4">
          {visible.map((f) => (
            <ReviewRow
              key={`${f.id}-${f.decision}-${f.edited_text || ""}`}
              finding={f}
              source={byRef[f.source_ref]}
              locked={locked}
              onOpenSource={setDrawer}
              onDecide={(body) => decide(f.id, body)}
              onChallenge={() => challenge(f.id)}
            />
          ))}
        </ul>
      ) : (
        !active && findings.length > 0 && <p className="text-sm text-fg-subtle">Nothing here.</p>
      )}
      {drawer && <SourceDrawer runId={run.id} refNo={drawer.ref} quote={drawer.quote} onClose={() => setDrawer(null)} />}
    </div>
  );
}
