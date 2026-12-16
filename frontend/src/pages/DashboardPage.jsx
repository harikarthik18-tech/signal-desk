import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  Tag,
  XCircle,
} from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  extractErrorMessage,
  fetchDashboard,
  fetchDigestPreview,
  fetchPriceHistory,
  listCompetitors,
  listDeadLetterJobs,
  requeueDeadLetterJob,
  scanNowAll,
  sendDigestNow,
  updateAlertPreferences,
} from "../api/client";
import { EmptyState, ErrorBanner, LoadingState } from "../components/StateViews";
import { CardHeader, Notice, PageHeader, StatusBadge } from "../components/ui";
import {
  computeTimeSaved,
  loadCustomerInsights,
  loadOpportunities,
  loadRuns,
  hasProfile,
} from "../lib/researchStore";

// Chart styling mirrors the design tokens in index.css (SVG needs raw values).
const CHART = {
  series1: "#18181b",
  series2: "#a1a1aa",
  grid: "#e4e4e7",
  tick: { fill: "#71717a", fontSize: 11 },
  tooltip: {
    backgroundColor: "#ffffff",
    border: "1px solid #e4e4e7",
    borderRadius: "6px",
    boxShadow: "none",
    color: "#18181b",
    fontSize: "12px",
  },
};

const CATEGORY_LABELS = {
  pricing: "Price Change",
  content: "Content Update",
  feature: "New Feature",
  features: "New Section",
  product: "Product Update",
  docs: "Docs Update",
  blog: "Content Update",
};

function formatWhen(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).replace(",", " •");
}

