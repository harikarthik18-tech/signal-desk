import React, { useState } from "react";
import { Lightbulb, Plus, Radar, SearchCheck, Trash2 } from "lucide-react";
import {
  loadCustomerInsights,
  loadOpportunities,
  loadRuns,
  saveOpportunities,
} from "../lib/researchStore";

const card = "rounded-2xl border border-[#ecdcc8] bg-white/85 p-5 shadow-sm backdrop-blur-sm sm:p-6";
const FIELD =
  "w-full rounded-xl border border-[#ddc9ae] bg-[#fdfaf3] px-3.5 py-2.5 text-sm text-[#241a12] placeholder-[#9b8a76] focus:border-[#67132b] focus:outline-none";
const LABEL = "mb-1.5 block text-sm font-bold text-[#241a12]";

const STATUS_STYLES = {
  saved: "bg-sky-100 text-sky-800",
  investigating: "bg-amber-100 text-amber-800",
  rejected: "bg-rose-100 text-rose-800",
};

export function OpportunityDiscoveryPage() {
  const [rows, setRows] = useState(() => loadOpportunities());
  const [form, setForm] = useState({ title: "", why: "", evidence: "", uncertainty: "" });
  const [notice, setNotice] = useState("");

  const persist = (next) => {
    setRows(next);
    saveOpportunities(next);
  };

  const approvedRuns = loadRuns().filter((r) => r.status === "approved" || r.status === "edited");
  const insights = loadCustomerInsights();
  const topThemes = insights[0]?.themes?.slice(0, 5) || [];

  const suggestFromInsights = () => {
    const suggestions = [];
    for (const t of topThemes) {
      suggestions.push({
        id: `sug-${t.word}-${Date.now()}`,
        title: `Solve the "${t.word}" problem properly`,
        why: `Customers mention "${t.word}" ${t.mentions} time(s) in your saved feedback — a recurring, unsolved pain point.`,
        evidence: insights[0]?.examples?.find((e) => e.toLowerCase().includes(t.word)) || "Saved customer analysis theme.",
        uncertainty: "Frequency in your sample ≠ market size. Interview 5 customers before building.",
        status: "saved",
        notes: "",
        createdAt: new Date().toISOString(),
        source: "Customer Insights",
      });
    }
    for (const run of approvedRuns.slice(0, 3)) {
      suggestions.push({
        id: `sug-run-${run.id}`,
        title: `Follow up: ${String(run.output || "").split("\n")[0]?.slice(0, 60) || "approved finding"}`,
        why: "Derived from a finding you approved in AI Studio / Research Agent.",
        evidence: String(run.output || "").slice(0, 240),
        uncertainty: "Validate with target customers before investing.",
        status: "saved",
        notes: "",
        createdAt: new Date().toISOString(),
        source: "Approved AI findings",
      });
    }
    if (!suggestions.length) {
      setNotice("Nothing to suggest yet — approve an AI Studio draft or analyse customer feedback first.");
      return;
    }
    persist([...suggestions, ...rows]);
    setNotice(`${suggestions.length} suggestion(s) added below. Review each one — suggestions are hypotheses, not guarantees.`);
  };

  const handleAdd = (e) => {
    e.preventDefault();
    persist([
      {
        id: `${Date.now()}`,
        title: form.title.trim(),
        why: form.why.trim(),
        evidence: form.evidence.trim(),
        uncertainty: form.uncertainty.trim(),
        status: "saved",
        notes: "",
        createdAt: new Date().toISOString(),
        source: "Manual",
      },
      ...rows,
    ]);
    setForm({ title: "", why: "", evidence: "", uncertainty: "" });
  };

  const setStatus = (id, status) =>
    persist(rows.map((r) => (r.id === id ? { ...r, status } : r)));
  const setNotes = (id, notes) =>
    persist(rows.map((r) => (r.id === id ? { ...r, notes } : r)));

  return (
    <div className="space-y-6 text-[#241a12]">
      <div>
        <h1 className="font-display-serif flex items-center gap-3 text-3xl font-bold tracking-tight text-[#5c1126] sm:text-4xl">
          <Lightbulb className="h-8 w-8" />
          Opportunity Discovery
        </h1>
        <p className="mt-2 max-w-2xl text-[15px] text-[#6b5844]">
          Market gaps and business opportunities combined from your market research,
          competitor analysis and customer insights — each with evidence and its uncertainty.
          AI suggestions here are hypotheses, never guarantees.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className={card}>
          <p className="text-xs font-bold uppercase tracking-wide text-[#8a6f52]">Approved findings</p>
          <p className="font-display-serif mt-1 text-3xl font-bold text-[#5c1126]">{approvedRuns.length}</p>
        </div>
        <div className={card}>
          <p className="text-xs font-bold uppercase tracking-wide text-[#8a6f52]">Customer problem themes</p>
          <p className="font-display-serif mt-1 text-3xl font-bold text-[#5c1126]">{topThemes.length}</p>
        </div>
        <div className={card}>
          <p className="text-xs font-bold uppercase tracking-wide text-[#8a6f52]">Opportunities saved</p>
          <p className="font-display-serif mt-1 text-3xl font-bold text-[#5c1126]">
            {rows.filter((r) => r.status !== "rejected").length}
          </p>
        </div>
      </div>

      <section className={card}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display-serif flex items-center gap-2 text-xl font-bold text-[#5c1126]">
            <SearchCheck className="h-5 w-5" /> Suggest from my data
          </h2>
          <button
            type="button"
            onClick={suggestFromInsights}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#67132b] px-4 py-2 text-xs font-bold text-white hover:bg-[#7d1a36]"
          >
            <Radar className="h-3.5 w-3.5" /> Suggest opportunities
          </button>
        </div>
        {notice && <p role="status" className="mt-3 text-sm font-medium text-[#67132b]">{notice}</p>}
      </section>

      <section className={card}>
        <h2 className="font-display-serif text-xl font-bold text-[#5c1126]">Add an opportunity manually</h2>
        <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={handleAdd}>
          <div>
            <label htmlFor="opp-title" className={LABEL}>Opportunity title *</label>
            <input id="opp-title" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. One-click invoice reminders for freelancers" className={FIELD} />
          </div>
          <div>
            <label htmlFor="opp-why" className={LABEL}>Why now / why this gap *</label>
            <input id="opp-why" required value={form.why} onChange={(e) => setForm({ ...form, why: e.target.value })} placeholder="The underserved group and the gap…" className={FIELD} />
          </div>
          <div>
            <label htmlFor="opp-evidence" className={LABEL}>Supporting evidence</label>
            <input id="opp-evidence" value={form.evidence} onChange={(e) => setForm({ ...form, evidence: e.target.value })} placeholder="Quote, source URL, or finding this builds on" className={FIELD} />
          </div>
          <div>
            <label htmlFor="opp-uncertainty" className={LABEL}>Uncertainty / missing info</label>
            <input id="opp-uncertainty" value={form.uncertainty} onChange={(e) => setForm({ ...form, uncertainty: e.target.value })} placeholder="What you still don't know…" className={FIELD} />
          </div>
          <button type="submit" className="inline-flex w-fit items-center gap-1.5 rounded-full bg-[#67132b] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#7d1a36]">
            <Plus className="h-4 w-4" /> Save opportunity
          </button>
        </form>
      </section>

      <section className={card}>
        <h2 className="font-display-serif text-xl font-bold text-[#5c1126]">Opportunities</h2>
        {rows.length === 0 ? (
          <p className="mt-3 text-sm text-[#6b5844]">
            No opportunities yet. Use “Suggest from my data” or add one manually above.
          </p>
        ) : (
          <ul className="mt-4 space-y-4">
            {rows.map((opp) => (
              <li key={opp.id} className="rounded-2xl border border-[#ecdcc8] bg-[#fdfaf3] p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-[#241a12]">{opp.title}</span>
                  <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold capitalize ${STATUS_STYLES[opp.status] || STATUS_STYLES.saved}`}>
                    {opp.status}
                  </span>
                  <span className="rounded-full bg-[#f3e2d3] px-2.5 py-0.5 text-[11px] font-semibold text-[#6b5844]">
                    {opp.source || "Manual"}
                  </span>
                  <button
                    type="button"
                    aria-label="Remove opportunity"
                    onClick={() => persist(rows.filter((r) => r.id !== opp.id))}
                    className="ml-auto rounded-full border border-rose-200 bg-rose-50 p-1.5 text-rose-600 hover:bg-rose-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <p className="mt-2 text-sm text-[#4a3b2c]">{opp.why}</p>
                {opp.evidence && <p className="mt-1.5 text-xs text-[#6b5844]"><span className="font-bold">Evidence:</span> {opp.evidence}</p>}
                {opp.uncertainty && <p className="mt-1 text-xs text-amber-700"><span className="font-bold">Uncertainty:</span> {opp.uncertainty}</p>}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => setStatus(opp.id, "saved")} className="rounded-full border border-[#ddc9ae] bg-white px-3 py-1.5 text-xs font-bold text-[#3d2c1c] hover:border-[#67132b]">Save</button>
                  <button type="button" onClick={() => setStatus(opp.id, "investigating")} className="rounded-full bg-[#67132b] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#7d1a36]">Investigate</button>
                  <button type="button" onClick={() => setStatus(opp.id, "rejected")} className="rounded-full border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100">Reject</button>
                  <input
                    aria-label="Opportunity notes"
                    placeholder="Your notes…"
                    value={opp.notes || ""}
                    onChange={(e) => setNotes(opp.id, e.target.value)}
                    className="min-w-48 flex-1 rounded-full border border-[#ddc9ae] bg-white px-3.5 py-1.5 text-xs text-[#241a12] placeholder-[#9b8a76] focus:border-[#67132b] focus:outline-none"
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
