import React, { useCallback, useEffect, useState } from "react";
import {
  Check,
  CheckCircle2,
  ExternalLink,
  Eye,
  Pencil,
  Quote,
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
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold font-display-serif text-[#5c1126] sm:text-2xl">Human Review Center</h1>
          <p className="text-sm text-[#6b5844]">
            Verify evidence quotes and approve, edit, or reject findings before reporting.
          </p>
        </div>
        <button
          type="button"
          onClick={loadReviews}
          disabled={loading}
          className="inline-flex items-center gap-1.5 self-start rounded-lg border border-[#ddc9ae] bg-white/85 px-3 py-2 text-xs font-medium text-[#3d2c1c] hover:bg-[#f3e2d3] sm:self-auto"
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
                ? "bg-[#67132b] text-white"
                : "border border-[#ecdcc8] bg-white/85 text-[#4a3b2c] hover:bg-[#f3e2d3]"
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
                className="rounded-xl border border-[#ecdcc8] bg-white/85 p-4 sm:p-6"
              >
                {/* Header */}
                <div className="flex flex-col gap-2 border-b border-[#ecdcc8] pb-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-bold text-[#241a12]">
                        {item.competitor_name}
                      </span>
                      <span className="rounded bg-[#f3e2d3] px-2 py-0.5 text-[11px] text-[#4a3b2c]">
                        {item.page_type}
                      </span>
                      {item.category && (
                        <span className="rounded bg-[#8e1f3f]/20 px-2 py-0.5 text-[11px] text-[#67132b]">
                          {item.category}
                        </span>
                      )}
                      {item.importance && (
                        <span className="rounded bg-purple-100 px-2 py-0.5 text-[11px] uppercase text-purple-700">
                          {item.importance}
                        </span>
                      )}
                      <span
                        className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium ${
                          item.is_verified
                            ? "bg-emerald-100 text-emerald-700"
                            : "bg-amber-100 text-amber-700"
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
                        <span className="rounded bg-[#f3e2d3] px-2 py-0.5 text-[11px] text-amber-700">
                          {item.analysis_status}
                        </span>
                      )}
                      {item.confidence != null && (
                        <span className="rounded bg-sky-100 px-2 py-0.5 text-[11px] font-medium text-sky-700">
                          Confidence: {item.confidence <= 1 ? `${Math.round(item.confidence * 100)}%` : item.confidence}
                        </span>
                      )}
                      {extras[item.insight_id] && (
                        <span className="rounded bg-[#67132b] px-2 py-0.5 text-[11px] font-bold text-white">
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
                      className="inline-flex max-w-full items-center gap-1 text-xs text-[#67132b] hover:text-[#67132b]"
                    >
                      <span className="truncate">{item.source_url}</span>
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </a>
                  </div>

                  <div className="flex items-center gap-2 text-xs text-[#6b5844]">
                    <span className="rounded-full border border-[#ddc9ae] px-2.5 py-0.5 capitalize text-[#3d2c1c]">
                      {item.decision}
                    </span>
                    <span>{new Date(item.detected_at).toLocaleString()}</span>
                  </div>
                </div>

                {/* Summary & Evidence Quote */}
                <div className="mt-4 space-y-3">
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6b5844]">
                      Summary
                    </div>
                    <p className="mt-1 text-sm leading-relaxed text-[#241a12]">
                      {displayedSummary}
                    </p>
                  </div>

                  {item.evidence_quote && (
                    <blockquote className="flex items-start gap-2 rounded-lg border-l-4 border-[#67132b] bg-[#fdfaf3] p-3 text-xs text-[#3d2c1c]">
                      <Quote className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#67132b]" />
                      <span>“{item.evidence_quote}”</span>
                    </blockquote>
                  )}

                  {item.limitations && (
                    <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                      <span className="font-bold">Limitations:</span> {item.limitations}
                    </p>
                  )}

                  {/* Before / After Comparison */}
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <div className="rounded-lg border border-rose-200 bg-rose-50 p-3">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-rose-600">
                        Before
                      </div>
                      <pre className="mt-1.5 whitespace-pre-wrap break-words font-mono text-xs text-rose-800">
                        {item.before_text || "(none removed)"}
                      </pre>
                    </div>
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-600">
                        After
                      </div>
                      <pre className="mt-1.5 whitespace-pre-wrap break-words font-mono text-xs text-emerald-800">
                        {item.after_text || "(none added)"}
                      </pre>
                    </div>
                  </div>

                  {item.screenshot_url && (
                    <figure className="overflow-hidden rounded-lg border border-[#ddc9ae] bg-white">
                      <img
                        src={withAuthToken(item.screenshot_url)}
                        alt={`Latest screenshot of ${item.competitor_name || "tracked page"}`}
                        className="max-h-80 w-full object-cover object-top"
                        loading="lazy"
                      />
                      <figcaption className="border-t border-[#ecdcc8] px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-[#6b5844]">
                        Latest page screenshot
                      </figcaption>
                    </figure>
                  )}
                </div>

                {/* Edit Drawer */}
                {isEditing && (
                  <div className="mt-4 space-y-3 rounded-lg border border-[#67132b]/25 bg-[#fdfaf3] p-4">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[#4a3b2c]">
                        Edited summary
                      </label>
                      <textarea
                        rows={3}
                        value={editedText}
                        onChange={(e) => setEditedText(e.target.value)}
                        className="w-full rounded-lg border border-[#ddc9ae] bg-white/85 p-2.5 text-sm text-[#241a12] focus:border-[#67132b] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[#4a3b2c]">
                        Reviewer notes (optional)
                      </label>
                      <input
                        type="text"
                        value={editNotes}
                        onChange={(e) => setEditNotes(e.target.value)}
                        placeholder="Why this edit was made..."
                        className="w-full rounded-lg border border-[#ddc9ae] bg-white/85 px-3 py-2 text-sm text-[#241a12] focus:border-[#67132b] focus:outline-none"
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
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#67132b] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#7d1a36] disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Save & Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded-lg border border-[#ddc9ae] px-3 py-2 text-xs text-[#4a3b2c] hover:bg-[#f3e2d3]"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {rejectingId === item.insight_id && (
                  <div className="mt-4 space-y-3 rounded-lg border border-rose-300 bg-rose-50 p-4">
                    <label htmlFor={`reject-reason-${item.insight_id}`} className="block text-xs font-bold text-rose-800">
                      Reason for rejection *
                    </label>
                    <textarea
                      id={`reject-reason-${item.insight_id}`}
                      rows={2}
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="Why is this finding being rejected? (required)"
                      className="w-full rounded-lg border border-rose-300 bg-white p-2.5 text-sm text-[#241a12] focus:border-rose-500 focus:outline-none"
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
                        className="rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                      >
                        Confirm reject
                      </button>
                      <button
                        type="button"
                        onClick={() => setRejectingId(null)}
                        className="rounded-lg border border-rose-300 bg-white px-3 py-2 text-xs text-rose-700 hover:bg-rose-100"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {/* Decision Buttons */}
                {!isEditing && (
                  <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#ecdcc8] pt-4">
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
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#ddc9ae] bg-[#f3e2d3] px-3.5 py-2 text-xs font-semibold text-[#241a12] hover:bg-[#f3e2d3] disabled:opacity-50"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setRejectingId(item.insight_id);
                        setRejectReason("");
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                    >
                      <X className="h-3.5 w-3.5" />
                      Reject
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setExtra(item.insight_id, "more-research")}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#ddc9ae] bg-white px-3.5 py-2 text-xs font-semibold text-[#3d2c1c] hover:border-[#67132b] disabled:opacity-50"
                    >
                      <Repeat className="h-3.5 w-3.5" />
                      Request More Research
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setExtra(item.insight_id, "verification")}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#ddc9ae] bg-white px-3.5 py-2 text-xs font-semibold text-[#3d2c1c] hover:border-[#67132b] disabled:opacity-50"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Mark for Verification
                    </button>
                  </div>
                )}

                {/* Reviewer Audit Trail */}
                {(item.reviewer_name || item.original_ai_text) && (
                  <div className="mt-4 space-y-1 rounded-lg bg-[#fdfaf3] p-3 text-xs text-[#6b5844]">
                    {item.reviewer_name && (
                      <div>
                        Reviewed by{" "}
                        <span className="font-medium text-[#3d2c1c]">
                          {item.reviewer_name}
                        </span>
                        {item.reviewed_at && (
                          <> on {new Date(item.reviewed_at).toLocaleString()}</>
                        )}
                      </div>
                    )}
                    {item.original_ai_text && (
                      <div>
                        <span className="font-medium text-[#4a3b2c]">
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
