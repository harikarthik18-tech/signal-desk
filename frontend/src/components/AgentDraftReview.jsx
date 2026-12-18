import React, { useState } from "react";
import { Check, Pencil, X } from "lucide-react";
import { loadRuns, saveRuns } from "../lib/researchStore";
import { CardHeader, StatusBadge } from "./ui";
import { ExportButtons } from "./ExportButtons";
import { Markdown, markdownPreview } from "./Markdown";

const ACTIVITY_TITLES = {
  research: "AI Research Agent",
  ideation: "Ideation",
  discovery: "Customer Discovery",
  market: "Market Research",
  leads: "Lead Generation",
  gtm: "Go-To-Market",
  investor: "Investor Preparation",
};

// Review Center filter id -> run status stored by the Research Agent / AI Studio.
const FILTER_TO_STATUS = {
  pending: "draft",
  approved: "approved",
  edited: "edited",
  rejected: "rejected",
};

export function countPendingDrafts() {
  return loadRuns().filter((r) => r.status === "draft").length;
}

function headline(run) {
  const inputs = run.inputs || {};
  return (
    inputs.topic ||
    inputs.market ||
    inputs.problem ||
    inputs.product ||
    inputs.icp ||
    markdownPreview(run.output) ||
    "Untitled draft"
  ).slice(0, 120);
}

/**
 * Research Agent and AI Studio drafts awaiting a human decision.
 * They are stored on this device, so they are reviewed here alongside
 * competitor-scan findings with the same Approve / Edit / Reject actions.
 */
export function AgentDraftReview({ filter = "pending", onReviewed }) {
  const [runs, setRuns] = useState(() => loadRuns());
  const [editingId, setEditingId] = useState(null);
  const [editText, setEditText] = useState("");
  const [rejectingId, setRejectingId] = useState(null);
  const [rejectReason, setRejectReason] = useState("");

  const wanted = FILTER_TO_STATUS[filter];
  const visible = wanted ? runs.filter((r) => r.status === wanted) : runs;

  const decide = (id, status, extra = {}) => {
    const now = Date.now();
    const next = loadRuns().map((r) =>
      r.id !== id
        ? r
        : {
            ...r,
            status,
            ...extra,
            reviewedAt: r.reviewedAt || new Date(now).toISOString(),
            reviewSeconds:
              r.reviewSeconds ??
              Math.max(0, Math.round((now - new Date(r.createdAt).getTime()) / 1000)),
          }
    );
    saveRuns(next);
    setRuns(next);
    setEditingId(null);
    setRejectingId(null);
    setRejectReason("");
    onReviewed?.();
  };

  return (
    <section aria-labelledby="agent-drafts-title" className="space-y-3">
      <div>
        <h2 id="agent-drafts-title" className="section-title">
          Research &amp; AI Studio drafts
        </h2>
        <p className="section-desc">Nothing an agent writes is final until you approve it here.</p>
      </div>

      {visible.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line-strong px-4 py-6 text-center text-sm text-fg-muted">
          {filter === "pending"
            ? "No drafts waiting. Run the AI Research Agent or AI Studio to create one."
            : "No drafts with this status."}
        </p>
      ) : (
        <ul className="space-y-3">
          {visible.map((run) => (
            <li key={run.id} className="card">
              <CardHeader
                as="h3"
                title={headline(run)}
                description={`${ACTIVITY_TITLES[run.activity] || run.activity} · ${new Date(run.createdAt).toLocaleString()}`}
                actions={
                  <StatusBadge
                    status={run.status === "draft" ? "pending" : run.status}
                    label={run.status === "draft" ? "pending" : run.status}
                  />
                }
              />

              {editingId === run.id ? (
                <div className="card-body space-y-3">
                  <label htmlFor={`draft-edit-${run.id}`} className="field-label">
                    Edit the draft before approving
                  </label>
                  <textarea
                    id={`draft-edit-${run.id}`}
                    rows={12}
                    value={editText}
                    onChange={(e) => setEditText(e.target.value)}
                    className="textarea font-mono text-sm"
                  />
                  <div className="flex gap-2">
                    <button type="button" onClick={() => decide(run.id, "edited", { output: editText })} className="btn btn-primary btn-sm">
                      Save &amp; approve draft
                    </button>
                    <button type="button" onClick={() => setEditingId(null)} className="btn btn-secondary btn-sm">
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="card-body">
                  <Markdown className="max-h-96 overflow-y-auto">{run.output}</Markdown>
                  {run.rejectReason && (
                    <p className="mt-3 text-sm text-fg-muted">Rejection reason: {run.rejectReason}</p>
                  )}
                </div>
              )}

              {rejectingId === run.id && (
                <div className="card-body space-y-3 border-t border-line">
                  <label htmlFor={`draft-reject-${run.id}`} className="field-label">
                    Why are you rejecting it? (optional)
                  </label>
                  <input
                    id={`draft-reject-${run.id}`}
                    type="text"
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    className="input"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => decide(run.id, "rejected", { rejectReason: rejectReason.trim() })}
                      className="btn btn-danger btn-sm"
                    >
                      Confirm reject
                    </button>
                    <button type="button" onClick={() => setRejectingId(null)} className="btn btn-secondary btn-sm">
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {(run.status === "approved" || run.status === "edited") && (
                <div className="card-footer">
                  <ExportButtons title={headline(run)} content={run.output || ""} />
                </div>
              )}

              {run.status === "draft" && editingId !== run.id && rejectingId !== run.id && (
                <div className="card-footer">
                  <button type="button" onClick={() => decide(run.id, "approved")} className="btn btn-primary btn-sm">
                    <Check aria-hidden="true" /> Approve draft
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(run.id);
                      setEditText(run.output || "");
                    }}
                    className="btn btn-secondary btn-sm"
                  >
                    <Pencil aria-hidden="true" /> Edit draft
                  </button>
                  <button type="button" onClick={() => setRejectingId(run.id)} className="btn btn-danger btn-sm">
                    <X aria-hidden="true" /> Reject draft
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
