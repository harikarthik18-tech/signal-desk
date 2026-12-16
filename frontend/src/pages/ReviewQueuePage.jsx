import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ExternalLink,
  Eye,
  Loader2,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  Repeat,
  ShieldAlert,
  X,
} from "lucide-react";
import { KEYS, readJson, writeJson } from "../lib/researchStore";
import {
  decideReview,
  extractErrorMessage,
  listReviews,
  withAuthToken,
} from "../api/client";
import { EmptyState, ErrorBanner, LoadingState } from "../components/StateViews";
import { Notice, PageHeader, StatusBadge } from "../components/ui";
import { AgentDraftReview } from "../components/AgentDraftReview";

const FILTERS = [
  { id: "pending", label: "Pending" },
  { id: "approved", label: "Approved" },
  { id: "edited", label: "Edited" },
  { id: "rejected", label: "Rejected" },
  { id: "all", label: "All" },
];

export function ReviewQueuePage({ onReviewed }) {
  const [filter, setFilter] = useState("pending");
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyInsightId, setBusyInsightId] = useState(null);

  const [rejectingId, setRejectingId] = useState(null);
  const [rejectReason, setRejectReason] = useState("");
  const [extras, setExtras] = useState(() => readJson(KEYS.reviewExtras, {}));

  const setExtra = (insightId, status) => {
    const next = { ...extras, [insightId]: { status, at: new Date().toISOString() } };
    setExtras(next);
    writeJson(KEYS.reviewExtras, next);
  };

  // Edit mode state
  const [editingId, setEditingId] = useState(null);
  const [editedText, setEditedText] = useState("");
  const [editNotes, setEditNotes] = useState("");

  const loadReviews = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await listReviews(filter);
      setItems(data);
    } catch (err) {
      setError(extractErrorMessage(err, "Failed to load review queue."));
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    loadReviews();
  }, [loadReviews]);

  const submitDecision = async (insightId, payload) => {
    setBusyInsightId(insightId);
    setError("");
    try {
      await decideReview(insightId, payload);
      setEditingId(null);
      await loadReviews();
      if (onReviewed) {
        onReviewed();
      }
    } catch (err) {
      setError(extractErrorMessage(err, "Failed to save review decision."));
    } finally {
      setBusyInsightId(null);
    }
  };

  const startEdit = (item) => {
    setEditingId(item.insight_id);
    setEditedText(item.edited_summary || item.summary || "");
    setEditNotes(item.notes || "");
  };

  return (
    <div className="page">
      <PageHeader
        title="Human Review Center"
        description="Everything the agents produce waits here. Approve, edit or reject it before it reaches a report."
        actions={
          <button type="button" onClick={loadReviews} disabled={loading} className="btn btn-secondary">
            <RefreshCw className={loading ? "animate-spin" : ""} aria-hidden="true" />
            Refresh
          </button>
        }
      />

      {/* Filter tabs */}
      <div role="group" aria-label="Filter findings" className="flex gap-1 overflow-x-auto border-b border-line">
        {FILTERS.map((tab) => {
          const active = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-pressed={active}
              onClick={() => setFilter(tab.id)}
              className={`-mb-px cursor-pointer border-b-2 px-3 py-2 text-sm whitespace-nowrap transition-colors ${
                active
                  ? "border-fg font-medium text-fg"
                  : "border-transparent text-fg-muted hover:border-line-strong hover:text-fg"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <AgentDraftReview key={filter} filter={filter} onReviewed={onReviewed} />

      <div>
        <h2 className="section-title">Competitor scan findings</h2>
        <p className="section-desc">Changes detected on tracked competitor pages, with the evidence quote.</p>
      </div>

      <ErrorBanner message={error} onRetry={loadReviews} />

      {loading && items.length === 0 ? (
        <LoadingState message="Loading review queue..." />
      ) : items.length === 0 ? (
        <EmptyState
          title={`No ${filter === "all" ? "" : filter + " "}findings`}
          description="Findings appear here after a competitor page changes between scans."
        />
      ) : (
        <div className="space-y-4">
          {items.map((item) => {
            const isBusy = busyInsightId === item.insight_id;
            const isEditing = editingId === item.insight_id;
            const displayedSummary =
              item.decision === "edited" && item.edited_summary
                ? item.edited_summary
                : item.summary || "AI summary unavailable";

            return (
              <article key={item.insight_id} className="card overflow-hidden">
                {/* Header */}
                <div className="card-header items-start">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="mr-1 text-base font-semibold text-fg">{item.competitor_name}</h3>
                      <span className="badge badge-outline">{item.page_type}</span>
                      {item.category && <span className="badge">{item.category}</span>}
                      {item.importance && <span className="badge">Importance: {item.importance}</span>}
                      {item.is_verified ? (
                        <StatusBadge tone="success" icon={CheckCircle2} label="Verified quote" />
                      ) : (
                        <StatusBadge tone="warning" icon={ShieldAlert} label="Unverified" />
                      )}
                      {item.analysis_status !== "analyzed" && (
                        <StatusBadge tone="warning" icon={AlertTriangle} label={item.analysis_status} />
                      )}
                      {item.confidence != null && (
                        <span className="badge">
                          Confidence:{" "}
                          {item.confidence <= 1 ? `${Math.round(item.confidence * 100)}%` : item.confidence}
                        </span>
                      )}
                      {extras[item.insight_id] && (
                        <span className="badge badge-solid">
                          {extras[item.insight_id].status === "verification"
                            ? "Marked for verification"
                            : "More research requested"}
                        </span>
                      )}
                    </div>

                    <a
                      href={item.source_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex max-w-full items-center gap-1 font-mono text-xs text-fg-muted hover:text-fg hover:underline"
                    >
                      <span className="truncate">{item.source_url}</span>
                      <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                    </a>
                  </div>

                  <div className="flex shrink-0 items-center gap-2 text-xs text-fg-subtle">
                    <StatusBadge status={item.decision} label={item.decision} />
                    <time dateTime={item.detected_at}>{new Date(item.detected_at).toLocaleString()}</time>
                  </div>
                </div>

                {/* Summary, evidence and diff */}
                <div className="card-body space-y-4">
                  <div>
                    <div className="eyebrow">Summary</div>
                    <p className="mt-1 text-base leading-relaxed text-fg">{displayedSummary}</p>
                  </div>

                  {item.evidence_quote && (
                    <figure>
                      <figcaption className="eyebrow mb-1">Evidence quote</figcaption>
                      <blockquote className="quote">“{item.evidence_quote}”</blockquote>
                    </figure>
                  )}

                  {item.limitations && (
                    <Notice tone="warning">
                      <span className="font-medium">Limitations:</span> {item.limitations}
                    </Notice>
                  )}

                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <div>
                      <div className="eyebrow mb-1 flex items-center gap-1">
                        <Minus className="h-3 w-3" aria-hidden="true" /> Before
                      </div>
                      <pre className="code-block min-h-16">{item.before_text || "(none removed)"}</pre>
                    </div>
                    <div>
                      <div className="eyebrow mb-1 flex items-center gap-1">
                        <Plus className="h-3 w-3" aria-hidden="true" /> After
                      </div>
                      <pre className="code-block min-h-16 border-line-strong bg-surface">
                        {item.after_text || "(none added)"}
                      </pre>
                    </div>
                  </div>

                  {item.screenshot_url && (
                    <figure className="overflow-hidden rounded-md border border-line">
                      <img
                        src={withAuthToken(item.screenshot_url)}
                        alt={`Latest screenshot of ${item.competitor_name || "tracked page"}`}
                        className="max-h-80 w-full object-cover object-top"
                        loading="lazy"
                      />
                      <figcaption className="border-t border-line px-3 py-2 text-xs text-fg-muted">
                        Latest page screenshot
                      </figcaption>
                    </figure>
                  )}
                </div>

                {/* Edit panel */}
                {isEditing && (
                  <div className="space-y-4 border-t border-line bg-canvas px-4 py-4 sm:px-6">
                    <div>
                      <label htmlFor={`edit-summary-${item.insight_id}`} className="field-label">
                        Edited summary
                      </label>
                      <textarea
                        id={`edit-summary-${item.insight_id}`}
                        rows={3}
                        value={editedText}
                        onChange={(e) => setEditedText(e.target.value)}
                        className="textarea"
                      />
                    </div>
                    <div>
                      <label htmlFor={`edit-notes-${item.insight_id}`} className="field-label">
                        Reviewer notes (optional)
                      </label>
                      <input
                        id={`edit-notes-${item.insight_id}`}
                        type="text"
                        value={editNotes}
                        onChange={(e) => setEditNotes(e.target.value)}
                        placeholder="Why this edit was made..."
                        className="input"
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={isBusy || !editedText.trim()}
                        onClick={() =>
                          submitDecision(item.insight_id, {
                            decision: "edited",
                            edited_summary: editedText.trim(),
                            notes: editNotes.trim() || undefined,
                          })
                        }
                        className="btn btn-primary btn-sm"
                      >
                        {isBusy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Check aria-hidden="true" />}
                        Save & Approve
                      </button>
                      <button type="button" onClick={() => setEditingId(null)} className="btn btn-secondary btn-sm">
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {/* Reject panel */}
                {rejectingId === item.insight_id && (
                  <div className="space-y-3 border-t border-line bg-canvas px-4 py-4 sm:px-6">
                    <label htmlFor={`reject-reason-${item.insight_id}`} className="field-label">
                      Reason for rejection *
                    </label>
                    <textarea
                      id={`reject-reason-${item.insight_id}`}
                      rows={2}
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="Why is this finding being rejected? (required)"
                      className="textarea"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={isBusy || !rejectReason.trim()}
                        onClick={() => {
                          setRejectingId(null);
                          submitDecision(item.insight_id, {
                            decision: "rejected",
                            notes: rejectReason.trim(),
                          });
                        }}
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

                {/* Decision buttons */}
                {!isEditing && (
                  <div className="card-footer">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => submitDecision(item.insight_id, { decision: "approved" })}
                      className="btn btn-primary btn-sm"
                    >
                      {isBusy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Check aria-hidden="true" />}
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => startEdit(item)}
                      className="btn btn-secondary btn-sm"
                    >
                      <Pencil aria-hidden="true" />
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setRejectingId(item.insight_id);
                        setRejectReason("");
                      }}
                      className="btn btn-danger btn-sm"
                    >
                      <X aria-hidden="true" />
                      Reject
                    </button>
                    <span className="mx-1 hidden h-5 w-px bg-line sm:block" aria-hidden="true" />
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setExtra(item.insight_id, "more-research")}
                      className="btn btn-ghost btn-sm"
                    >
                      <Repeat aria-hidden="true" />
                      Request More Research
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setExtra(item.insight_id, "verification")}
                      className="btn btn-ghost btn-sm"
                    >
                      <Eye aria-hidden="true" />
                      Mark for Verification
                    </button>
                  </div>
                )}

                {/* Reviewer audit trail */}
                {(item.reviewer_name || item.original_ai_text) && (
                  <div className="space-y-1 border-t border-line bg-canvas px-4 py-3 text-xs text-fg-muted sm:px-6">
                    {item.reviewer_name && (
                      <div>
                        Reviewed by <span className="font-medium text-fg">{item.reviewer_name}</span>
                        {item.reviewed_at && <> on {new Date(item.reviewed_at).toLocaleString()}</>}
                      </div>
                    )}
                    {item.original_ai_text && (
                      <div>
                        <span className="font-medium text-fg">Original AI text:</span> {item.original_ai_text}
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
