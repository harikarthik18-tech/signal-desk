import React, { useMemo, useState } from "react";
import { ArrowRight, Bookmark, Search, Trash2 } from "lucide-react";
import { EmptyState } from "../components/StateViews";
import { CardHeader, PageHeader, StatusBadge } from "../components/ui";
import {
  loadCustomerInsights,
  loadOpportunities,
  loadRuns,
  saveOpportunities,
  saveRuns,
} from "../lib/researchStore";
import { markdownPreview } from "../components/Markdown";

export function SavedResearchPage({ onNavigate }) {
  const [query, setQuery] = useState("");
  const [runs, setRuns] = useState(() => loadRuns());
  const [opportunities, setOpportunities] = useState(() => loadOpportunities());
  const insights = useMemo(() => loadCustomerInsights(), []);

  const q = query.trim().toLowerCase();
  const matches = (s) => !q || String(s || "").toLowerCase().includes(q);

  const visibleRuns = runs.filter(
    (r) => matches(r.output) || matches(r.activity) || matches(r.inputs?.topic)
  );
  const visibleOpps = opportunities.filter((o) => matches(o.title) || matches(o.why));
  const visibleInsights = insights.filter((i) => matches(i.themes?.map((t) => t.word).join(" ")));

  const updateRunNotes = (id, notes) => {
    const next = runs.map((r) => (r.id === id ? { ...r, notes } : r));
    setRuns(next);
    saveRuns(next);
  };
  const removeRun = (id) => {
    const next = runs.filter((r) => r.id !== id);
    setRuns(next);
    saveRuns(next);
  };
  const removeOpp = (id) => {
    const next = opportunities.filter((o) => o.id !== id);
    setOpportunities(next);
    saveOpportunities(next);
  };

  const hasAny = visibleRuns.length + visibleOpps.length + visibleInsights.length > 0;

  return (
    <div className="page">
      <PageHeader
        title="Saved Research"
        description="Everything you saved across AI Studio, the Research Agent, Customer Insights and Opportunities. Search it, annotate it, remove what's outdated."
      />

      <div className="relative max-w-md">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-subtle"
          aria-hidden="true"
        />
        <input
          type="search"
          aria-label="Search saved research"
          placeholder="Search saved research…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="input pl-9"
        />
      </div>

      {!hasAny ? (
        <EmptyState
          icon={Bookmark}
          title={q ? "No matches" : "Nothing saved yet"}
          description="Nothing saved matches your search. Run something in the AI Research Agent or analyse customer feedback first, then it will appear here."
        />
      ) : (
        <>
          {visibleRuns.length > 0 && (
            <section className="card overflow-hidden">
              <CardHeader title="Agent runs & drafts" />
              <ul className="list">
                {visibleRuns.map((run) => (
                  <li key={run.id} className="list-row space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium capitalize text-fg">{run.activity}</span>
                      <StatusBadge status={run.status} label={run.status} />
                      <span className="text-xs text-fg-subtle">{new Date(run.createdAt).toLocaleString()}</span>
                      <button
                        type="button"
                        aria-label="Remove saved run"
                        title="Remove"
                        onClick={() => removeRun(run.id)}
                        className="btn btn-ghost btn-sm btn-icon ml-auto hover:text-danger"
                      >
                        <Trash2 />
                      </button>
                    </div>
                    <p className="line-clamp-2 text-sm text-fg-muted">{markdownPreview(run.output)}</p>
                    <input
                      aria-label="Notes for saved run"
                      placeholder="Add a personal note…"
                      value={run.notes || ""}
                      onChange={(e) => updateRunNotes(run.id, e.target.value)}
                      className="input input-sm"
                    />
                  </li>
                ))}
              </ul>
            </section>
          )}

          {visibleOpps.length > 0 && (
            <section className="card overflow-hidden">
              <CardHeader
                title="Saved opportunities"
                actions={
                  <button type="button" onClick={() => onNavigate?.("opportunities")} className="btn btn-ghost btn-sm">
                    Open Opportunity Discovery
                    <ArrowRight aria-hidden="true" />
                  </button>
                }
              />
              <ul className="list">
                {visibleOpps.map((opp) => (
                  <li key={opp.id} className="list-row flex items-center gap-3 text-sm">
                    <span className="min-w-0 truncate font-medium text-fg">{opp.title}</span>
                    <StatusBadge status={opp.status} label={opp.status} />
                    <button
                      type="button"
                      aria-label="Remove saved opportunity"
                      title="Remove"
                      onClick={() => removeOpp(opp.id)}
                      className="btn btn-ghost btn-sm btn-icon ml-auto hover:text-danger"
                    >
                      <Trash2 />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {visibleInsights.length > 0 && (
            <section className="card overflow-hidden">
              <CardHeader
                title="Customer analyses"
                actions={
                  <button type="button" onClick={() => onNavigate?.("customers")} className="btn btn-ghost btn-sm">
                    Open Customer Insights
                    <ArrowRight aria-hidden="true" />
                  </button>
                }
              />
              <ul className="list">
                {visibleInsights.map((ins) => (
                  <li key={ins.id} className="list-row flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                    <span className="font-medium text-fg">{ins.problemsCount} problem theme(s)</span>
                    <span className="text-fg-muted">{ins.lines} feedback line(s)</span>
                    <span className="ml-auto text-xs text-fg-subtle">{new Date(ins.createdAt).toLocaleString()}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