function shortUrl(url) {
  return String(url || "").replace(/^https?:\/\//, "").replace(/\/$/, "");
}

export function DashboardPage({ onNavigate }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState(null);
  const [error, setError] = useState("");
  const [scanning, setScanning] = useState(false);
  const [scanNotice, setScanNotice] = useState("");
  const [rangeDays, setRangeDays] = useState(14);
  const [dlqJobs, setDlqJobs] = useState([]);
  const [requeueingId, setRequeueingId] = useState(null);
  const [competitors, setCompetitors] = useState([]);
  const [priceCompetitorId, setPriceCompetitorId] = useState("");
  const priceCompetitorIdRef = useRef("");
  priceCompetitorIdRef.current = priceCompetitorId;
  const [priceSeries, setPriceSeries] = useState([]);
  const [priceSeriesIdx, setPriceSeriesIdx] = useState(0);
  const [digestWebhook, setDigestWebhook] = useState("");
  const [digestEnabled, setDigestEnabled] = useState(false);
  const [digestBusy, setDigestBusy] = useState(false);
  const [digestNotice, setDigestNotice] = useState("");
  const [digestPreviewCount, setDigestPreviewCount] = useState(null);
  const [, setLocalTick] = useState(0);

  const loadCompetitorsList = useCallback(async () => {
    try {
      if (typeof listCompetitors !== "function") return [];
      const res = await listCompetitors();
      const list = Array.isArray(res) ? res : [];
      setCompetitors(list);
      setPriceCompetitorId((prev) => {
        if (prev && list.some((c) => String(c.id) === String(prev))) return prev;
        return list.length > 0 ? String(list[0].id) : "";
      });
      return list;
    } catch {
      setCompetitors([]);
      return [];
    }
  }, []);

  const loadPriceHistoryFor = useCallback(async (competitorId) => {
    if (!competitorId) {
      setPriceSeries([]);
      return;
    }
    try {
      if (typeof fetchPriceHistory !== "function") return;
      const res = await fetchPriceHistory(competitorId);
      setPriceSeries(res?.series || []);
      setPriceSeriesIdx(0);
    } catch {
      setPriceSeries([]);
    }
  }, []);

  const loadDigestPreviewCount = useCallback(async () => {
    try {
      if (typeof fetchDigestPreview !== "function") return;
      const res = await fetchDigestPreview();
      const arr = res?.high_importance || res?.items || [];
      setDigestPreviewCount(Array.isArray(arr) ? arr.length : res?.count ?? 0);
    } catch {
      setDigestPreviewCount(null);
    }
  }, []);

  useEffect(() => {
    loadPriceHistoryFor(priceCompetitorId);
  }, [priceCompetitorId, loadPriceHistoryFor]);

  const handleSaveDigestPrefs = async () => {
    setDigestBusy(true);
    setDigestNotice("");
    setError("");
    try {
      await updateAlertPreferences({
        alert_webhook_url: digestWebhook.trim() || null,
        alert_digest_enabled: digestEnabled,
      });
      setDigestNotice("Alert preferences saved.");
    } catch (err) {
      setError(extractErrorMessage(err, "Unable to save alert preferences."));
    } finally {
      setDigestBusy(false);
    }
  };

  const handleSendDigest = async () => {
    setDigestBusy(true);
    setDigestNotice("");
    setError("");
    try {
      const res = await sendDigestNow();
      const via = res?.sent_via || res?.channels || [];
      setDigestNotice(
        Array.isArray(via) && via.length > 0
          ? `Digest sent via ${via.join(", ")}.`
          : res?.skipped_reason || res?.detail || "No digest channel configured — add a webhook URL above, then save."
      );
    } catch (err) {
      setError(extractErrorMessage(err, "Unable to send digest."));
    } finally {
      setDigestBusy(false);
    }
  };

  const loadDlq = useCallback(async () => {
    try {
      if (typeof listDeadLetterJobs !== "function") return;
      const res = await listDeadLetterJobs();
      setDlqJobs(Array.isArray(res) ? res : []);
    } catch {
      setDlqJobs([]);
    }
  }, []);

  const loadDashboard = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setRefreshing(true);
      setError("");
      try {
        const [dashRes, comps] = await Promise.all([
          fetchDashboard(),
          loadCompetitorsList(),
          loadDlq(),
          loadDigestPreviewCount(),
        ]);
        setData(dashRes);
        setLastUpdatedAt(new Date());
        const currentId = priceCompetitorIdRef.current;
        const activeCompId =
          currentId && comps.some((c) => String(c.id) === String(currentId))
            ? currentId
            : comps[0]?.id
            ? String(comps[0].id)
            : "";
        if (activeCompId) {
          await loadPriceHistoryFor(activeCompId);
        }
      } catch (err) {
        setError(extractErrorMessage(err, "Failed to load dashboard."));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [loadCompetitorsList, loadDlq, loadDigestPreviewCount, loadPriceHistoryFor]
  );

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  // Real-time background sync: poll every 10s while visible + refresh on tab focus/storage updates.
  useEffect(() => {
    const poll = () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      loadDashboard({ silent: true });
    };
    const intervalId = setInterval(poll, 10000);
    const onFocus = () => poll();
    const onVisibility = () => {
      if (document.visibilityState === "visible") poll();
    };
    const onStorage = () => setLocalTick((t) => t + 1);

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("storage", onStorage);
    return () => {
      clearInterval(intervalId);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("storage", onStorage);
    };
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

  const handleRequeue = async (job) => {
    setRequeueingId(job.id);
    setError("");
    try {
      await requeueDeadLetterJob(job.id);
      setScanNotice("Dead-lettered job requeued for another scan attempt.");
      await loadDashboard();
    } catch (err) {
      setError(extractErrorMessage(err, "Unable to requeue dead-lettered job."));
    } finally {
      setRequeueingId(null);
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
  const activity = (data?.activity || []).slice(-rangeDays);
  const hasActivity = activity.some((p) => p.changes > 0 || p.snapshots > 0);

  const localRuns = loadRuns();
  const timeSaved = computeTimeSaved(localRuns);
  const customerProblems = loadCustomerInsights().reduce(
    (sum, a) => sum + (a.problemsCount || 0),
    0
  );
  const opportunitiesCount = loadOpportunities().filter((o) => o.status !== "rejected").length;

  // Spec dashboard statistics — every value comes from API counts or
  // measured local records; nothing is hardcoded.
  const stats = [
    {
      label: "Research Projects",
      value: localRuns.length,
      sub: "agent runs on this device",
      tab: "agent",
    },
    {
      label: "Competitors Analyzed",
      value: counts.competitors_count,
      sub: `${counts.tracked_pages_count} tracked URLs monitored`,
      tab: "competitors",
    },
    {
      label: "Customer Problems",
      value: customerProblems,
      sub: "themes from your feedback analyses",
      tab: "customers",
    },
    {
      label: "Opportunities Found",
      value: opportunitiesCount,
      sub: "saved, not rejected",
      tab: "opportunities",
    },
    {
      label: "Time Saved",
      value: `${timeSaved.savedMinutes} min`,
      sub:
        timeSaved.measuredRuns > 0
          ? `measured from ${timeSaved.measuredRuns} reviewed run(s) · est. ${timeSaved.estimatedMinutes} min manual`
          : "complete a reviewed agent run to measure",
      tab: "agent",
    },
    {
      label: "Pending Human Reviews",
      value: counts.pending_reviews_count,
      sub: "awaiting your review",
      tab: "reviews",
    },
  ];

  const activePriceSeries = priceSeries[priceSeriesIdx] || null;
  const pricePoints = (activePriceSeries?.points || []).map((pt) => ({
    date: formatWhen(pt.captured_at),
    amount: pt.amount,
    context: pt.context,
  }));

  return (
    <div className="page">
      <PageHeader
        title="Dashboard"
        description="Monitor tracked pages, detect changes, and collect insights."
        actions={
          <>
            <label className="sr-only" htmlFor="dashboard-range">
              Activity range
            </label>
            <select
              id="dashboard-range"
              aria-label="Activity range"
              value={rangeDays}
              onChange={(e) => setRangeDays(Number(e.target.value))}
              className="select w-auto"
            >
              <option value={7}>Last 7 days</option>
              <option value={14}>Last 14 days</option>
              <option value={30}>Last 30 days</option>
            </select>
            {lastUpdatedAt && (
              <span className="hidden items-center gap-1.5 text-xs text-fg-subtle sm:inline-flex">
                <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
                Live · {lastUpdatedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
              </span>
            )}
            <button
              type="button"
              onClick={() => loadDashboard()}
              disabled={refreshing}
              aria-label="Refresh dashboard"
              className="btn btn-secondary"
            >
              <RefreshCw className={refreshing ? "animate-spin" : ""} aria-hidden="true" />
              Refresh
            </button>
            <button
              type="button"
              onClick={handleScanNow}
              disabled={scanning || counts.tracked_pages_count === 0}
              className="btn btn-primary"
            >
              {scanning ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Play aria-hidden="true" />}
              {scanning ? "Scanning..." : "Scan Now"}
            </button>
          </>
        }
      />

      {!hasProfile() && (
        <Notice>
          New here? Answer three questions and the agent sets up your profile and competitors.{" "}
          <button type="button" onClick={() => onNavigate?.("profile")} className="link">
            Set up in about a minute
          </button>
        </Notice>
      )}

      <ErrorBanner message={error} onRetry={() => loadDashboard()} />

      {scanNotice && <Notice>{scanNotice}</Notice>}

      {/* KPI strip */}
      <section aria-label="Key metrics" className="card overflow-hidden">
        <div className="grid grid-cols-2 gap-px bg-line sm:grid-cols-3 xl:grid-cols-6">
          {stats.map((stat) => (
            <button
              key={stat.label}
              type="button"
              aria-label={`Open ${stat.label}`}
              onClick={() => onNavigate(stat.tab)}
              className="group flex cursor-pointer flex-col items-start bg-surface p-4 text-left transition-colors hover:bg-canvas"
            >
              <span className="flex w-full items-center justify-between gap-2 text-sm text-fg-muted">
                <span className="truncate">{stat.label}</span>
                <ArrowUpRight
                  className="h-3.5 w-3.5 shrink-0 text-fg-subtle opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
                  aria-hidden="true"
                />
              </span>
              <span className="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-fg">
                {stat.value}
              </span>
              <span className="mt-1 line-clamp-2 text-xs text-fg-subtle">{stat.sub}</span>
            </button>
          ))}
        </div>
      </section>

      {/* Quick actions */}
      <nav aria-label="Quick actions" className="flex flex-wrap gap-2">
        {[
          { label: "Start New Research", tab: "agent" },
          { label: "Analyze Competitors", tab: "competitors" },
          { label: "Discover Opportunities", tab: "opportunities" },
          { label: "View Reports", tab: "reports" },
        ].map((action) => (
          <button
            key={action.label}
            type="button"
            onClick={() => onNavigate(action.tab)}
            className="btn btn-secondary btn-sm"
          >
            {action.label}
            <ArrowRight aria-hidden="true" />
          </button>
        ))}
      </nav>

      {/* Activity chart & warnings */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section className="card lg:col-span-2">
          <CardHeader
            title="Monitoring activity"
            description={`Snapshots and detected changes, last ${rangeDays} days`}
            actions={
              hasActivity && (
                <div className="flex items-center gap-4 text-xs text-fg-muted">
                  <span className="flex items-center gap-1.5">
                    <span className="h-0.5 w-4 bg-chart-1" aria-hidden="true" /> Snapshots
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-4 border-t-2 border-dashed border-chart-2" aria-hidden="true" /> Changes
                    detected
                  </span>
                </div>
              )
            }
          />
          <div className="card-body">
            {!hasActivity ? (
              <EmptyState
                icon={Activity}
                title="No monitoring activity yet"
                description="Add a competitor URL and run a scan to populate your activity timeline."
                action={
                  <button type="button" onClick={() => onNavigate("competitors")} className="btn btn-secondary">
                    Manage Competitors
                  </button>
                }
              />
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={activity} margin={{ top: 5, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid stroke={CHART.grid} vertical={false} />
                    <XAxis
                      dataKey="date"
                      tick={CHART.tick}
                      tickFormatter={(val) => val.slice(5)}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis allowDecimals={false} tick={CHART.tick} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={CHART.tooltip} cursor={{ stroke: CHART.grid }} />
                    <Line
                      type="monotone"
                      dataKey="snapshots"
                      name="Snapshots"
                      stroke={CHART.series1}
                      strokeWidth={1.5}
                      dot={false}
                      activeDot={{ r: 3 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="changes"
                      name="Changes detected"
                      stroke={CHART.series2}
                      strokeWidth={1.5}
                      strokeDasharray="4 3"
                      dot={false}
                      activeDot={{ r: 3 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </section>

        <section className="card">
          <CardHeader
            title="Collection warnings"
            actions={
              <button type="button" onClick={() => onNavigate("competitors")} className="btn btn-ghost btn-sm">
                View all
              </button>
            }
          />
          <div className="card-body">
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-semibold tabular-nums">{counts.warnings_count}</span>
              <span className="text-sm text-fg-muted">active warnings</span>
            </div>

            {warnings.length === 0 ? (
              <p className="mt-4 flex items-start gap-2 text-sm text-fg-muted">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
                All monitored pages are healthy with no active fetch warnings.
              </p>
            ) : (
              <ul className="mt-4 space-y-4">
                {warnings.map((w) => (
                  <li key={w.page_id} className="text-sm">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 shrink-0 text-warning" aria-label="Warning" />
                      <span className="truncate font-medium text-fg">{w.competitor_name}</span>
                      <span className="ml-auto shrink-0 text-xs text-fg-subtle">
                        {formatWhen(w.last_checked_at)}
                      </span>
                    </div>
                    <p className="ml-6 mt-0.5 truncate font-mono text-xs text-fg-muted" title={w.url}>
                      {shortUrl(w.url)}
                    </p>
                    {w.last_warning && <p className="ml-6 mt-0.5 text-xs text-warning">{w.last_warning}</p>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>

      {/* Price history */}
      <section className="card">
        <CardHeader
          title="Price history"
          actions={
            <>
              <select
                aria-label="Price history competitor"
                value={priceCompetitorId}
                onChange={(e) => setPriceCompetitorId(e.target.value)}
                className="select input-sm w-auto"
              >
                {competitors.length === 0 && <option value="">No competitors yet</option>}
                {competitors.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              {priceSeries.length > 1 && (
                <select
                  aria-label="Price series"
                  value={priceSeriesIdx}
                  onChange={(e) => setPriceSeriesIdx(Number(e.target.value))}
                  className="select input-sm w-auto"
                >
                  {priceSeries.map((s, i) => (
                    <option key={`${s.label}-${s.currency}-${i}`} value={i}>
                      {s.label} ({s.currency})
                    </option>
                  ))}
                </select>
              )}
            </>
          }
        />
        <div className="card-body">
          {pricePoints.length === 0 ? (
            <EmptyState
              icon={Tag}
              title="No prices detected yet"
              description="Prices are extracted automatically from scanned pricing pages. Run a scan after adding a pricing URL."
            />
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={pricePoints} margin={{ top: 5, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid stroke={CHART.grid} vertical={false} />
                  <XAxis dataKey="date" tick={CHART.tick} axisLine={false} tickLine={false} />
                  <YAxis tick={CHART.tick} axisLine={false} tickLine={false} domain={["dataMin", "dataMax"]} />
                  <Tooltip contentStyle={CHART.tooltip} cursor={{ stroke: CHART.grid }} />
                  <Line
                    type="monotone"
                    dataKey="amount"
                    name={`${activePriceSeries?.label || "Price"} (${activePriceSeries?.currency || ""})`}
                    stroke={CHART.series1}
                    strokeWidth={1.5}
                    dot={{ r: 2.5, fill: CHART.series1 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </section>

      {/* Recent changes */}
      <section className="card overflow-hidden">
        <CardHeader
          title="Recent changes"
          description="Latest competitor page updates awaiting review"
          actions={
            recentChanges.length > 0 && (
              <button type="button" onClick={() => onNavigate("reviews")} className="btn btn-ghost btn-sm">
                View all
              </button>
            )
          }
        />

        {recentChanges.length === 0 ? (
          <div className="card-body">
            <EmptyState
              icon={Activity}
              title="No changes detected yet"
              description="Once a tracked page changes between scans, findings will appear here and in the Review Queue."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="table min-w-[640px]">
              <thead>
                <tr>
                  <th scope="col">Page</th>
                  <th scope="col">Change type</th>
                  <th scope="col">Detected</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {recentChanges.map((item) => (
                  <tr key={item.change_id}>
                    <td className="max-w-sm">
                      <a
                        href={item.source_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex max-w-full items-center gap-1.5 font-medium text-fg hover:underline"
                      >
                        <span className="truncate">{shortUrl(item.source_url)}</span>
                        <ExternalLink className="h-3.5 w-3.5 shrink-0 text-fg-subtle" aria-hidden="true" />
                      </a>
                      <p className="mt-1 line-clamp-2 text-xs text-fg-muted">
                        {item.summary || "AI summary unavailable"}
                      </p>
                      <p className="mt-1 text-xs text-fg-subtle">
                        {item.competitor_name}
                        {item.importance ? ` · ${item.importance}` : ""}
                        {" · "}
                        {item.is_verified ? "Verified quote" : "Unverified"}
                      </p>
                    </td>
                    <td>
                      <span className="badge">
                        {CATEGORY_LABELS[String(item.category || "").toLowerCase()] ||
                          item.category ||
                          "Content Update"}
                      </span>
                    </td>
                    <td className="whitespace-nowrap text-fg-muted">{formatWhen(item.detected_at)}</td>
                    <td>
                      <StatusBadge status={item.decision} label={item.decision} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Dead-letter queue (only shown when failures need attention) */}
      {dlqJobs.length > 0 && (
        <section className="card overflow-hidden">
          <CardHeader
            title="Failed scans"
            description="These scans failed after all retries (dead-letter queue). Requeue to try again."
          />
          <ul className="list">
            {dlqJobs.map((job) => (
              <li key={job.id} className="list-row flex flex-wrap items-center gap-3">
                <XCircle className="h-4 w-4 shrink-0 text-danger" aria-label="Failed" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-fg">
                    <span className="font-mono">{job.task_name}</span> · page #{job.tracked_page_id ?? "—"}
                  </p>
                  <p className="mt-0.5 line-clamp-2 text-xs text-fg-muted">
                    {job.error_message} · failed {formatWhen(job.failed_at)}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={requeueingId === job.id}
                  onClick={() => handleRequeue(job)}
                  className="btn btn-secondary btn-sm"
                >
                  {requeueingId === job.id ? (
                    <Loader2 className="animate-spin" aria-hidden="true" />
                  ) : (
                    <RotateCcw aria-hidden="true" />
                  )}
                  {requeueingId === job.id ? "Requeueing..." : "Requeue"}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Alert digest */}
      <section className="card">
        <CardHeader
          title="Weekly alert digest"
          description={`High-importance competitor changes, delivered weekly via webhook or email.${
            digestPreviewCount !== null
              ? ` Currently ${digestPreviewCount} high-importance change(s) in the last 7 days.`
              : ""
          }`}
        />
        <div className="card-body space-y-4">
          <div>
            <label htmlFor="digest-webhook" className="field-label">
              Webhook URL
            </label>
            <input
              id="digest-webhook"
              type="url"
              aria-label="Alert webhook URL"
              placeholder="https://hooks.slack.com/services/..."
              value={digestWebhook}
              onChange={(e) => setDigestWebhook(e.target.value)}
              className="input font-mono text-sm"
            />
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <label className="flex cursor-pointer items-center gap-2 text-sm text-fg">
              <input
                type="checkbox"
                checked={digestEnabled}
                onChange={(e) => setDigestEnabled(e.target.checked)}
                className="checkbox"
              />
              Weekly digest on
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={digestBusy}
                onClick={handleSaveDigestPrefs}
                className="btn btn-secondary"
              >
                Save alerts
              </button>
              <button type="button" disabled={digestBusy} onClick={handleSendDigest} className="btn btn-primary">
                {digestBusy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Send aria-hidden="true" />}
                Send digest now
              </button>
            </div>
          </div>
          {digestNotice && <Notice>{digestNotice}</Notice>}
        </div>
      </section>
    </div>
  );
}
