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
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-white sm:text-2xl">Review Queue</h1>
          <p className="text-sm text-slate-400">
            Verify evidence quotes and approve, edit, or reject findings before reporting.
          </p>
        </div>
        <button
          type="button"
          onClick={loadReviews}
          disabled={loading}
          className="inline-flex items-center gap-1.5 self-start rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 sm:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap gap-2">
        {FILTERS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              filter === tab.id
                ? "bg-indigo-600 text-white"
                : "border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800"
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
                className="rounded-xl border border-slate-800 bg-slate-900/75 p-4 sm:p-6"
              >
                {/* Header */}
                <div className="flex flex-col gap-2 border-b border-slate-800 pb-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-bold text-white">
                        {item.competitor_name}
                      </span>
                      <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                        {item.page_type}
                      </span>
                      {item.category && (
                        <span className="rounded bg-indigo-500/20 px-2 py-0.5 text-[11px] text-indigo-300">
                          {item.category}
                        </span>
                      )}
                      {item.importance && (
                        <span className="rounded bg-purple-500/20 px-2 py-0.5 text-[11px] uppercase text-purple-300">
                          {item.importance}
                        </span>
                      )}
                      <span
                        className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium ${
                          item.is_verified
                            ? "bg-emerald-500/20 text-emerald-300"
                            : "bg-amber-500/20 text-amber-300"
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
                        <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-amber-200">
                          {item.analysis_status}
                        </span>
                      )}
                    </div>

                    <a
                      href={item.source_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex max-w-full items-center gap-1 text-xs text-indigo-400 hover:text-indigo-300"
                    >
                      <span className="truncate">{item.source_url}</span>
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </a>
                  </div>

                  <div className="flex items-center gap-2 text-xs text-slate-400">
                    <span className="rounded-full border border-slate-700 px-2.5 py-0.5 capitalize text-slate-200">
                      {item.decision}
                    </span>
                    <span>{new Date(item.detected_at).toLocaleString()}</span>
                  </div>
                </div>

                {/* Summary & Evidence Quote */}
                <div className="mt-4 space-y-3">
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Summary
                    </div>
                    <p className="mt-1 text-sm leading-relaxed text-slate-100">
                      {displayedSummary}
                    </p>
                  </div>

                  {item.evidence_quote && (
                    <blockquote className="flex items-start gap-2 rounded-lg border-l-4 border-indigo-500 bg-slate-950/70 p-3 text-xs text-slate-200">
                      <Quote className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-400" />
                      <span>“{item.evidence_quote}”</span>
                    </blockquote>
                  )}

                  {/* Before / After Comparison */}
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <div className="rounded-lg border border-rose-500/20 bg-rose-950/20 p-3">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-rose-300">
                        Before
                      </div>
                      <pre className="mt-1.5 whitespace-pre-wrap break-words font-mono text-xs text-rose-100/90">
                        {item.before_text || "(none removed)"}
                      </pre>
                    </div>
                    <div className="rounded-lg border border-emerald-500/20 bg-emerald-950/20 p-3">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
                        After
                      </div>
                      <pre className="mt-1.5 whitespace-pre-wrap break-words font-mono text-xs text-emerald-100/90">
                        {item.after_text || "(none added)"}
                      </pre>
                    </div>
                  </div>
                </div>

                {/* Edit Drawer */}
                {isEditing && (
                  <div className="mt-4 space-y-3 rounded-lg border border-indigo-500/30 bg-slate-950/80 p-4">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-300">
                        Edited summary
                      </label>
                      <textarea
                        rows={3}
                        value={editedText}
                        onChange={(e) => setEditedText(e.target.value)}
                        className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2.5 text-sm text-white focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-300">
                        Reviewer notes (optional)
                      </label>
                      <input
                        type="text"
                        value={editNotes}
                        onChange={(e) => setEditNotes(e.target.value)}
                        placeholder="Why this edit was made..."
                        className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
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
                        className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Save & Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300 hover:bg-slate-800"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {/* Decision Buttons */}
                {!isEditing && (
                  <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-800 pt-4">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        submitDecision(item.insight_id, { decision: "approved" })
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => startEdit(item)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700 disabled:opacity-50"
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
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-950/50 px-3.5 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-900/60 disabled:opacity-50"
                    >
                      <X className="h-3.5 w-3.5" />
                      Reject
                    </button>
                  </div>
                )}

                {/* Reviewer Audit Trail */}
                {(item.reviewer_name || item.original_ai_text) && (
                  <div className="mt-4 space-y-1 rounded-lg bg-slate-950/60 p-3 text-xs text-slate-400">
                    {item.reviewer_name && (
                      <div>
                        Reviewed by{" "}
                        <span className="font-medium text-slate-200">
                          {item.reviewer_name}
                        </span>
                        {item.reviewed_at && (
                          <> on {new Date(item.reviewed_at).toLocaleString()}</>
                        )}
                      </div>
                    )}
                    {item.original_ai_text && (
                      <div>
                        <span className="font-medium text-slate-300">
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
