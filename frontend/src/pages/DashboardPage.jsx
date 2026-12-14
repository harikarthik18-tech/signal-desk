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
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-white sm:text-2xl">Dashboard</h1>
          <p className="text-sm text-slate-400">
            Monitor tracked pages, detected changes, and collection health.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={loadDashboard}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleScanNow}
            disabled={scanning || counts.tracked_pages_count === 0}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {scanning ? "Scanning..." : "Scan Now"}
          </button>
        </div>
      </div>

      <ErrorBanner message={error} onRetry={loadDashboard} />

      {scanNotice && (
        <div className="rounded-xl border border-indigo-500/40 bg-indigo-950/50 px-4 py-3 text-sm text-indigo-200">
          {scanNotice}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Competitors</span>
            <Building2 className="h-4 w-4 text-indigo-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-white">
            {counts.competitors_count}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Tracked URLs</span>
            <Globe className="h-4 w-4 text-sky-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-white">
            {counts.tracked_pages_count}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Pending Reviews</span>
            <AlertTriangle className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-white">
            {counts.pending_reviews_count}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Approved Findings</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-white">
            {counts.approved_count}
          </div>
        </div>
      </div>

      {/* Activity Chart & Warnings */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-white">
                14-Day Monitoring Activity
              </h2>
              <p className="text-xs text-slate-400">
                Snapshots collected and meaningful changes detected
              </p>
            </div>
          </div>

          {!hasActivity ? (
            <EmptyState
              title="No monitoring activity yet"
              description="Add a competitor URL and run a scan to populate your activity timeline."
              action={
                <button
                  type="button"
                  onClick={() => onNavigate("competitors")}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                >
                  Manage Competitors
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              }
            />
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={activity}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis
                    dataKey="date"
                    tick={{ fill: "#94a3b8", fontSize: 11 }}
                    tickFormatter={(val) => val.slice(5)}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: "#94a3b8", fontSize: 11 }}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#0f172a",
                      borderColor: "#334155",
                      borderRadius: "0.5rem",
                      color: "#f8fafc",
                      fontSize: "12px",
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="snapshots"
                    name="Snapshots"
                    stroke="#38bdf8"
                    fill="#38bdf8"
                    fillOpacity={0.18}
                  />
                  <Area
                    type="monotone"
                    dataKey="changes"
                    name="Changes"
                    stroke="#818cf8"
                    fill="#818cf8"
                    fillOpacity={0.28}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">
              Collection Warnings
            </h2>
            <span className="rounded-full bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
              {warnings.length}
            </span>
          </div>

          {warnings.length === 0 ? (
            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-400">
              All monitored pages are healthy with no active fetch warnings.
            </div>
          ) : (
            <ul className="space-y-2.5">
              {warnings.map((w) => (
                <li
                  key={w.page_id}
                  className="rounded-lg border border-amber-500/30 bg-amber-950/30 p-3 text-xs"
                >
                  <div className="flex items-center gap-1.5 font-semibold text-amber-200">
                    <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                    <span>{w.competitor_name}</span>
                    <span className="ml-auto rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] uppercase text-amber-300">
                      {w.last_status}
                    </span>
                  </div>
                  <div className="mt-1 truncate text-slate-300">{w.url}</div>
                  {w.last_warning && (
                    <p className="mt-1 text-amber-100/80">{w.last_warning}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Recent Changes */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-white">Recent Changes</h2>
            <p className="text-xs text-slate-400">
              Latest competitor page updates awaiting or passing review
            </p>
          </div>
          {recentChanges.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate("reviews")}
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-400 hover:text-indigo-300"
            >
              Open Review Queue
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {recentChanges.length === 0 ? (
          <EmptyState
            title="No changes detected yet"
            description="Once a tracked page changes between scans, findings will appear here and in the Review Queue."
          />
        ) : (
          <div className="divide-y divide-slate-800">
            {recentChanges.map((item) => (
              <div
                key={item.change_id}
                className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-white">
                      {item.competitor_name}
                    </span>
                    {item.importance && (
                      <span className="rounded bg-indigo-500/20 px-2 py-0.5 text-[11px] font-medium uppercase text-indigo-300">
                        {item.importance}
                      </span>
                    )}
                    <span
                      className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                        item.is_verified
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-amber-500/20 text-amber-300"
                      }`}
                    >
                      {item.is_verified ? "Verified quote" : "Unverified"}
                    </span>
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] capitalize text-slate-300">
                      {item.decision}
                    </span>
                  </div>
                  <p className="text-sm text-slate-300">
                    {item.summary || "AI summary unavailable"}
                  </p>
                  <a
                    href={item.source_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-indigo-300"
                  >
                    <span className="truncate">{item.source_url}</span>
                    <ExternalLink className="h-3 w-3 shrink-0" />
                  </a>
                </div>
                <div className="shrink-0 text-xs text-slate-500">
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
