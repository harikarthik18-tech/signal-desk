import React, { useState } from "react";
import { AlertTriangle, Lightbulb, Plus, Radar, Trash2 } from "lucide-react";
import { EmptyState } from "../components/StateViews";
import { CardHeader, Notice, PageHeader, StatusBadge } from "../components/ui";
import {
  loadCustomerInsights,
  loadOpportunities,
  loadRuns,
  saveOpportunities,
} from "../lib/researchStore";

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
    <div className="page">
      <PageHeader
        title="Opportunity Discovery"
        description="Press Suggest and the agent turns your approved findings and customer feedback into opportunities, each with its evidence and what is still unknown. You decide which to keep."
        actions={
          <button type="button" onClick={suggestFromInsights} className="btn btn-primary">
            <Radar aria-hidden="true" /> Suggest opportunities
          </button>
        }
      />

      {notice && <Notice>{notice}</Notice>}

      <section aria-label="Summary" className="card overflow-hidden">
        <dl className="grid grid-cols-1 gap-px bg-line sm:grid-cols-3">
          {[
            { label: "Approved findings", value: approvedRuns.length },
            { label: "Customer problem themes", value: topThemes.length },
            { label: "Opportunities saved", value: rows.filter((r) => r.status !== "rejected").length },
          ].map((s) => (
            <div key={s.label} className="bg-surface p-4">
              <dt className="text-sm text-fg-muted">{s.label}</dt>
              <dd className="mt-1 text-2xl font-semibold tabular-nums text-fg">{s.value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <details className="card">
        <summary className="card-header cursor-pointer text-sm font-medium text-fg">
          Add your own opportunity
        </summary>
        <form onSubmit={handleAdd}>
          <div className="card-body grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="opp-title" className="field-label">Opportunity title *</label>
              <input id="opp-title" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. One-click invoice reminders for freelancers" className="input" />
            </div>
            <div>
              <label htmlFor="opp-why" className="field-label">Why now / why this gap</label>
              <input id="opp-why" value={form.why} onChange={(e) => setForm({ ...form, why: e.target.value })} placeholder="The underserved group and the gap…" className="input" />
            </div>
            <div>
              <label htmlFor="opp-evidence" className="field-label">Supporting evidence</label>
              <input id="opp-evidence" value={form.evidence} onChange={(e) => setForm({ ...form, evidence: e.target.value })} placeholder="Quote, source URL, or finding this builds on" className="input" />
            </div>
            <div>
              <label htmlFor="opp-uncertainty" className="field-label">Uncertainty / missing info</label>
              <input id="opp-uncertainty" value={form.uncertainty} onChange={(e) => setForm({ ...form, uncertainty: e.target.value })} placeholder="What you still don't know…" className="input" />
            </div>
          </div>
          <div className="card-footer">
            <button type="submit" className="btn btn-secondary">
              <Plus aria-hidden="true" /> Save opportunity
            </button>
          </div>
        </form>
      </details>

      <section className="card overflow-hidden">
        <CardHeader title="Opportunities" />
        {rows.length === 0 ? (
          <div className="card-body">
            <EmptyState
              icon={Lightbulb}
              title="No opportunities yet"
              description="Use “Suggest opportunities” or add one manually above."
            />
          </div>
        ) : (
          <ul className="list">
            {rows.map((opp) => (
              <li key={opp.id} className="list-row space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-fg">{opp.title}</span>
                  <StatusBadge status={opp.status || "saved"} label={opp.status || "saved"} />
                  <span className="badge badge-outline">{opp.source || "Manual"}</span>
                  <button
                    type="button"
                    aria-label="Remove opportunity"
                    title="Remove"
                    onClick={() => persist(rows.filter((r) => r.id !== opp.id))}
                    className="btn btn-ghost btn-sm btn-icon ml-auto hover:text-danger"
                  >
                    <Trash2 />
                  </button>
                </div>
                <p className="text-sm text-fg-muted">{opp.why}</p>
                {opp.evidence && (
                  <p className="text-xs text-fg-muted">
                    <span className="font-medium text-fg">Evidence:</span> {opp.evidence}
                  </p>
                )}
                {opp.uncertainty && (
                  <p className="flex items-start gap-1.5 text-xs text-warning">
                    <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      <span className="font-medium">Uncertainty:</span> {opp.uncertainty}
                    </span>
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button type="button" onClick={() => setStatus(opp.id, "saved")} className="btn btn-secondary btn-sm">Save</button>
                  <button type="button" onClick={() => setStatus(opp.id, "investigating")} className="btn btn-secondary btn-sm">Investigate</button>
                  <button type="button" onClick={() => setStatus(opp.id, "rejected")} className="btn btn-danger btn-sm">Reject</button>
                  <input
                    aria-label="Opportunity notes"
                    placeholder="Your notes…"
                    value={opp.notes || ""}
                    onChange={(e) => setNotes(opp.id, e.target.value)}
                    className="input input-sm min-w-48 flex-1"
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
