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
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold font-display-serif text-[#5c1126] sm:text-2xl">Reports</h1>
          <p className="text-sm text-[#6b5844]">
            Generate PDF briefs containing only founder-approved findings, grouped by competitor.
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="inline-flex items-center gap-1.5 self-start rounded-lg border border-[#ddc9ae] bg-white/85 px-3 py-2 text-xs font-medium text-[#3d2c1c] hover:bg-[#f3e2d3] sm:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      <ErrorBanner message={error} onRetry={loadData} />

      {notice && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/40 px-4 py-3 text-sm text-emerald-200">
          {notice}
        </div>
      )}

      <form
        onSubmit={handleGenerate}
        className="rounded-xl border border-[#ecdcc8] bg-white/85 p-4 sm:p-5"
      >
        <h2 className="text-sm font-semibold text-[#241a12]">
          Generate PDF Report (Approved Findings Only)
        </h2>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Report title (optional)"
            className="rounded-lg border border-[#ddc9ae] bg-[#fdfaf3] px-3 py-2 text-sm text-[#241a12] placeholder-[#9b8a76] focus:border-[#67132b] focus:outline-none sm:col-span-2"
          />
          <select
            aria-label="Filter by competitor"
            value={competitorId}
            onChange={(e) => setCompetitorId(e.target.value)}
            className="rounded-lg border border-[#ddc9ae] bg-[#fdfaf3] px-3 py-2 text-sm text-[#241a12] focus:border-[#67132b] focus:outline-none"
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
          className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#67132b] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7d1a36] disabled:opacity-50"
        >
          {generating ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Plus className="h-3.5 w-3.5" />
          )}
          {generating ? "Generating PDF..." : "Generate PDF"}
        </button>
      </form>

      {loading && reports.length === 0 ? (
        <LoadingState message="Loading generated reports..." />
      ) : reports.length === 0 ? (
        <EmptyState
          title="No PDF reports generated yet"
          description="Approve findings in the Review Queue, then generate your first competitor intelligence PDF."
        />
      ) : (
        <div className="divide-y divide-[#f3e8d8] rounded-xl border border-[#ecdcc8] bg-white/85">
          {reports.map((report) => (
            <div
              key={report.id}
              className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex items-start gap-3">
                <div className="mt-0.5 rounded-lg bg-[#8e1f3f]/15 p-2 text-[#67132b]">
                  <FileText className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-[#241a12]">{report.title}</h3>
                  <p className="mt-0.5 text-xs text-[#6b5844]">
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
                className="inline-flex items-center gap-1.5 self-start rounded-lg border border-[#ddc9ae] bg-[#f3e2d3] px-3 py-2 text-xs font-semibold text-[#241a12] hover:bg-[#f3e2d3] disabled:opacity-50 sm:self-auto"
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
  );
}
