import React, { useMemo, useState } from "react";
import { Bookmark, Search, Trash2 } from "lucide-react";
import {
  loadCustomerInsights,
  loadOpportunities,
  loadRuns,
  saveOpportunities,
  saveRuns,
} from "../lib/researchStore";

const card = "rounded-2xl border border-[#ecdcc8] bg-white/85 p-5 shadow-sm backdrop-blur-sm sm:p-6";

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
    <div className="space-y-6 text-[#241a12]">
      <div>
        <h1 className="font-display-serif flex items-center gap-3 text-3xl font-bold tracking-tight text-[#5c1126] sm:text-4xl">
          <Bookmark className="h-8 w-8" />
          Saved Research
        </h1>
        <p className="mt-2 max-w-2xl text-[15px] text-[#6b5844]">
          Everything you saved across AI Studio, the Research Agent, Customer
          Insights and Opportunities — search it, annotate it, remove what's outdated.
        </p>
      </div>

      <div className="relative max-w-xl">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-4.5 w-4.5 -translate-y-1/2 text-[#67132b]" />
        <input
          type="search"
          aria-label="Search saved research"
          placeholder="Search saved research…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="w-full rounded-full border border-[#ddc9ae] bg-white/85 py-2.5 pl-11 pr-4 text-sm text-[#241a12] placeholder-[#9b8a76] shadow-sm focus:border-[#67132b] focus:outline-none"
        />
      </div>

      {!hasAny ? (
        <section className={card}>
          <p className="py-6 text-center text-sm text-[#6b5844]">
            Nothing saved matches your search. Run something in the AI Research Agent
            or analyse customer feedback first, then it will appear here.
          </p>
        </section>
      ) : (
        <>
          {visibleRuns.length > 0 && (
            <section className={card}>
              <h2 className="font-display-serif text-xl font-bold text-[#5c1126]">Agent runs & drafts</h2>
              <ul className="mt-3 divide-y divide-[#f3e8d8]">
                {visibleRuns.map((run) => (
                  <li key={run.id} className="py-3.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold capitalize">{run.activity}</span>
                      <span className="rounded-full bg-[#f9e8e4] px-2.5 py-0.5 text-[11px] font-bold capitalize text-[#67132b]">{run.status}</span>
                      <span className="text-xs text-[#9b8a76]">{new Date(run.createdAt).toLocaleString()}</span>
                      <button
                        type="button"
                        aria-label="Remove saved run"
                        onClick={() => removeRun(run.id)}
                        className="ml-auto rounded-full border border-rose-200 bg-rose-50 p-1.5 text-rose-600 hover:bg-rose-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <p className="mt-1.5 line-clamp-2 text-sm text-[#6b5844]">{String(run.output || "").split("\n")[0]}</p>
                    <input
                      aria-label="Notes for saved run"
                      placeholder="Add a personal note…"
                      value={run.notes || ""}
                      onChange={(e) => updateRunNotes(run.id, e.target.value)}
                      className="mt-2 w-full rounded-full border border-[#ddc9ae] bg-white px-3.5 py-1.5 text-xs text-[#241a12] placeholder-[#9b8a76] focus:border-[#67132b] focus:outline-none"
                    />
                  </li>
                ))}
              </ul>
            </section>
          )}

          {visibleOpps.length > 0 && (
            <section className={card}>
              <h2 className="font-display-serif text-xl font-bold text-[#5c1126]">Saved opportunities</h2>
              <ul className="mt-3 divide-y divide-[#f3e8d8]">
                {visibleOpps.map((opp) => (
                  <li key={opp.id} className="flex items-center gap-3 py-2.5 text-sm">
                    <span className="font-semibold">{opp.title}</span>
                    <span className="rounded-full bg-[#f3e2d3] px-2.5 py-0.5 text-[11px] font-bold capitalize text-[#6b5844]">{opp.status}</span>
                    <button
                      type="button"
                      aria-label="Remove saved opportunity"
                      onClick={() => removeOpp(opp.id)}
                      className="ml-auto rounded-full border border-rose-200 bg-rose-50 p-1.5 text-rose-600 hover:bg-rose-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() => onNavigate?.("opportunities")}
                className="mt-3 text-sm font-bold text-[#67132b] hover:underline"
              >
                Open Opportunity Discovery →
              </button>
            </section>
          )}

          {visibleInsights.length > 0 && (
            <section className={card}>
              <h2 className="font-display-serif text-xl font-bold text-[#5c1126]">Customer analyses</h2>
              <ul className="mt-3 space-y-1.5 text-sm text-[#4a3b2c]">
                {visibleInsights.map((ins) => (
                  <li key={ins.id}>
                    {ins.problemsCount} problem theme(s) · {ins.lines} feedback line(s) ·{" "}
                    <span className="text-[#9b8a76]">{new Date(ins.createdAt).toLocaleString()}</span>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() => onNavigate?.("customers")}
                className="mt-3 text-sm font-bold text-[#67132b] hover:underline"
              >
                Open Customer Insights →
              </button>
            </section>
          )}
        </>
      )}
    </div>
  );
}
