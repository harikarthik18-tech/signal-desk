import React, { useCallback, useEffect, useState } from "react";
import {
  Download,
  ExternalLink,
  Loader2,
  PauseCircle,
  Pencil,
  Play,
  PlayCircle,
  Plus,
  Trash2,
} from "lucide-react";
import {
  addTrackedPage,
  collectPageNow,
  createCompetitor,
  deleteCompetitor,
  deleteTrackedPage,
  extractErrorMessage,
  listCompetitors,
  scanPageNow,
  updateCompetitor,
  updateTrackedPage,
} from "../api/client";
import { EmptyState, ErrorBanner, LoadingState } from "../components/StateViews";

export function CompetitorsPage() {
  const [competitors, setCompetitors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Add competitor form
  const [name, setName] = useState("");
  const [domain, setDomain] = useState("");
  const [description, setDescription] = useState("");
  const [creatingComp, setCreatingComp] = useState(false);

  // Edit competitor state
  const [editingCompId, setEditingCompId] = useState(null);
  const [editName, setEditName] = useState("");
  const [editDomain, setEditDomain] = useState("");

  // Per-competitor add-page form state
  const [pageDrafts, setPageDrafts] = useState({});
  const [busyPageId, setBusyPageId] = useState(null);

  const loadCompetitors = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await listCompetitors();
      setCompetitors(data);
    } catch (err) {
      setError(extractErrorMessage(err, "Failed to load competitors."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCompetitors();
  }, [loadCompetitors]);

  const handleCreateCompetitor = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    setCreatingComp(true);
    setError("");
    setNotice("");
    try {
      await createCompetitor({
        name: name.trim(),
        domain: domain.trim() || undefined,
        description: description.trim() || undefined,
      });
      setName("");
      setDomain("");
      setDescription("");
      setNotice("Competitor added.");
      await loadCompetitors();
    } catch (err) {
      setError(extractErrorMessage(err, "Could not add competitor."));
    } finally {
      setCreatingComp(false);
    }
  };

  const handleSaveCompetitor = async (competitorId) => {
    setError("");
    try {
      await updateCompetitor(competitorId, {
        name: editName.trim(),
        domain: editDomain.trim() || null,
      });
      setEditingCompId(null);
      await loadCompetitors();
    } catch (err) {
      setError(extractErrorMessage(err, "Could not update competitor."));
    }
  };

  const handleDeleteCompetitor = async (competitorId) => {
    setError("");
    setNotice("");
    try {
      await deleteCompetitor(competitorId);
      setNotice("Competitor deleted.");
      await loadCompetitors();
    } catch (err) {
      setError(extractErrorMessage(err, "Could not delete competitor."));
    }
  };

  const getDraft = (compId) =>
    pageDrafts[compId] || { url: "", page_type: "pricing" };

  const setDraft = (compId, patch) => {
    setPageDrafts((prev) => ({
      ...prev,
      [compId]: { ...getDraft(compId), ...patch },
    }));
  };

  const handleAddPage = async (e, compId) => {
    e.preventDefault();
    const draft = getDraft(compId);
    if (!draft.url.trim()) return;
    setError("");
    setNotice("");
    try {
      await addTrackedPage(compId, {
        url: draft.url.trim(),
        page_type: draft.page_type,
      });
      setDraft(compId, { url: "" });
      setNotice("Tracked URL added.");
      await loadCompetitors();
    } catch (err) {
      setError(extractErrorMessage(err, "Could not add URL."));
    }
  };

  const handleTogglePageActive = async (page) => {
    setBusyPageId(page.id);
    setError("");
    try {
      await updateTrackedPage(page.id, { is_active: !page.is_active });
      await loadCompetitors();
    } catch (err) {
      setError(extractErrorMessage(err, "Could not update URL status."));
    } finally {
      setBusyPageId(null);
    }
  };

  const handleDeletePage = async (pageId) => {
    setBusyPageId(pageId);
    setError("");
    try {
      await deleteTrackedPage(pageId);
      await loadCompetitors();
    } catch (err) {
      setError(extractErrorMessage(err, "Could not delete URL."));
    } finally {
      setBusyPageId(null);
    }
  };

  const handleCollectNow = async (pageId) => {
    setBusyPageId(pageId);
    setError("");
    setNotice("");
    try {
      const res = await collectPageNow(pageId);
      setNotice(
        res.success
          ? `Snapshot captured for ${res.url} (${res.snapshot?.fetch_method}).`
          : `Collection warning: ${res.warning || res.status}`
      );
      await loadCompetitors();
    } catch (err) {
      setError(extractErrorMessage(err, "Collection failed."));
    } finally {
      setBusyPageId(null);
    }
  };

  const handleScanPage = async (pageId) => {
    setBusyPageId(pageId);
    setError("");
    setNotice("");
    try {
      const res = await scanPageNow(pageId);
      setNotice(`Scan queued (task ${res.task_id}).`);
      await loadCompetitors();
    } catch (err) {
      setError(extractErrorMessage(err, "Could not enqueue scan."));
    } finally {
      setBusyPageId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold font-display-serif text-[#5c1126] sm:text-2xl">Competitors</h1>
        <p className="text-sm text-[#6b5844]">
          Add competitors and public URLs to monitor for pricing and product updates.
        </p>
      </div>

      <ErrorBanner message={error} onRetry={loadCompetitors} />

      {notice && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/40 px-4 py-3 text-sm text-emerald-200">
          {notice}
        </div>
      )}

      {/* Add Competitor Form */}
      <form
        onSubmit={handleCreateCompetitor}
        className="rounded-xl border border-[#ecdcc8] bg-white/85 p-4 sm:p-5"
      >
        <h2 className="text-sm font-semibold text-[#241a12]">Add Competitor</h2>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <input
            type="text"
            required
            placeholder="Competitor name (e.g. Acme Cloud)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded-lg border border-[#ddc9ae] bg-[#fdfaf3] px-3 py-2 text-sm text-[#241a12] placeholder-[#9b8a76] focus:border-[#67132b] focus:outline-none"
          />
          <input
            type="text"
            placeholder="Domain (e.g. acme.com)"
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
            className="rounded-lg border border-[#ddc9ae] bg-[#fdfaf3] px-3 py-2 text-sm text-[#241a12] placeholder-[#9b8a76] focus:border-[#67132b] focus:outline-none"
          />
          <input
            type="text"
            placeholder="Short note (optional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="rounded-lg border border-[#ddc9ae] bg-[#fdfaf3] px-3 py-2 text-sm text-[#241a12] placeholder-[#9b8a76] focus:border-[#67132b] focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={creatingComp}
          className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#67132b] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7d1a36] disabled:opacity-50"
        >
          {creatingComp ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Plus className="h-3.5 w-3.5" />
          )}
          Add Competitor
        </button>
      </form>

      {/* Competitor List */}
      {loading && competitors.length === 0 ? (
        <LoadingState message="Loading competitors..." />
      ) : competitors.length === 0 ? (
        <EmptyState
          title="No competitors tracked yet"
          description="Add your first competitor above, then attach public pricing, changelog, or docs URLs."
        />
      ) : (
        <div className="space-y-4">
          {competitors.map((comp) => {
            const draft = getDraft(comp.id);
            const isEditing = editingCompId === comp.id;

            return (
              <section
                key={comp.id}
                className="rounded-xl border border-[#ecdcc8] bg-white/85 p-4 sm:p-5"
              >
                <div className="flex flex-col gap-3 border-b border-[#ecdcc8] pb-4 sm:flex-row sm:items-start sm:justify-between">
                  {isEditing ? (
                    <div className="flex flex-1 flex-wrap gap-2">
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="rounded-lg border border-[#ddc9ae] bg-[#fdfaf3] px-3 py-1.5 text-sm text-[#241a12]"
                      />
                      <input
                        type="text"
                        value={editDomain}
                        onChange={(e) => setEditDomain(e.target.value)}
                        placeholder="Domain"
                        className="rounded-lg border border-[#ddc9ae] bg-[#fdfaf3] px-3 py-1.5 text-sm text-[#241a12]"
                      />
                      <button
                        type="button"
                        onClick={() => handleSaveCompetitor(comp.id)}
                        className="rounded-lg bg-[#67132b] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#7d1a36]"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingCompId(null)}
                        className="rounded-lg border border-[#ddc9ae] px-3 py-1.5 text-xs text-[#4a3b2c]"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-bold text-[#241a12]">{comp.name}</h3>
                        {comp.domain && (
                          <span className="rounded bg-[#f3e2d3] px-2 py-0.5 text-xs text-[#4a3b2c]">
                            {comp.domain}
                          </span>
                        )}
                      </div>
                      {comp.description && (
                        <p className="mt-1 text-xs text-[#6b5844]">{comp.description}</p>
                      )}
                    </div>
                  )}

                  {!isEditing && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCompId(comp.id);
                          setEditName(comp.name);
                          setEditDomain(comp.domain || "");
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#ddc9ae] px-2.5 py-1.5 text-xs text-[#4a3b2c] hover:bg-[#f3e2d3]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteCompetitor(comp.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 px-2.5 py-1.5 text-xs text-rose-300 hover:bg-rose-950/60"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
                    </div>
                  )}
                </div>

                {/* Add Page URL */}
                <form
                  onSubmit={(e) => handleAddPage(e, comp.id)}
                  className="mt-4 flex flex-col gap-2 sm:flex-row"
                >
                  <input
                    type="url"
                    required
                    placeholder="https://competitor.com/pricing"
                    value={draft.url}
                    onChange={(e) => setDraft(comp.id, { url: e.target.value })}
                    className="flex-1 rounded-lg border border-[#ddc9ae] bg-[#fdfaf3] px-3 py-2 text-sm text-[#241a12] placeholder-[#9b8a76] focus:border-[#67132b] focus:outline-none"
                  />
                  <select
                    aria-label="Page type"
                    value={draft.page_type}
                    onChange={(e) => setDraft(comp.id, { page_type: e.target.value })}
                    className="rounded-lg border border-[#ddc9ae] bg-[#fdfaf3] px-3 py-2 text-sm text-[#241a12] focus:border-[#67132b] focus:outline-none"
                  >
                    <option value="pricing">pricing</option>
                    <option value="changelog">changelog</option>
                    <option value="product">product</option>
                    <option value="docs">docs</option>
                    <option value="general">general</option>
                  </select>
                  <button
                    type="submit"
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#f3e2d3] px-3.5 py-2 text-xs font-semibold text-[#241a12] hover:bg-[#f3e2d3]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add URL
                  </button>
                </form>

                {/* Tracked Pages List */}
                {comp.tracked_pages.length === 0 ? (
                  <p className="mt-3 text-xs text-[#8a6f52]">
                    No tracked URLs added yet for {comp.name}.
                  </p>
                ) : (
                  <ul className="mt-4 divide-y divide-[#f3e8d8]/80 rounded-lg border border-[#ecdcc8] bg-[#fdfaf3]/50">
                    {comp.tracked_pages.map((page) => {
                      const isBusy = busyPageId === page.id;
                      return (
                        <li
                          key={page.id}
                          className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded bg-[#8e1f3f]/20 px-2 py-0.5 text-[11px] font-medium text-[#67132b]">
                                {page.page_type}
                              </span>
                              <span
                                className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                                  page.last_status === "ok"
                                    ? "bg-emerald-500/20 text-emerald-300"
                                    : page.last_status
                                    ? "bg-amber-500/20 text-amber-300"
                                    : "bg-[#f3e2d3] text-[#6b5844]"
                                }`}
                              >
                                {page.last_status || "not scanned"}
                              </span>
                              {!page.is_active && (
                                <span className="rounded bg-[#f3e2d3] px-2 py-0.5 text-[11px] text-[#6b5844]">
                                  paused
                                </span>
                              )}
                            </div>
                            <a
                              href={page.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex max-w-full items-center gap-1 text-xs text-[#3d2c1c] hover:text-[#67132b]"
                            >
                              <span className="truncate">{page.url}</span>
                              <ExternalLink className="h-3 w-3 shrink-0" />
                            </a>
                            {page.last_warning && (
                              <p className="text-xs text-amber-300">{page.last_warning}</p>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleCollectNow(page.id)}
                              className="inline-flex items-center gap-1 rounded-md border border-[#ddc9ae] bg-white/85 px-2.5 py-1 text-xs text-[#3d2c1c] hover:bg-[#f3e2d3] disabled:opacity-50"
                            >
                              <Download className="h-3 w-3" />
                              Fetch
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleScanPage(page.id)}
                              className="inline-flex items-center gap-1 rounded-md bg-[#67132b]/80 px-2.5 py-1 text-xs font-medium text-white hover:bg-[#7d1a36] disabled:opacity-50"
                            >
                              <Play className="h-3 w-3" />
                              Scan
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleTogglePageActive(page)}
                              title={page.is_active ? "Pause tracking" : "Resume tracking"}
                              className="inline-flex items-center gap-1 rounded-md border border-[#ddc9ae] px-2 py-1 text-xs text-[#4a3b2c] hover:bg-[#f3e2d3] disabled:opacity-50"
                            >
                              {page.is_active ? (
                                <PauseCircle className="h-3.5 w-3.5" />
                              ) : (
                                <PlayCircle className="h-3.5 w-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDeletePage(page.id)}
                              aria-label={`Delete ${page.url}`}
                              className="inline-flex items-center rounded-md border border-rose-500/30 px-2 py-1 text-xs text-rose-300 hover:bg-rose-950/60 disabled:opacity-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
