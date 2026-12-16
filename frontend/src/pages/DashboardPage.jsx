import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bot,
  CalendarDays,
  Clock,
  Lightbulb,
  ExternalLink,
  Link2,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  Tag,
  Search,
  Star,
  TrendingUp,
  Trophy,
} from "lucide-react";
import {
  Area,
  AreaChart,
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
import { ErrorBanner, LoadingState } from "../components/StateViews";
import {
  computeTimeSaved,
  loadCustomerInsights,
  loadOpportunities,
  loadRuns,
} from "../lib/researchStore";

const cardClass =
  "rounded-2xl border border-[#ecdcc8] bg-white/85 shadow-sm backdrop-blur-sm";

const CATEGORY_LABELS = {
  pricing: "Price Change",
  content: "Content Update",
  feature: "New Feature",
  features: "New Section",
  product: "Product Update",
  docs: "Docs Update",
  blog: "Content Update",
};

const DECISION_STYLES = {
  pending: "bg-amber-100 text-amber-800",
  approved: "bg-emerald-100 text-emerald-800",
  edited: "bg-sky-100 text-sky-800",
  rejected: "bg-rose-100 text-rose-800",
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
  const [error, setError] = useState("");
  const [scanning, setScanning] = useState(false);
  const [scanNotice, setScanNotice] = useState("");
  const [rangeDays, setRangeDays] = useState(14);
  const [dlqJobs, setDlqJobs] = useState([]);
  const [requeueingId, setRequeueingId] = useState(null);
  const [competitors, setCompetitors] = useState([]);
  const [priceCompetitorId, setPriceCompetitorId] = useState("");
  const [priceSeries, setPriceSeries] = useState([]);
  const [priceSeriesIdx, setPriceSeriesIdx] = useState(0);
  const [digestWebhook, setDigestWebhook] = useState("");
  const [digestEnabled, setDigestEnabled] = useState(false);
  const [digestBusy, setDigestBusy] = useState(false);
  const [digestNotice, setDigestNotice] = useState("");
  const [digestPreviewCount, setDigestPreviewCount] = useState(null);

  useEffect(() => {
    (async () => {
      try {
        if (typeof listCompetitors !== "function") return;
        const res = await listCompetitors();
        const list = Array.isArray(res) ? res : [];
        setCompetitors(list);
        if (list.length > 0) setPriceCompetitorId(String(list[0].id));
      } catch {
        setCompetitors([]);
      }
    })();
  }, []);

  useEffect(() => {
    if (!priceCompetitorId) return;
    (async () => {
      try {
        if (typeof fetchPriceHistory !== "function") return;
        const res = await fetchPriceHistory(priceCompetitorId);
        setPriceSeries(res?.series || []);
        setPriceSeriesIdx(0);
      } catch {
        setPriceSeries([]);
      }
    })();
  }, [priceCompetitorId]);

  useEffect(() => {
    (async () => {
      try {
        if (typeof fetchDigestPreview !== "function") return;
        const res = await fetchDigestPreview();
        const arr = res?.high_importance || res?.items || [];
        setDigestPreviewCount(Array.isArray(arr) ? arr.length : res?.count ?? 0);
      } catch {
        setDigestPreviewCount(null);
      }
    })();
  }, []);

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

  useEffect(() => {
    loadDlq();
  }, [loadDlq]);

  const handleRequeue = async (job) => {
    setRequeueingId(job.id);
    setError("");
    try {
      await requeueDeadLetterJob(job.id);
      setScanNotice("Dead-lettered job requeued for another scan attempt.");
      await Promise.all([loadDlq(), loadDashboard()]);
    } catch (err) {
      setError(extractErrorMessage(err, "Unable to requeue dead-lettered job."));
    } finally {
      setRequeueingId(null);
    }
  };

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
      icon: Bot,
      tab: "agent",
    },
    {
      label: "Competitors Analyzed",
      value: counts.competitors_count,
      sub: `${counts.tracked_pages_count} tracked URLs monitored`,
      icon: Trophy,
      tab: "competitors",
    },
    {
      label: "Customer Problems",
      value: customerProblems,
      sub: "themes from your feedback analyses",
      icon: Link2,
      tab: "customers",
    },
    {
      label: "Opportunities Found",
      value: opportunitiesCount,
      sub: "saved, not rejected",
      icon: Lightbulb,
      tab: "opportunities",
    },
    {
      label: "Time Saved",
      value: `${timeSaved.savedMinutes} min`,
      sub:
        timeSaved.measuredRuns > 0
          ? `measured from ${timeSaved.measuredRuns} reviewed run(s) · est. ${timeSaved.estimatedMinutes} min manual`
          : "complete a reviewed agent run to measure",
      icon: Clock,
      tab: "agent",
    },
    {
      label: "Pending Human Reviews",
      value: counts.pending_reviews_count,
      sub: "awaiting your review",
      icon: Star,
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
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="font-display-serif text-3xl font-bold tracking-tight text-[#5c1126] sm:text-4xl">
            Dashboard
          </h1>
          <p className="mt-2 text-[15px] text-[#6b5844]">
            Monitor tracked pages, detect changes, and collect insights.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 rounded-full border border-[#ddc9ae] bg-white/85 px-4 py-2.5 text-sm font-semibold text-[#3d2c1c] shadow-sm">
            <CalendarDays className="h-4 w-4 text-[#67132b]" />
            <span className="sr-only">Activity range</span>
            <select
              aria-label="Activity range"
              value={rangeDays}
              onChange={(e) => setRangeDays(Number(e.target.value))}
              className="bg-transparent font-semibold text-[#3d2c1c] focus:outline-none"
            >
              <option value={7}>Last 7 Days</option>
              <option value={14}>Last 14 Days</option>
              <option value={30}>Last 30 Days</option>
            </select>
          </label>
          <button
            type="button"
            onClick={loadDashboard}
            disabled={loading}
            aria-label="Refresh dashboard"
            className="inline-flex items-center gap-1.5 rounded-full border border-[#ddc9ae] bg-white/85 px-4 py-2.5 text-sm font-semibold text-[#3d2c1c] shadow-sm transition hover:border-[#67132b] disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleScanNow}
            disabled={scanning || counts.tracked_pages_count === 0}
            className="inline-flex items-center gap-2 rounded-full bg-[#67132b] px-6 py-2.5 text-sm font-bold text-white shadow-lg shadow-[#67132b]/25 transition hover:bg-[#7d1a36] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Play className="h-4 w-4" />
            {scanning ? "Scanning..." : "Scan Now"}
          </button>
        </div>
      </div>

      <ErrorBanner message={error} onRetry={loadDashboard} />

      {scanNotice && (
        <div className="rounded-2xl border border-[#67132b]/20 bg-[#67132b]/5 px-4 py-3 text-sm font-medium text-[#67132b]">
          {scanNotice}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-6">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <div key={stat.label} className={`${cardClass} relative p-4`}>
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#f9e8e4] text-[#67132b]">
                  <Icon className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-medium text-[#3d2c1c]">{stat.label}</div>
                  <div className="font-display-serif mt-1 text-3xl font-bold leading-none text-[#5c1126]">
                    {stat.value}
                  </div>
                  <div className="mt-2 flex items-center gap-1 text-xs font-medium text-emerald-700">
                    <TrendingUp className="h-3.5 w-3.5" />
                    {stat.sub}
                  </div>
                </div>
              </div>
              <button
                type="button"
                aria-label={`Open ${stat.label}`}
                onClick={() => onNavigate(stat.tab)}
                className="absolute bottom-4 right-4 flex h-7 w-7 items-center justify-center rounded-full bg-[#f9e8e4] text-[#67132b] transition hover:bg-[#67132b] hover:text-white"
              >
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>

      {/* Quick actions */}
      <div className="flex flex-wrap gap-2.5">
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
            className="inline-flex items-center gap-1.5 rounded-full border border-[#ddc9ae] bg-white/85 px-4 py-2 text-xs font-bold text-[#3d2c1c] shadow-sm transition hover:border-[#67132b] hover:text-[#67132b]"
          >
            {action.label}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        ))}
      </div>

      {/* Activity Chart & Warnings */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section className={`${cardClass} p-5 sm:p-6 lg:col-span-2`}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display-serif flex items-center gap-2.5 text-xl font-bold text-[#5c1126]">
              <Activity className="h-5 w-5" />
              {rangeDays}-Day Monitoring Activity
            </h2>
            <div className="flex items-center gap-5 text-xs font-medium text-[#6b5844]">
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#67132b]" /> Snapshots
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#e8a0b4]" /> Changes Detected
              </span>
            </div>
          </div>

          {!hasActivity ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#ddc9ae] bg-[#fdf8f0] p-10 text-center">
              <Activity className="h-8 w-8 text-[#c9a98c]" />
              <h3 className="mt-3 text-base font-bold text-[#3d2c1c]">No monitoring activity yet</h3>
              <p className="mt-1 max-w-md text-sm text-[#6b5844]">
                Add a competitor URL and run a scan to populate your activity timeline.
              </p>
              <button
                type="button"
                onClick={() => onNavigate("competitors")}
                className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[#67132b] px-5 py-2.5 text-xs font-bold text-white transition hover:bg-[#7d1a36]"
              >
                Manage Competitors
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={activity} margin={{ top: 5, right: 10, left: -10, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e8dcc8" vertical={false} />
                  <XAxis
                    dataKey="date"
                    tick={{ fill: "#8a6f52", fontSize: 11 }}
                    tickFormatter={(val) => val.slice(5)}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: "#8a6f52", fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#fffaf2",
                      borderColor: "#ddc9ae",
                      borderRadius: "0.75rem",
                      color: "#241a12",
                      fontSize: "12px",
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="snapshots"
                    name="Snapshots"
                    stroke="#67132b"
                    strokeWidth={2.5}
                    fill="#67132b"
                    fillOpacity={0.10}
                    dot={{ r: 3, fill: "#67132b" }}
                  />
                  <Area
                    type="monotone"
                    dataKey="changes"
                    name="Changes Detected"
                    stroke="#e8a0b4"
                    strokeWidth={2.5}
                    fill="#e8a0b4"
                    fillOpacity={0.18}
                    dot={{ r: 3, fill: "#e8a0b4" }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <div className="space-y-6">
          <section className={`${cardClass} p-5 sm:p-6`}>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display-serif flex items-center gap-2 text-xl font-bold text-[#5c1126]">
                <AlertTriangle className="h-5 w-5" />
                Collection Warnings
              </h2>
              <button
                type="button"
                onClick={() => onNavigate("competitors")}
                className="inline-flex items-center gap-1 text-xs font-bold text-[#67132b] hover:underline"
              >
                View All <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-4 rounded-2xl bg-[#f9e8e4] px-5 py-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#67132b] text-xl font-bold text-white">
                !
              </div>
              <div>
                <div className="font-display-serif text-3xl font-bold leading-none text-[#5c1126]">
                  {counts.warnings_count}
                </div>
                <div className="mt-1 text-xs font-medium text-[#6b5844]">Active Warnings</div>
              </div>
            </div>

            {warnings.length === 0 ? (
              <p className="mt-4 text-sm text-[#6b5844]">
                All monitored pages are healthy with no active fetch warnings.
              </p>
            ) : (
              <ul className="mt-4 space-y-3">
                {warnings.map((w) => (
                  <li key={w.page_id} className="text-sm">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
                      <span className="truncate font-semibold text-[#3d2c1c]">
                        {w.competitor_name}
                      </span>
                      <span className="ml-auto shrink-0 text-xs text-[#9b8a76]">
                        {formatWhen(w.last_checked_at)}
                      </span>
                    </div>
                    <p className="ml-6 mt-0.5 truncate text-xs text-[#6b5844]" title={w.url}>
                      {shortUrl(w.url)}
                    </p>
                    {w.last_warning && (
                      <p className="ml-6 mt-0.5 text-xs text-[#8a5a3c]">{w.last_warning}</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Promo card */}
          <section className={`${cardClass} flex items-center gap-5 p-5 sm:p-6`}>
            <div className="hidden h-20 w-20 shrink-0 items-center justify-center rounded-2xl bg-[#f9e8e4] text-[#67132b] sm:flex">
              <Search className="h-9 w-9" />
            </div>
            <div>
              <h3 className="font-display-serif text-lg font-bold leading-snug text-[#5c1126]">
                Stay Ahead with Real-Time Insights
              </h3>
              <p className="mt-1 text-sm text-[#6b5844]">
                Track changes, monitor competitors, and make data-driven decisions.
              </p>
              <button
                type="button"
                onClick={() => onNavigate("reports")}
                className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#67132b] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#7d1a36]"
              >
                Explore Reports
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </section>
        </div>
      </div>

      {/* Price History */}
      <section className={`${cardClass} p-5 sm:p-6`}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display-serif flex items-center gap-2.5 text-xl font-bold text-[#5c1126]">
            <Tag className="h-5 w-5" />
            Price History
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Price history competitor"
              value={priceCompetitorId}
              onChange={(e) => setPriceCompetitorId(e.target.value)}
              className="rounded-full border border-[#ddc9ae] bg-white px-3 py-2 text-sm font-semibold text-[#3d2c1c] focus:border-[#67132b] focus:outline-none"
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
                className="rounded-full border border-[#ddc9ae] bg-white px-3 py-2 text-sm font-semibold text-[#3d2c1c] focus:border-[#67132b] focus:outline-none"
              >
                {priceSeries.map((s, i) => (
                  <option key={`${s.label}-${s.currency}-${i}`} value={i}>
                    {s.label} ({s.currency})
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {pricePoints.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-[#ddc9ae] bg-[#fdf8f0] p-6 text-center text-sm text-[#6b5844]">
            No prices detected yet. Prices are extracted automatically from scanned
            pricing-like pages — run a scan after adding a pricing URL.
          </p>
        ) : (
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={pricePoints} margin={{ top: 5, right: 10, left: -10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e8dcc8" vertical={false} />
                <XAxis dataKey="date" tick={{ fill: "#8a6f52", fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: "#8a6f52", fontSize: 11 }} axisLine={false} tickLine={false} domain={["dataMin", "dataMax"]} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#fffaf2",
                    borderColor: "#ddc9ae",
                    borderRadius: "0.75rem",
                    color: "#241a12",
                    fontSize: "12px",
                  }}
                />
                <Line type="monotone" dataKey="amount" name={`${activePriceSeries?.label || "Price"} (${activePriceSeries?.currency || ""})`} stroke="#67132b" strokeWidth={2.5} dot={{ r: 3, fill: "#67132b" }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* Recent Changes */}
      <section className={`${cardClass} p-5 sm:p-6`}>
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="font-display-serif text-xl font-bold text-[#5c1126]">
              Recent Changes
            </h2>
            <p className="mt-0.5 text-sm text-[#6b5844]">
              Latest competitor page updates awaiting review
            </p>
          </div>
          {recentChanges.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate("reviews")}
              className="inline-flex items-center gap-1 text-sm font-bold text-[#67132b] hover:underline"
            >
              View All <ArrowRight className="h-4 w-4" />
            </button>
          )}
        </div>

        {recentChanges.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#ddc9ae] bg-[#fdf8f0] p-10 text-center">
            <Activity className="h-8 w-8 text-[#c9a98c]" />
            <h3 className="mt-3 text-base font-bold text-[#3d2c1c]">No changes detected yet</h3>
            <p className="mt-1 max-w-md text-sm text-[#6b5844]">
              Once a tracked page changes between scans, findings will appear here and in the
              Review Queue.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-[#ecdcc8] text-xs font-bold uppercase tracking-wide text-[#8a6f52]">
                  <th className="pb-3 pr-4 font-bold">Page</th>
                  <th className="pb-3 pr-4 font-bold">Change Type</th>
                  <th className="pb-3 pr-4 font-bold">Detected At</th>
                  <th className="pb-3 font-bold">Status</th>
                </tr>
              </thead>
              <tbody>
                {recentChanges.map((item) => (
                  <tr key={item.change_id} className="border-b border-[#f3e8d8] last:border-0">
                    <td className="max-w-xs py-3.5 pr-4">
                      <a
                        href={item.source_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 font-semibold text-[#3d2c1c] hover:text-[#67132b]"
                      >
                        <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[#67132b]" />
                        <span className="truncate">{shortUrl(item.source_url)}</span>
                      </a>
                      <p className="mt-1 line-clamp-2 text-xs text-[#6b5844]">
                        {item.summary || "AI summary unavailable"}
                      </p>
                      <p className="mt-0.5 text-xs font-medium text-[#9b8a76]">
                        {item.competitor_name}
                        {item.importance ? ` · ${item.importance}` : ""}
                        {" · "}
                        {item.is_verified ? "Verified quote" : "Unverified"}
                      </p>
                    </td>
                    <td className="py-3.5 pr-4">
                      <span className="rounded-full bg-[#f9e8e4] px-3 py-1 text-xs font-bold text-[#67132b]">
                        {CATEGORY_LABELS[String(item.category || "").toLowerCase()] ||
                          item.category ||
                          "Content Update"}
                      </span>
                    </td>
                    <td className="whitespace-nowrap py-3.5 pr-4 text-[#6b5844]">
                      {formatWhen(item.detected_at)}
                    </td>
                    <td className="py-3.5">
                      <span
                        className={`rounded-full px-3 py-1 text-xs font-bold capitalize ${
                          DECISION_STYLES[item.decision] || "bg-stone-200 text-stone-700"
                        }`}
                      >
                        {item.decision}
                      </span>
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
        <section className={`${cardClass} p-5 sm:p-6`}>
          <h2 className="font-display-serif text-xl font-bold text-[#5c1126]">
            Failed Scans (Dead-Letter Queue)
          </h2>
          <p className="mt-1 text-sm text-[#6b5844]">
            These scans failed after all retries. Requeue to try again.
          </p>
          <ul className="mt-4 divide-y divide-[#f3e8d8]">
            {dlqJobs.map((job) => (
              <li key={job.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-[#3d2c1c]">
                    {job.task_name} · page #{job.tracked_page_id ?? "—"}
                  </p>
                  <p className="mt-0.5 line-clamp-2 text-xs text-[#6b5844]">
                    {job.error_message} · failed {formatWhen(job.failed_at)}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={requeueingId === job.id}
                  onClick={() => handleRequeue(job)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#67132b] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#7d1a36] disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {requeueingId === job.id ? "Requeueing..." : "Requeue"}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Alert digest */}
      <section className={`${cardClass} p-5 sm:p-6`}>
        <h2 className="font-display-serif flex items-center gap-2.5 text-xl font-bold text-[#5c1126]">
          <Send className="h-5 w-5" />
          Weekly Alert Digest
        </h2>
        <p className="mt-1 text-sm text-[#6b5844]">
          High-importance competitor changes, delivered weekly via webhook or email.
          {digestPreviewCount !== null &&
            ` Currently ${digestPreviewCount} high-importance change(s) in the last 7 days.`}
        </p>
        <div className="mt-4 flex flex-col gap-3 lg:flex-row lg:items-center">
          <input
            type="url"
            aria-label="Alert webhook URL"
            placeholder="Webhook URL — https://hooks.slack.com/services/..."
            value={digestWebhook}
            onChange={(e) => setDigestWebhook(e.target.value)}
            className="min-w-0 flex-1 rounded-full border border-[#ddc9ae] bg-white px-4 py-2.5 text-sm text-[#241a12] placeholder-[#9b8a76] focus:border-[#67132b] focus:outline-none"
          />
          <label className="flex shrink-0 cursor-pointer items-center gap-2 text-sm font-semibold text-[#3d2c1c]">
            <input
              type="checkbox"
              checked={digestEnabled}
              onChange={(e) => setDigestEnabled(e.target.checked)}
              className="h-4 w-4 accent-[#67132b]"
            />
            Weekly digest on
          </label>
          <button
            type="button"
            disabled={digestBusy}
            onClick={handleSaveDigestPrefs}
            className="shrink-0 rounded-full border border-[#67132b] px-5 py-2.5 text-sm font-bold text-[#67132b] transition hover:bg-[#67132b] hover:text-white disabled:opacity-50"
          >
            Save alerts
          </button>
          <button
            type="button"
            disabled={digestBusy}
            onClick={handleSendDigest}
            className="shrink-0 rounded-full bg-[#67132b] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#7d1a36] disabled:opacity-50"
          >
            Send digest now
          </button>
        </div>
        {digestNotice && (
          <p role="status" className="mt-3 text-sm font-medium text-[#67132b]">
            {digestNotice}
          </p>
        )}
      </section>
    </div>
  );
}
