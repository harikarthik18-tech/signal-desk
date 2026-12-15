import React, { useCallback, useEffect, useState } from "react";
import { Download, FileText, Loader2, Plus, RefreshCw } from "lucide-react";
import {
  downloadReportPdf,
  extractErrorMessage,
  generateReport,
  listCompetitors,
  listReports,
} from "../api/client";
import { EmptyState, ErrorBanner, LoadingState } from "../components/StateViews";

export function ReportsPage() {
  const [reports, setReports] = useState([]);
  const [competitors, setCompetitors] = useState([]);
  const [title, setTitle] = useState("");
  const [competitorId, setCompetitorId] = useState("");
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [downloadingId, setDownloadingId] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [repData, compData] = await Promise.all([
        listReports(),
        listCompetitors(),
      ]);
      setReports(repData);
      setCompetitors(compData);
    } catch (err) {
      setError(extractErrorMessage(err, "Failed to load reports."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleGenerate = async (e) => {
    e.preventDefault();
    setGenerating(true);
    setError("");
    setNotice("");
    try {
      const created = await generateReport({
        title: title.trim() || undefined,
        competitor_id: competitorId ? Number(competitorId) : undefined,
      });
      setTitle("");
      setNotice(
        `Generated "${created.title}" with ${created.finding_count} approved finding(s).`
      );
      await loadData();
    } catch (err) {
      setError(extractErrorMessage(err, "Could not generate report."));
    } finally {
      setGenerating(false);
    }
  };

  const handleDownload = async (report) => {
    setDownloadingId(report.id);
    setError("");
    try {
      const safeName =
        report.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") ||
        `report-${report.id}`;
      await downloadReportPdf(report.id, `${safeName}.pdf`);
    } catch (err) {
      setError(extractErrorMessage(err, "Failed to download PDF."));
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-4 sm:gap-5">
      <div className="flex shrink-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-dark sm:text-2xl">
            Reports
          </h1>
          <p className="text-xs text-text/75 sm:text-sm">
            Generate PDF briefs containing only founder-approved findings, grouped by competitor.
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg border border-beige bg-secondary-bg px-3 py-2 text-xs font-medium text-text transition hover:bg-light-sand sm:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      <ErrorBanner message={error} onRetry={loadData} />

      {notice && (
        <div className="shrink-0 rounded-xl border border-primary/35 bg-light-sand/65 px-4 py-3 text-sm font-medium text-dark">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 xl:flex-1 xl:grid-cols-12">
        <form
          onSubmit={handleGenerate}
          className="min-w-0 rounded-xl border border-beige bg-secondary-bg p-4 sm:p-5 xl:col-span-4 xl:self-start"
        >
          <h2 className="text-sm font-semibold text-dark">
            Generate PDF Report (Approved Findings Only)
          </h2>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3 xl:grid-cols-1">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Report title (optional)"
              className="w-full min-w-0 rounded-lg border border-beige bg-primary-bg px-3 py-2 text-sm text-text placeholder-text/50 focus:border-primary focus:outline-none sm:col-span-2 xl:col-span-1"
            />
            <select
              aria-label="Filter by competitor"
              value={competitorId}
              onChange={(e) => setCompetitorId(e.target.value)}
              className="w-full min-w-0 rounded-lg border border-beige bg-primary-bg px-3 py-2 text-sm text-text focus:border-primary focus:outline-none"
            >
              <option value="">All competitors</option>
              {competitors.map((comp) => (
                <option key={comp.id} value={comp.id}>
                  {comp.name}
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            disabled={generating}
            className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-secondary-bg transition hover:bg-primary/90 disabled:opacity-50"
          >
            {generating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Plus className="h-3.5 w-3.5" />
            )}
            {generating ? "Generating PDF..." : "Generate PDF"}
          </button>
        </form>

        <div className="flex min-w-0 flex-col xl:col-span-8">
          {loading && reports.length === 0 ? (
            <LoadingState message="Loading generated reports..." />
          ) : reports.length === 0 ? (
            <EmptyState
              title="No PDF reports generated yet"
              description="Approve findings in the Review Queue, then generate your first competitor intelligence PDF."
            />
          ) : (
            <div className="divide-y divide-beige rounded-xl border border-beige bg-secondary-bg">
              {reports.map((report) => (
                <div
                  key={report.id}
                  className="flex min-w-0 flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="mt-0.5 shrink-0 rounded-lg bg-primary/15 p-2 text-primary">
                      <FileText className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-semibold text-dark">
                        {report.title}
                      </h3>
                      <p className="mt-0.5 text-xs text-text/70">
                        {report.finding_count} approved finding
                        {report.finding_count === 1 ? "" : "s"} ·{" "}
                        {new Date(report.created_at).toLocaleString()}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={downloadingId === report.id}
                    onClick={() => handleDownload(report)}
                    className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg border border-beige bg-primary-bg px-3 py-2 text-xs font-semibold text-dark transition hover:bg-light-sand disabled:opacity-50 sm:self-auto"
                  >
                    {downloadingId === report.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                    Download PDF
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
