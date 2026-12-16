import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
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
import { CardHeader, Notice, PageHeader, StatusBadge } from "../components/ui";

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
      const cleanDomain = domain.trim();
      const created = await createCompetitor({
        name: name.trim(),
        domain: cleanDomain
          ? cleanDomain.replace(/^https?:\/\//i, "").replace(/^www\./i, "").split("/")[0]
          : undefined,
        description: description.trim() || undefined,
      });
      // A website given here starts tracking straight away: no separate URL step.
      let tracked = false;
      if (cleanDomain && created?.id) {
        try {
          await addTrackedPage(created.id, {
            url: /^https?:\/\//i.test(cleanDomain) ? cleanDomain : `https://${cleanDomain}`,
            page_type: "general",
          });
          tracked = true;
        } catch {
          tracked = false;
        }
      }
      setName("");
      setDomain("");
      setDescription("");
      setNotice(
        tracked
          ? "Competitor added and its website is now tracked. Add a pricing or changelog page below for sharper signals."
          : "Competitor added."
      );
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
    <div className="page">
      <PageHeader
        title="Competitors"
        description="Add competitors and public URLs to monitor for pricing and product updates."
      />

      <ErrorBanner message={error} onRetry={loadCompetitors} />

      {notice && <Notice>{notice}</Notice>}

      {/* Add competitor form */}
      <form onSubmit={handleCreateCompetitor} className="card">
        <CardHeader title="Add competitor" description="Name and website are enough. Competitors from your startup profile are added for you." />
        <div className="card-body">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="comp-name" className="field-label">
                Name *
              </label>
              <input
                id="comp-name"
                type="text"
                required
                placeholder="Competitor name (e.g. Acme Cloud)"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="input"
              />
            </div>
            <div>
              <label htmlFor="comp-domain" className="field-label">
                Website
              </label>
              <input
                id="comp-domain"
                type="text"
                placeholder="acme.com (tracking starts automatically)"
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
                className="input"
              />
            </div>
          </div>
        </div>
        <div className="card-footer">
          <button type="submit" disabled={creatingComp} className="btn btn-primary">
            {creatingComp ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Plus aria-hidden="true" />}
            Add Competitor
          </button>
        </div>
      </form>

      {/* Competitor list */}
      {loading && competitors.length === 0 ? (
        <LoadingState message="Loading competitors..." />
      ) : competitors.length === 0 ? (
        <EmptyState
          title="No competitors tracked yet"
          description="Add one above, or run Quick setup on My Startup Profile and the agent finds them for you."
        />
      ) : (
        <div className="space-y-4">
          {competitors.map((comp) => {
            const draft = getDraft(comp.id);
            const isEditing = editingCompId === comp.id;

            return (
              <section key={comp.id} className="card overflow-hidden" aria-label={comp.name}>
                {/* Competitor header */}
                <div className="card-header">
                  {isEditing ? (
                    <div className="flex flex-1 flex-wrap items-center gap-2">
                      <input
                        type="text"
                        aria-label="Competitor name"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="input input-sm w-auto min-w-40 flex-1"
                      />
                      <input
                        type="text"
                        aria-label="Competitor domain"
                        value={editDomain}
                        onChange={(e) => setEditDomain(e.target.value)}
                        placeholder="Domain"
                        className="input input-sm w-auto min-w-40 flex-1"
                      />
                      <button
                        type="button"
                        onClick={() => handleSaveCompetitor(comp.id)}
                        className="btn btn-primary btn-sm"
                      >
                        Save
                      </button>
                      <button type="button" onClick={() => setEditingCompId(null)} className="btn btn-secondary btn-sm">
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="section-title">{comp.name}</h3>
                          {comp.domain && <span className="font-mono text-xs text-fg-muted">{comp.domain}</span>}
                        </div>
                        {comp.description && <p className="section-desc">{comp.description}</p>}
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCompId(comp.id);
                            setEditName(comp.name);
                            setEditDomain(comp.domain || "");
                          }}
                          className="btn btn-ghost btn-sm"
                        >
                          <Pencil aria-hidden="true" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCompetitor(comp.id)}
                          className="btn btn-danger btn-sm"
                        >
                          <Trash2 aria-hidden="true" />
                          Delete
                        </button>
                      </div>
                    </>
                  )}
                </div>

                {/* Tracked pages */}
                {comp.tracked_pages.length === 0 ? (
                  <p className="list-row text-sm text-fg-muted">No tracked URLs added yet for {comp.name}.</p>
                ) : (
                  <ul className="list">
                    {comp.tracked_pages.map((page) => {
                      const isBusy = busyPageId === page.id;
                      const statusTone =
                        page.last_status === "ok" ? "success" : page.last_status ? "warning" : "neutral";
                      return (
                        <li
                          key={page.id}
                          className="list-row flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="badge badge-outline">{page.page_type}</span>
                              <StatusBadge
                                status={page.last_status}
                                label={page.last_status || "not scanned"}
                                tone={statusTone}
                                icon={
                                  statusTone === "success"
                                    ? CheckCircle2
                                    : statusTone === "warning"
                                      ? AlertTriangle
                                      : Circle
                                }
                              />
                              {!page.is_active && (
                                <span className="badge">
                                  <PauseCircle aria-hidden="true" />
                                  paused
                                </span>
                              )}
                            </div>
                            <a
                              href={page.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex max-w-full items-center gap-1 font-mono text-xs text-fg hover:underline"
                            >
                              <span className="truncate">{page.url}</span>
                              <ExternalLink className="h-3 w-3 shrink-0 text-fg-subtle" aria-hidden="true" />
                            </a>
                            {page.last_warning && <p className="text-xs text-warning">{page.last_warning}</p>}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleCollectNow(page.id)}
                              className="btn btn-secondary btn-sm"
                            >
                              {isBusy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}
                              Fetch
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleScanPage(page.id)}
                              className="btn btn-secondary btn-sm"
                            >
                              <Play aria-hidden="true" />
                              Scan
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleTogglePageActive(page)}
                              title={page.is_active ? "Pause tracking" : "Resume tracking"}
                              aria-label={page.is_active ? "Pause tracking" : "Resume tracking"}
                              className="btn btn-ghost btn-sm btn-icon"
                            >
                              {page.is_active ? <PauseCircle /> : <PlayCircle />}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDeletePage(page.id)}
                              aria-label={`Delete ${page.url}`}
                              title="Delete URL"
                              className="btn btn-ghost btn-sm btn-icon hover:text-danger"
                            >
                              <Trash2 />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {/* Add page URL */}
                <form
                  onSubmit={(e) => handleAddPage(e, comp.id)}
                  className="flex flex-col gap-2 border-t border-line bg-canvas px-4 py-3 sm:flex-row sm:px-6"
                >
                  <input
                    type="url"
                    required
                    aria-label={`New URL for ${comp.name}`}
                    placeholder="https://competitor.com/pricing"
                    value={draft.url}
                    onChange={(e) => setDraft(comp.id, { url: e.target.value })}
                    className="input input-sm flex-1"
                  />
                  <select
                    aria-label="Page type"
                    value={draft.page_type}
                    onChange={(e) => setDraft(comp.id, { page_type: e.target.value })}
                    className="select input-sm sm:w-36"
                  >
                    <option value="pricing">pricing</option>
                    <option value="changelog">changelog</option>
                    <option value="product">product</option>
                    <option value="docs">docs</option>
                    <option value="general">general</option>
                  </select>
                  <button type="submit" className="btn btn-secondary btn-sm">
                    <Plus aria-hidden="true" />
                    Add URL
                  </button>
                </form>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
