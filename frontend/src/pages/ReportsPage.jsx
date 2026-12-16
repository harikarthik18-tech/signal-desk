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
import { CardHeader, Notice, PageHeader } from "../components/ui";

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
    <div className="page">
      <PageHeader
        title="Reports"
        description="Generate PDF briefs containing only founder-approved findings, grouped by competitor."
        actions={
          <button type="button" onClick={loadData} disabled={loading} className="btn btn-secondary">
            <RefreshCw className={loading ? "animate-spin" : ""} aria-hidden="true" />
            Refresh
          </button>
        }
      />

      <ErrorBanner message={error} onRetry={loadData} />

      {notice && <Notice tone="success">{notice}</Notice>}

      <form onSubmit={handleGenerate} className="card">
        <CardHeader
          title="Generate PDF report"
          description="Only approved and edited findings are included. Rejected findings never appear."
        />
        <div className="card-body grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label htmlFor="report-title" className="field-label">
              Title
            </label>
            <input
              id="report-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Report title (optional)"
              className="input"
            />
          </div>
          <div>
            <label htmlFor="report-competitor" className="field-label">
              Competitor
            </label>
            <select
              id="report-competitor"
              aria-label="Filter by competitor"
              value={competitorId}
              onChange={(e) => setCompetitorId(e.target.value)}
              className="select"
            >
              <option value="">All competitors</option>
              {competitors.map((comp) => (
                <option key={comp.id} value={comp.id}>
                  {comp.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="card-footer">
          <button type="submit" disabled={generating} className="btn btn-primary">
            {generating ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Plus aria-hidden="true" />}
            {generating ? "Generating PDF..." : "Generate PDF"}
          </button>
        </div>
      </form>

      {loading && reports.length === 0 ? (
        <LoadingState message="Loading generated reports..." />
      ) : reports.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="No PDF reports generated yet"
          description="Approve findings in the Review Queue, then generate your first competitor intelligence PDF."
        />
      ) : (
        <section className="card overflow-hidden">
          <CardHeader title="Generated reports" />
          <ul className="list">
            {reports.map((report) => (
              <li
                key={report.id}
                className="list-row flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <FileText className="mt-0.5 h-4 w-4 shrink-0 text-fg-subtle" aria-hidden="true" />
                  <div className="min-w-0">
                    <h3 className="truncate text-base font-medium text-fg">{report.title}</h3>
                    <p className="mt-0.5 text-xs text-fg-muted">
                      {report.finding_count} approved finding
                      {report.finding_count === 1 ? "" : "s"} · {new Date(report.created_at).toLocaleString()}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={downloadingId === report.id}
                  onClick={() => handleDownload(report)}
                  className="btn btn-secondary btn-sm self-start sm:self-auto"
                >
                  {downloadingId === report.id ? (
                    <Loader2 className="animate-spin" aria-hidden="true" />
                  ) : (
                    <Download aria-hidden="true" />
                  )}
                  Download PDF
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
