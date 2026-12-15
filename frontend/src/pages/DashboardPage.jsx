import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  ExternalLink,
  Globe,
  Play,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { extractErrorMessage, fetchDashboard, scanNowAll } from "../api/client";
import { EmptyState, ErrorBanner, LoadingState } from "../components/StateViews";

export function DashboardPage({ onNavigate }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [scanning, setScanning] = useState(false);
  const [scanNotice, setScanNotice] = useState("");

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetchDashboard();
      setData(res);
    } catch (err) {
      setError(extractErrorMessage(err, "Failed to load dashboard."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handleScanNow = async () => {
    setScanning(true);
    setScanNotice("");
    setError("");
    try {
      const res = await scanNowAll();
      setScanNotice(
        `Scan triggered: ${res.queued_count} queued, ${res.skipped_duplicate_count} skipped.`
      );
      await loadDashboard();
    } catch (err) {
      setError(extractErrorMessage(err, "Unable to trigger scan."));
    } finally {
      setScanning(false);
    }
  };

  if (loading && !data) {
    return <LoadingState message="Loading competitor dashboard..." />;
  }

  const counts = data?.counts || {
    competitors_count: 0,
    tracked_pages_count: 0,
    changes_count: 0,
    pending_reviews_count: 0,
    approved_count: 0,
    warnings_count: 0,
  };
  const recentChanges = data?.recent_changes || [];
  const warnings = data?.warnings || [];
  const activity = data?.activity || [];
  const hasActivity = activity.some((p) => p.changes > 0 || p.snapshots > 0);

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-4 sm:gap-5">
      <div className="flex shrink-0 flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-dark sm:text-2xl">
            Dashboard
          </h1>
          <p className="text-xs text-text/75 sm:text-sm">
            Monitor tracked pages, detected changes, and collection health.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <button
            type="button"
            onClick={loadDashboard}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-beige bg-secondary-bg px-3 py-2 text-xs font-medium text-text transition hover:bg-light-sand disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleScanNow}
            disabled={scanning || counts.tracked_pages_count === 0}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-secondary-bg transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {scanning ? "Scanning..." : "Scan Now"}
          </button>
        </div>
      </div>

      <ErrorBanner message={error} onRetry={loadDashboard} />

      {scanNotice && (
        <div className="shrink-0 rounded-xl border border-primary/35 bg-light-sand/65 px-4 py-3 text-sm font-medium text-dark">
          {scanNotice}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid shrink-0 grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <div className="min-w-0 rounded-xl border border-beige bg-secondary-bg p-4">
          <div className="flex items-center justify-between gap-2 text-xs text-text/75">
            <span className="truncate font-medium">Competitors</span>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/10">
              <Building2 className="h-4 w-4 text-primary" />
            </span>
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-dark sm:text-3xl">
            {counts.competitors_count}
          </div>
          <div className="mt-1 truncate text-[11px] text-text/65">
            Tracked competitor profiles
          </div>
        </div>

        <div className="min-w-0 rounded-xl border border-beige bg-secondary-bg p-4">
          <div className="flex items-center justify-between gap-2 text-xs text-text/75">
            <span className="truncate font-medium">Tracked URLs</span>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-light-sand">
              <Globe className="h-4 w-4 text-dark" />
            </span>
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-dark sm:text-3xl">
            {counts.tracked_pages_count}
          </div>
          <div className="mt-1 truncate text-[11px] text-text/65">
            {counts.warnings_count} active fetch warning(s)
          </div>
        </div>

        <div className="min-w-0 rounded-xl border border-beige bg-secondary-bg p-4">
          <div className="flex items-center justify-between gap-2 text-xs text-text/75">
            <span className="truncate font-medium">Pending Reviews</span>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/10">
              <AlertTriangle className="h-4 w-4 text-primary" />
            </span>
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-dark sm:text-3xl">
            {counts.pending_reviews_count}
          </div>
          <div className="mt-1 truncate text-[11px] text-text/65">
            {counts.changes_count} total change(s) logged
          </div>
        </div>

        <div className="min-w-0 rounded-xl border border-beige bg-secondary-bg p-4">
          <div className="flex items-center justify-between gap-2 text-xs text-text/75">
            <span className="truncate font-medium">Approved Findings</span>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/10">
              <CheckCircle2 className="h-4 w-4 text-primary" />
            </span>
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-dark sm:text-3xl">
            {counts.approved_count}
          </div>
          <div className="mt-1 truncate text-[11px] text-text/65">
            Verified &amp; report-ready
          </div>
        </div>
      </div>

      {/* Activity Chart & Warnings */}
      <div className="grid grid-cols-1 gap-4 lg:flex-1 lg:grid-cols-12 lg:gap-5">
        <section className="flex min-w-0 flex-col rounded-xl border border-beige bg-secondary-bg p-4 sm:p-5 lg:col-span-8">
          <div className="mb-3 flex shrink-0 items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-dark">
                14-Day Monitoring Activity
              </h2>
              <p className="text-xs text-text/70">
                Snapshots collected and meaningful changes detected
              </p>
            </div>
          </div>

          {!hasActivity ? (
            <EmptyState
              compact
              title="No monitoring activity yet"
              description="Add a competitor URL and run a scan to populate your activity timeline."
              action={
                <button
                  type="button"
                  onClick={() => onNavigate("competitors")}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-secondary-bg transition hover:bg-primary/90"
                >
                  Manage Competitors
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              }
            />
          ) : (
            <div className="min-h-[210px] w-full min-w-0 flex-1 sm:min-h-[240px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={activity}
                  margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--beige)" />
                  <XAxis
                    dataKey="date"
                    tick={{ fill: "var(--text)", fontSize: 11 }}
                    tickFormatter={(val) => val.slice(5)}
                  />
                  <YAxis
                    width={36}
                    allowDecimals={false}
                    tick={{ fill: "var(--text)", fontSize: 11 }}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "var(--secondary-bg)",
                      borderColor: "var(--beige)",
                      borderRadius: "0.5rem",
                      color: "var(--text)",
                      fontSize: "12px",
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="snapshots"
                    name="Snapshots"
                    stroke="var(--dark)"
                    fill="var(--beige)"
                    fillOpacity={0.55}
                  />
                  <Area
                    type="monotone"
                    dataKey="changes"
                    name="Changes"
                    stroke="var(--primary)"
                    fill="var(--primary)"
                    fillOpacity={0.22}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="flex min-w-0 flex-col rounded-xl border border-beige bg-secondary-bg p-4 sm:p-5 lg:col-span-4">
          <div className="mb-3 flex shrink-0 items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-dark">
              Collection Warnings
            </h2>
            <span className="shrink-0 rounded-full border border-beige bg-light-sand px-2 py-0.5 text-xs font-semibold text-dark">
              {warnings.length}
            </span>
          </div>

          {warnings.length === 0 ? (
            <div className="flex flex-1 items-center justify-center rounded-xl border border-beige bg-primary-bg/70 p-5 text-center text-xs leading-relaxed text-text/70">
              All monitored pages are healthy with no active fetch warnings.
            </div>
          ) : (
            <ul className="max-h-64 flex-1 space-y-2.5 overflow-y-auto pr-1 lg:max-h-none">
              {warnings.map((w) => (
                <li
                  key={w.page_id}
                  className="min-w-0 rounded-lg border border-primary/35 bg-light-sand/60 p-3 text-xs"
                >
                  <div className="flex items-center gap-1.5 font-semibold text-dark">
                    <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-primary" />
                    <span className="truncate">{w.competitor_name}</span>
                    <span className="ml-auto shrink-0 rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-primary">
                      {w.last_status}
                    </span>
                  </div>
                  <div className="mt-1 truncate text-text/75">{w.url}</div>
                  {w.last_warning && (
                    <p className="mt-1 break-words text-dark/90">
                      {w.last_warning}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Recent Changes */}
      <section className="flex min-w-0 flex-1 flex-col rounded-xl border border-beige bg-secondary-bg p-4 sm:p-5">
        <div className="mb-3 flex shrink-0 flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-dark">Recent Changes</h2>
            <p className="text-xs text-text/70">
              Latest competitor page updates awaiting or passing review
            </p>
          </div>
          {recentChanges.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate("reviews")}
              className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-primary hover:text-dark"
            >
              Open Review Queue
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {recentChanges.length === 0 ? (
          <EmptyState
            compact
            title="No changes detected yet"
            description="Once a tracked page changes between scans, findings will appear here and in the Review Queue."
          />
        ) : (
          <div className="divide-y divide-beige">
            {recentChanges.map((item) => (
              <div
                key={item.change_id}
                className="flex min-w-0 flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                    <span className="text-sm font-semibold text-dark">
                      {item.competitor_name}
                    </span>
                    {item.importance && (
                      <span className="rounded bg-primary px-2 py-0.5 text-[11px] font-medium uppercase text-secondary-bg">
                        {item.importance}
                      </span>
                    )}
                    <span
                      className={`rounded border px-2 py-0.5 text-[11px] font-medium ${
                        item.is_verified
                          ? "border-primary/30 bg-primary/10 text-primary"
                          : "border-beige bg-light-sand text-dark"
                      }`}
                    >
                      {item.is_verified ? "Verified quote" : "Unverified"}
                    </span>
                    <span className="rounded border border-beige bg-primary-bg px-2 py-0.5 text-[11px] capitalize text-text">
                      {item.decision}
                    </span>
                  </div>
                  <p className="break-words text-sm text-text/90">
                    {item.summary || "AI summary unavailable"}
                  </p>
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
                <div className="shrink-0 text-xs text-text/65">
                  {new Date(item.detected_at).toLocaleString()}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
