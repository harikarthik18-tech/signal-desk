import React, { useCallback, useEffect, useState } from "react";
import {
  Check,
  CheckCircle2,
  ExternalLink,
  Pencil,
  Quote,
  RefreshCw,
  ShieldAlert,
  X,
} from "lucide-react";
import { decideReview, extractErrorMessage, listReviews } from "../api/client";
import { EmptyState, ErrorBanner, LoadingState } from "../components/StateViews";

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
    <div className="flex min-w-0 flex-1 flex-col gap-4 sm:gap-5">
      <div className="flex shrink-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-dark sm:text-2xl">
            Review Queue
          </h1>
          <p className="text-xs text-text/75 sm:text-sm">
            Verify evidence quotes and approve, edit, or reject findings before reporting.
          </p>
        </div>
        <button
          type="button"
          onClick={loadReviews}
          disabled={loading}
          className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg border border-beige bg-secondary-bg px-3 py-2 text-xs font-medium text-text transition hover:bg-light-sand sm:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {/* Filter Tabs */}
      <div className="flex shrink-0 flex-wrap gap-2">
        {FILTERS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              filter === tab.id
                ? "bg-primary text-secondary-bg shadow-xs"
                : "border border-beige bg-secondary-bg text-text hover:bg-light-sand"
            }`}
          >
            {tab.label}
          </button>
        ))}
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
        <div className="space-y-5">
          {items.map((item) => {
            const isBusy = busyInsightId === item.insight_id;
            const isEditing = editingId === item.insight_id;
            const displayedSummary =
              item.decision === "edited" && item.edited_summary
                ? item.edited_summary
                : item.summary || "AI summary unavailable";

            return (
              <article
                key={item.insight_id}
                className="rounded-xl border border-beige bg-secondary-bg p-4 sm:p-6"
              >
                {/* Header */}
                <div className="flex flex-col gap-2 border-b border-beige pb-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-bold text-dark">
                        {item.competitor_name}
                      </span>
                      <span className="rounded border border-beige bg-light-sand/70 px-2 py-0.5 text-[11px] text-dark">
                        {item.page_type}
                      </span>
                      {item.category && (
                        <span className="rounded bg-primary/15 px-2 py-0.5 text-[11px] font-medium text-primary">
                          {item.category}
                        </span>
                      )}
                      {item.importance && (
                        <span className="rounded bg-primary px-2 py-0.5 text-[11px] font-medium uppercase text-secondary-bg">
                          {item.importance}
                        </span>
                      )}
                      <span
                        className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium ${
                          item.is_verified
                            ? "border-primary/30 bg-primary/10 text-primary"
                            : "border-beige bg-light-sand text-dark"
                        }`}
                      >
                        {item.is_verified ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : (
                          <ShieldAlert className="h-3 w-3" />
                        )}
                        {item.is_verified ? "Verified quote" : "Unverified"}
                      </span>
                      {item.analysis_status !== "analyzed" && (
                        <span className="rounded border border-beige bg-light-sand px-2 py-0.5 text-[11px] text-dark">
                          {item.analysis_status}
                        </span>
                      )}
                    </div>

                    <a
                      href={item.source_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex max-w-full min-w-0 items-center gap-1 text-xs text-primary hover:text-dark"
                    >
                      <span className="truncate">{item.source_url}</span>
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </a>
                  </div>

                  <div className="flex items-center gap-2 text-xs text-text/70">
                    <span className="rounded-full border border-beige bg-primary-bg px-2.5 py-0.5 font-medium capitalize text-dark">
                      {item.decision}
                    </span>
                    <span>{new Date(item.detected_at).toLocaleString()}</span>
                  </div>
                </div>

                {/* Summary & Evidence Quote */}
                <div className="mt-4 space-y-3">
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-text/65">
                      Summary
                    </div>
                    <p className="mt-1 text-sm leading-relaxed text-text">
                      {displayedSummary}
                    </p>
                  </div>

                  {item.evidence_quote && (
                    <blockquote className="flex items-start gap-2 rounded-lg border border-beige border-l-4 border-l-primary bg-primary-bg/80 p-3 text-xs text-text">
                      <Quote className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                      <span>“{item.evidence_quote}”</span>
                    </blockquote>
                  )}

                  {/* Before / After Comparison */}
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <div className="rounded-lg border border-primary/30 bg-primary/5 p-3">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-primary">
                        Before
                      </div>
                      <pre className="mt-1.5 whitespace-pre-wrap break-words font-mono text-xs text-text">
                        {item.before_text || "(none removed)"}
                      </pre>
                    </div>
                    <div className="rounded-lg border border-beige bg-light-sand/45 p-3">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-dark">
                        After
                      </div>
                      <pre className="mt-1.5 whitespace-pre-wrap break-words font-mono text-xs text-text">
                        {item.after_text || "(none added)"}
                      </pre>
                    </div>
                  </div>
                </div>

                {/* Edit Drawer */}
                {isEditing && (
                  <div className="mt-4 space-y-3 rounded-lg border border-primary/35 bg-primary-bg p-4">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-text">
                        Edited summary
                      </label>
                      <textarea
                        rows={3}
                        value={editedText}
                        onChange={(e) => setEditedText(e.target.value)}
                        className="w-full rounded-lg border border-beige bg-secondary-bg p-2.5 text-sm text-text focus:border-primary focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-text">
                        Reviewer notes (optional)
                      </label>
                      <input
                        type="text"
                        value={editNotes}
                        onChange={(e) => setEditNotes(e.target.value)}
                        placeholder="Why this edit was made..."
                        className="w-full rounded-lg border border-beige bg-secondary-bg px-3 py-2 text-sm text-text placeholder-text/50 focus:border-primary focus:outline-none"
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
                        className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-secondary-bg transition hover:bg-primary/90 disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Save & Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded-lg border border-beige bg-secondary-bg px-3 py-2 text-xs font-medium text-text transition hover:bg-light-sand"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {/* Decision Buttons */}
                {!isEditing && (
                  <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-beige pt-4">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        submitDecision(item.insight_id, { decision: "approved" })
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-secondary-bg transition hover:bg-primary/90 disabled:opacity-50"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => startEdit(item)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-beige bg-light-sand/65 px-3.5 py-2 text-xs font-semibold text-dark transition hover:bg-light-sand disabled:opacity-50"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        submitDecision(item.insight_id, { decision: "rejected" })
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/10 px-3.5 py-2 text-xs font-semibold text-primary transition hover:bg-primary/20 disabled:opacity-50"
                    >
                      <X className="h-3.5 w-3.5" />
                      Reject
                    </button>
                  </div>
                )}

                {/* Reviewer Audit Trail */}
                {(item.reviewer_name || item.original_ai_text) && (
                  <div className="mt-4 space-y-1 rounded-lg border border-beige bg-primary-bg/70 p-3 text-xs text-text/75">
                    {item.reviewer_name && (
                      <div>
                        Reviewed by{" "}
                        <span className="font-semibold text-dark">
                          {item.reviewer_name}
                        </span>
                        {item.reviewed_at && (
                          <> on {new Date(item.reviewed_at).toLocaleString()}</>
                        )}
                      </div>
                    )}
                    {item.original_ai_text && (
                      <div>
                        <span className="font-semibold text-dark">
                          Original AI text:
                        </span>{" "}
                        {item.original_ai_text}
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
