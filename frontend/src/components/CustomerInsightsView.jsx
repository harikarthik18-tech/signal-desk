import React, { useMemo, useState } from "react";
import {
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronRight,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
  Scale,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useRun } from "../context/RunContext";
import { ConfidenceLine, EvidenceBadge, SourceChip, SourceDrawer } from "./Evidence";
import { EmptyState, ErrorBanner, LoadingState } from "./StateViews";
import { CardHeader, Notice, PageHeader } from "./ui";

const CONFIDENCE_OPTIONS = ["high", "medium", "low"];
const VERIFIED_OPTIONS = [
  ["verified", "Verified"],
  ["unverified", "Unverified"],
  ["source_only", "Source only"],
];

function hostOf(url) {
  if (!url) return "";
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function similarityScore(finding, query) {
  const tokens = query
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 3);
  if (!tokens.length) return 0;
  const hay = `${finding.edited_text || finding.claim} ${finding.quote || ""} ${finding.detail?.segment || ""}`.toLowerCase();
  return tokens.reduce((acc, t) => acc + (hay.includes(t) ? 1 : 0), 0);
}

function FilterAccordion({ title, open, onToggle, count, children }) {
  return (
    <div className="border-t border-line">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full cursor-pointer items-center justify-between px-3 py-2.5 text-left text-xs font-medium text-fg hover:bg-subtle/60"
      >
        <span className="inline-flex items-center gap-1.5">
          {open ? <ChevronDown className="h-3.5 w-3.5 text-fg-subtle" /> : <ChevronRight className="h-3.5 w-3.5 text-fg-subtle" />}
          {title}
        </span>
        {count > 0 && <span className="rounded-full bg-accent px-1.5 py-0.5 text-[10px] text-on-accent">{count}</span>}
      </button>
      {open && <div className="space-y-1.5 px-3 pb-3">{children}</div>}
    </div>
  );
}

export function CustomerInsightsView({
  run,
  meta,
  findings,
  sources,
  byRef,
  active,
  readOnly,
  busy,
  error,
  onRetry,
  onOpenSource,
  drawer,
  onCloseDrawer,
}) {
  const { decide, challenge, remember } = useRun();

  const [searchMode, setSearchMode] = useState("criteria"); // "criteria" | "similarity"
  const [similarityQuery, setSimilarityQuery] = useState("");
  const [tableSearch, setTableSearch] = useState("");
  const [filterSearch, setFilterSearch] = useState("");
  const [showSuggested, setShowSuggested] = useState(true);

  const [segments, setSegments] = useState([]);
  const [verifiedFilter, setVerifiedFilter] = useState([]);
  const [confidenceFilter, setConfidenceFilter] = useState([]);
  const [domainFilter, setDomainFilter] = useState([]);
  const [onlyWithQuote, setOnlyWithQuote] = useState(false);

  const [openGroup, setOpenGroup] = useState("segment");
  const [limitMode, setLimitMode] = useState("max"); // "max" | "custom"
  const [customLimit, setCustomLimit] = useState(10);

  // Collapsible side panels: hiding either lets the preview table take that space.
  const [showSetup, setShowSetup] = useState(true);
  const [showEnrich, setShowEnrich] = useState(true);

  // Right "Enrich your list" toggles
  const [cols, setCols] = useState({
    quote: true,
    segment: true,
    confidence: true,
  });
  const [selectedId, setSelectedId] = useState(null);
  const [actionBusy, setActionBusy] = useState("");
  const [savedIds, setSavedIds] = useState(() => new Set());

  const allSegments = useMemo(() => {
    const map = new Map();
    for (const f of findings) {
      const seg = (f.detail?.segment || "").trim() || "General";
      map.set(seg, (map.get(seg) || 0) + 1);
    }
    return [...map.entries()];
  }, [findings]);

  const allDomains = useMemo(() => {
    const map = new Map();
    for (const f of findings) {
      const host = hostOf(byRef[f.source_ref]?.url);
      if (host) map.set(host, (map.get(host) || 0) + 1);
    }
    return [...map.entries()];
  }, [findings, byRef]);

  const filteredAll = useMemo(() => {
    const q = tableSearch.trim().toLowerCase();
    let list = findings.filter((f) => {
      const seg = (f.detail?.segment || "").trim() || "General";
      const host = hostOf(byRef[f.source_ref]?.url);
      if (segments.length && !segments.includes(seg)) return false;
      if (verifiedFilter.length && !verifiedFilter.includes(f.verified)) return false;
      if (confidenceFilter.length && !confidenceFilter.includes((f.confidence || "").toLowerCase())) return false;
      if (domainFilter.length && !domainFilter.includes(host)) return false;
      if (onlyWithQuote && !(f.quote || "").trim()) return false;
      if (q) {
        const hay = `${f.edited_text || f.claim} ${f.quote || ""} ${seg} ${host}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (searchMode === "similarity" && similarityQuery.trim()) {
      list = [...list].sort(
        (a, b) => similarityScore(b, similarityQuery) - similarityScore(a, similarityQuery),
      );
    }
    return list;
  }, [
    findings,
    byRef,
    segments,
    verifiedFilter,
    confidenceFilter,
    domainFilter,
    onlyWithQuote,
    tableSearch,
    searchMode,
    similarityQuery,
  ]);

  const visible = useMemo(() => {
    if (limitMode === "custom") {
      return filteredAll.slice(0, Math.max(1, Number(customLimit) || 10));
    }
    return filteredAll;
  }, [filteredAll, limitMode, customLimit]);

  const activeFilterCount =
    segments.length +
    verifiedFilter.length +
    confidenceFilter.length +
    domainFilter.length +
    (onlyWithQuote ? 1 : 0) +
    (tableSearch.trim() ? 1 : 0);

  const clearFilters = () => {
    setSegments([]);
    setVerifiedFilter([]);
    setConfidenceFilter([]);
    setDomainFilter([]);
    setOnlyWithQuote(false);
    setTableSearch("");
    setSimilarityQuery("");
  };

  const toggleArr = (setter, val) =>
    setter((prev) => (prev.includes(val) ? prev.filter((x) => x !== val) : [...prev, val]));

  const selected = visible.find((f) => f.id === selectedId) || visible[0] || null;
  const selectedSource = selected ? byRef[selected.source_ref] : null;

  const suggestedPills = [
    {
      id: "verified",
      label: "Verified quotes",
      active: verifiedFilter.includes("verified"),
      onClick: () => toggleArr(setVerifiedFilter, "verified"),
    },
    {
      id: "high",
      label: "High confidence",
      active: confidenceFilter.includes("high"),
      onClick: () => toggleArr(setConfidenceFilter, "high"),
    },
    {
      id: "segment",
      label: "Customer segment",
      active: segments.length > 0,
      onClick: () => setOpenGroup("segment"),
    },
    {
      id: "quote",
      label: "Has quote",
      active: onlyWithQuote,
      onClick: () => setOnlyWithQuote((v) => !v),
    },
    {
      id: "source",
      label: "Source domain",
      active: domainFilter.length > 0,
      onClick: () => setOpenGroup("source"),
    },
  ].filter((p) => !filterSearch.trim() || p.label.toLowerCase().includes(filterSearch.trim().toLowerCase()));

  const runFindingAction = async (key, fn) => {
    setActionBusy(key);
    try {
      await fn();
    } finally {
      setActionBusy("");
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1280px] space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <PageHeader
            title="Customer Insights"
            description="Filter pain points by segment, verification, source, and similarity — inspect every quote in one table."
          />
          <ConfidenceLine meta={meta} />
        </div>
        {!active && meta.status === "done" && !readOnly && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry} disabled={busy}>
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <RotateCcw aria-hidden="true" />} Re-analyze insights
          </button>
        )}
      </div>

      <ErrorBanner message={error} />
      {active && findings.length === 0 && <LoadingState message="Working on Customer Insights…" />}
      {meta.status === "failed" && (
        <ErrorBanner message="This section failed. The others are unaffected." onRetry={readOnly || active ? undefined : onRetry} />
      )}
      {meta.status === "unavailable" && (
        <Notice tone="warning">
          {meta.note || "AI summary unavailable."}{" "}
          {!readOnly && !active && (
            <button type="button" className="link" onClick={onRetry} disabled={busy}>
              {busy ? "Retrying…" : "Retry this section"}
            </button>
          )}
        </Notice>
      )}
      {!active && meta.status === "done" && findings.length === 0 && (
        <EmptyState
          title="Nothing solid found"
          description="The sources did not support any customer insight claims yet. Add details in Chat and re-run."
        />
      )}

      {findings.length > 0 && (
        <div
          className={`grid overflow-hidden rounded-xl border border-line bg-surface ${
            showSetup
              ? "lg:grid-cols-[260px_minmax(0,1fr)]"
              : "lg:grid-cols-[minmax(0,1fr)]"
          } ${
            showSetup && showEnrich
              ? "xl:grid-cols-[260px_minmax(0,1fr)_280px]"
              : !showSetup && showEnrich
                ? "xl:grid-cols-[minmax(0,1fr)_280px]"
                : showSetup && !showEnrich
                  ? "xl:grid-cols-[260px_minmax(0,1fr)]"
                  : "xl:grid-cols-[minmax(0,1fr)]"
          }`}
          data-show-setup={showSetup ? "true" : "false"}
          data-show-enrich={showEnrich ? "true" : "false"}
        >
          {/* Left Setup & Filters pane */}
          {showSetup && (
          <aside aria-label="Customer insight filters" className="flex flex-col border-b border-line lg:border-b-0 lg:border-r">
            <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2.5">
              <span className="text-sm font-semibold text-fg">Setup</span>
              <div className="flex items-center gap-1.5">
                {activeFilterCount > 0 && (
                  <button type="button" onClick={clearFilters} className="link text-xs">
                    Clear ({activeFilterCount})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowSetup(false)}
                  aria-label="Hide setup"
                  title="Hide setup"
                  className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-fg-muted transition-colors hover:bg-subtle hover:text-fg"
                >
                  <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="space-y-3 p-3">
              <div>
                <p className="mb-1.5 text-xs text-fg-muted">Search by</p>
                <div role="tablist" aria-label="Search mode" className="grid grid-cols-2 rounded-lg border border-line bg-subtle p-0.5 text-xs">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={searchMode === "criteria"}
                    onClick={() => setSearchMode("criteria")}
                    className={`cursor-pointer rounded-md py-1 font-medium transition-colors ${
                      searchMode === "criteria" ? "bg-surface text-fg shadow-xs" : "text-fg-muted hover:text-fg"
                    }`}
                  >
                    Criteria
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={searchMode === "similarity"}
                    onClick={() => setSearchMode("similarity")}
                    className={`cursor-pointer rounded-md py-1 font-medium transition-colors ${
                      searchMode === "similarity" ? "bg-surface text-fg shadow-xs" : "text-fg-muted hover:text-fg"
                    }`}
                  >
                    Similarity
                  </button>
                </div>
              </div>

              {searchMode === "similarity" ? (
                <div className="space-y-1.5">
                  <label htmlFor="ci-similarity" className="text-xs font-medium text-fg">
                    Rank insights similar to
                  </label>
                  <input
                    id="ci-similarity"
                    type="text"
                    value={similarityQuery}
                    onChange={(e) => setSimilarityQuery(e.target.value)}
                    placeholder="e.g. mobile notifications, lag, billing..."
                    className="input input-sm w-full"
                  />
                  <p className="text-[11px] text-fg-subtle">Most relevant pain points move to the top of the table.</p>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-fg">
                      <SlidersHorizontal className="h-3.5 w-3.5 text-fg-subtle" aria-hidden="true" /> Criteria
                    </span>
                    <span className="rounded border border-line px-1.5 py-0.5 text-[11px] text-fg-muted">
                      Filters
                    </span>
                  </div>

                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
                    <input
                      type="text"
                      aria-label="Search filters"
                      value={filterSearch}
                      onChange={(e) => setFilterSearch(e.target.value)}
                      placeholder="Search filters"
                      className="input input-sm w-full pl-8"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-fg-muted">
                      <span>Suggested filters</span>
                      <button type="button" onClick={() => setShowSuggested((v) => !v)} className="link text-[11px]">
                        {showSuggested ? "Hide" : "Show"}
                      </button>
                    </div>
                    {showSuggested && (
                      <div className="flex flex-wrap gap-1.5">
                        {suggestedPills.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={p.onClick}
                            className={`cursor-pointer rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                              p.active
                                ? "border-accent bg-accent text-on-accent"
                                : "border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100"
                            }`}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>

            <FilterAccordion
              title="Customer segment"
              open={openGroup === "segment"}
              onToggle={() => setOpenGroup((g) => (g === "segment" ? "" : "segment"))}
              count={segments.length}
            >
              {allSegments.map(([seg, cnt]) => (
                <label key={seg} className="flex cursor-pointer items-center justify-between gap-2 text-xs text-fg">
                  <span className="flex min-w-0 items-center gap-2">
                    <input
                      type="checkbox"
                      checked={segments.includes(seg)}
                      onChange={() => toggleArr(setSegments, seg)}
                    />
                    <span className="truncate capitalize">{seg}</span>
                  </span>
                  <span className="text-[11px] text-fg-subtle">{cnt}</span>
                </label>
              ))}
            </FilterAccordion>

            <FilterAccordion
              title="Evidence status"
              open={openGroup === "verified"}
              onToggle={() => setOpenGroup((g) => (g === "verified" ? "" : "verified"))}
              count={verifiedFilter.length}
            >
              {VERIFIED_OPTIONS.map(([val, label]) => (
                <label key={val} className="flex cursor-pointer items-center gap-2 text-xs text-fg">
                  <input
                    type="checkbox"
                    checked={verifiedFilter.includes(val)}
                    onChange={() => toggleArr(setVerifiedFilter, val)}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </FilterAccordion>

            <FilterAccordion
              title="Model confidence"
              open={openGroup === "confidence"}
              onToggle={() => setOpenGroup((g) => (g === "confidence" ? "" : "confidence"))}
              count={confidenceFilter.length}
            >
              {CONFIDENCE_OPTIONS.map((c) => (
                <label key={c} className="flex cursor-pointer items-center gap-2 text-xs capitalize text-fg">
                  <input
                    type="checkbox"
                    checked={confidenceFilter.includes(c)}
                    onChange={() => toggleArr(setConfidenceFilter, c)}
                  />
                  <span>{c}</span>
                </label>
              ))}
            </FilterAccordion>

            {allDomains.length > 0 && (
              <FilterAccordion
                title="Source domain"
                open={openGroup === "source"}
                onToggle={() => setOpenGroup((g) => (g === "source" ? "" : "source"))}
                count={domainFilter.length}
              >
                {allDomains.map(([host, cnt]) => (
                  <label key={host} className="flex cursor-pointer items-center justify-between gap-2 text-xs text-fg">
                    <span className="flex min-w-0 items-center gap-2">
                      <input
                        type="checkbox"
                        checked={domainFilter.includes(host)}
                        onChange={() => toggleArr(setDomainFilter, host)}
                      />
                      <span className="truncate">{host}</span>
                    </span>
                    <span className="text-[11px] text-fg-subtle">{cnt}</span>
                  </label>
                ))}
              </FilterAccordion>
            )}

            <div className="mt-auto space-y-2 border-t border-line p-3 text-xs">
              <p className="font-medium text-fg">How many results to show?</p>
              <label className="flex cursor-pointer items-center gap-2 text-fg">
                <input
                  type="radio"
                  name="ci-limit"
                  checked={limitMode === "max"}
                  onChange={() => setLimitMode("max")}
                />
                <span>Max available ({filteredAll.length})</span>
              </label>
              <div className="flex items-center gap-2">
                <label className="flex cursor-pointer items-center gap-2 text-fg">
                  <input
                    type="radio"
                    name="ci-limit"
                    checked={limitMode === "custom"}
                    onChange={() => setLimitMode("custom")}
                  />
                  <span>Custom</span>
                </label>
                {limitMode === "custom" && (
                  <input
                    type="number"
                    min={1}
                    max={Math.max(1, findings.length)}
                    value={customLimit}
                    onChange={(e) => setCustomLimit(e.target.value)}
                    aria-label="Custom result limit"
                    className="input input-sm w-16"
                  />
                )}
              </div>
            </div>
          </aside>
          )}

          {/* Center Preview Table */}
          <div className={`flex min-w-0 flex-col border-b border-line xl:border-b-0 ${showEnrich ? "xl:border-r" : ""}`}>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-2.5">
              <div className="flex items-center gap-2">
                {!showSetup && (
                  <button
                    type="button"
                    onClick={() => setShowSetup(true)}
                    aria-label="Show setup"
                    title="Show setup"
                    className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md border border-line-strong bg-surface px-2 text-xs font-medium text-fg transition-colors hover:bg-subtle"
                  >
                    <PanelLeftOpen className="h-3.5 w-3.5" aria-hidden="true" /> Show setup
                  </button>
                )}
                <div>
                  <p className="text-sm font-semibold text-fg">Preview</p>
                  <p className="text-xs text-fg-subtle">
                    {visible.length} of {findings.length} customer insights
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-full sm:w-64">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
                  <input
                    type="text"
                    aria-label="Search customer insights"
                    value={tableSearch}
                    onChange={(e) => setTableSearch(e.target.value)}
                    placeholder="Search"
                    className="input input-sm w-full pl-8 pr-7"
                  />
                  {tableSearch && (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => setTableSearch("")}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-fg-subtle hover:text-fg"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                {!showEnrich && (
                  <button
                    type="button"
                    onClick={() => setShowEnrich(true)}
                    aria-label="Show enrich"
                    title="Show enrich"
                    className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md border border-line-strong bg-surface px-2 text-xs font-medium text-fg transition-colors hover:bg-subtle"
                  >
                    <PanelRightOpen className="h-3.5 w-3.5" aria-hidden="true" /> Show enrich
                  </button>
                )}
              </div>
            </div>

            {visible.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center">
                <p className="text-sm font-medium text-fg">No customer insights match those filters.</p>
                <button type="button" onClick={clearFilters} className="btn btn-secondary btn-sm">
                  Reset filters
                </button>
              </div>
            ) : (
              <div className="flex-1 overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-line bg-subtle/60 text-fg-muted">
                      <th className="w-10 px-3 py-2 font-medium">#</th>
                      <th className="min-w-[220px] px-3 py-2 font-medium">Pain point / Insight</th>
                      {cols.segment && <th className="min-w-[130px] px-3 py-2 font-medium">Segment</th>}
                      {cols.quote && <th className="min-w-[220px] px-3 py-2 font-medium">Customer quote</th>}
                      <th className="px-3 py-2 font-medium">Evidence</th>
                      <th className="px-3 py-2 font-medium">Source</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {visible.map((f, idx) => {
                      const seg = (f.detail?.segment || "").trim() || "General";
                      const isSelected = selected?.id === f.id;
                      return (
                        <tr
                          key={f.id}
                          onClick={() => setSelectedId(f.id)}
                          className={`cursor-pointer align-top transition-colors ${
                            isSelected ? "bg-sky-50/70" : "hover:bg-subtle/40"
                          }`}
                        >
                          <td className="px-3 py-2.5 font-mono text-fg-subtle">{idx + 1}</td>
                          <td className="px-3 py-2.5 text-sm font-medium text-fg">
                            {f.edited_text || f.claim}
                            {cols.confidence && (
                              <span className="mt-1 block text-[11px] font-normal text-fg-subtle">
                                Confidence: {f.confidence}
                              </span>
                            )}
                          </td>
                          {cols.segment && (
                            <td className="px-3 py-2.5 text-fg-muted capitalize">{seg}</td>
                          )}
                          {cols.quote && (
                            <td className="px-3 py-2.5 italic text-fg-muted">
                              {f.quote ? `“${f.quote}”` : "—"}
                            </td>
                          )}
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <EvidenceBadge status={f.verified} />
                          </td>
                          <td
                            className="px-3 py-2.5 whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <SourceChip
                              source={byRef[f.source_ref]}
                              onOpen={(ref) => onOpenSource({ ref, quote: f.quote })}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Right Enrich & Inspect panel */}
          {showEnrich && (
          <aside aria-label="Enrich and inspect insights" className="flex flex-col bg-surface">
            <div className="flex items-start justify-between gap-2 border-b border-line px-4 py-3">
              <div>
                <p className="text-sm font-semibold text-fg">Enrich your view</p>
                <p className="text-xs text-fg-subtle">Toggle columns or act on the selected insight.</p>
              </div>
              <button
                type="button"
                onClick={() => setShowEnrich(false)}
                aria-label="Hide enrich"
                title="Hide enrich"
                className="-mr-1.5 inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-fg-muted transition-colors hover:bg-subtle hover:text-fg"
              >
                <PanelRightClose className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-2 border-b border-line p-3 text-xs">
              {[
                ["quote", "Customer quotes", "Show verbatim quotes from sources"],
                ["segment", "Customer segment", "Group by who feels the pain"],
                ["confidence", "Model confidence", "Display confidence per row"],
              ].map(([key, title, desc]) => (
                <label
                  key={key}
                  className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-line p-2.5 hover:bg-subtle/40"
                >
                  <input
                    type="checkbox"
                    checked={cols[key]}
                    onChange={() => setCols((c) => ({ ...c, [key]: !c[key] }))}
                    className="mt-0.5"
                  />
                  <span>
                    <span className="block font-medium text-fg">{title}</span>
                    <span className="block text-[11px] text-fg-subtle">{desc}</span>
                  </span>
                </label>
              ))}
            </div>

            {selected && (
              <div className="space-y-3 p-4 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 font-semibold text-fg">
                    <Sparkles className="h-3.5 w-3.5 text-fg-muted" aria-hidden="true" /> Selected insight
                  </span>
                  <EvidenceBadge status={selected.verified} />
                </div>
                <p className="text-sm font-medium text-fg">{selected.edited_text || selected.claim}</p>
                {selected.quote && (
                  <blockquote className="border-l-2 border-line-strong pl-2.5 italic text-fg-muted">
                    “{selected.quote}”
                  </blockquote>
                )}
                {selectedSource && (
                  <div>
                    <SourceChip
                      source={selectedSource}
                      onOpen={(ref) => onOpenSource({ ref, quote: selected.quote })}
                    />
                  </div>
                )}

                {selected.challenge && (
                  <div className="rounded-md border border-line bg-subtle p-2.5 text-[11px]">
                    <span className="font-semibold capitalize text-fg">{selected.challenge.verdict}</span>
                    {selected.challenge.reason && <span className="text-fg-muted"> · {selected.challenge.reason}</span>}
                  </div>
                )}

                {!readOnly && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <button
                      type="button"
                      disabled={Boolean(actionBusy)}
                      onClick={() => runFindingAction("keep", () => decide(selected.id, { decision: "kept" }))}
                      className={`btn btn-sm ${selected.decision === "kept" ? "btn-primary" : "btn-secondary"}`}
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" /> Keep
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(actionBusy)}
                      onClick={() => runFindingAction("drop", () => decide(selected.id, { decision: "dropped" }))}
                      className="btn btn-ghost btn-sm text-danger"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Drop
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(actionBusy)}
                      onClick={() => runFindingAction("chal", () => challenge(selected.id))}
                      className="btn btn-ghost btn-sm"
                    >
                      <Scale className="h-3.5 w-3.5" aria-hidden="true" /> {actionBusy === "chal" ? "Checking…" : "Challenge"}
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(actionBusy) || savedIds.has(selected.id)}
                      onClick={() =>
                        runFindingAction("mem", async () => {
                          await remember(selected.edited_text || selected.claim);
                          setSavedIds((prev) => new Set(prev).add(selected.id));
                        })
                      }
                      className="btn btn-ghost btn-sm"
                    >
                      <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />{" "}
                      {savedIds.has(selected.id) ? "Saved" : "Save"}
                    </button>
                  </div>
                )}
              </div>
            )}
          </aside>
          )}
        </div>
      )}

      {sources.length > 0 && (
        <section className="card overflow-hidden">
          <CardHeader title="Sources" description="Numbered as cited. Open one to see the exact text we read." />
          <ol className="list">
            {sources.map((s) => (
              <li key={s.ref} className="list-row gap-2 text-sm">
                <button
                  type="button"
                  className="link shrink-0 font-semibold"
                  onClick={() => onOpenSource({ ref: s.ref, quote: null })}
                  aria-label={`Read source ${s.ref}`}
                >
                  [{s.ref}]
                </button>
                <span className="min-w-0 flex-1 truncate text-fg">{s.title}</span>
                <span className="shrink-0 text-xs text-fg-subtle">
                  {s.kind === "discussion" ? "discussion" : s.kind === "connector" ? "your connector" : s.fetched ? "page read" : "snippet only"}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {drawer && (
        <SourceDrawer
          runId={run.id}
          refNo={drawer.ref}
          quote={drawer.quote}
          onClose={onCloseDrawer}
        />
      )}
    </div>
  );
}
