import React, { useEffect, useState } from "react";
import { AlertTriangle, Check, Circle, ListChecks, Loader2, Plus, RotateCcw, X } from "lucide-react";
import { ACTIVE, SECTIONS } from "../context/RunContext";

export const SECTION_LABEL = {
  market: "Market",
  competitors: "Competitors",
  customers: "Customer Insights",
  opportunities: "Opportunities",
  risks: "Risks",
};

export function sectionDotClass(section) {
  if (section === "risks") return "bg-red-500";
  if (section === "opportunities") return "bg-yellow-400";
  return "bg-success";
}

const STAGES = [
  ["context", "Reading what I know"],
  ["plan", "Planning the research"],
  ["research", "Searching and reading sources"],
  ["analyze", "Analyzing five sections"],
  ["verify", "Checking every quote"],
  ["critique", "Playing devil's advocate"],
];

function seconds(ms) {
  if (!ms && ms !== 0) return "";
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

function duration(ms) {
  if (!ms) return "";
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
}

function StageIcon({ status }) {
  if (status === "done") return <Check className="h-4 w-4 text-success" aria-label="done" />;
  if (status === "running") return <Loader2 className="h-4 w-4 animate-spin text-fg-muted" aria-label="running" />;
  if (status === "failed") return <AlertTriangle className="h-4 w-4 text-warning" aria-label="failed" />;
  return <Circle className="h-3.5 w-3.5 text-fg-subtle" aria-label="waiting" />;
}

function stageInfo(name, meta) {
  const i = meta?.info || {};
  if (name === "context" && meta?.status === "done") {
    const bits = [];
    if (i.memories) bits.push(`${i.memories} Knowledge Hub note${i.memories === 1 ? "" : "s"}`);
    if (i.documents) bits.push(`${i.documents} connected document${i.documents === 1 ? "" : "s"}`);
    return bits.join(" · ") || "Your profile";
  }
  if (name === "plan" && meta?.status === "done") return `${i.questions || 0} questions · ${i.competitors || 0} competitors${i.source === "template" ? " · template plan" : ""}`;
  if (name === "research" && meta?.status === "done") return `${i.sources || 0} sources · ${i.pages_read || 0} pages read${i.discussions ? ` · ${i.discussions} discussions` : ""}`;
  if (name === "verify" && meta?.status === "done") return `${i.verified || 0} verified · ${i.unverified || 0} unverified`;
  if (name === "critique" && meta?.status === "done" && i.source === "template") return "AI unavailable, generic questions";
  return "";
}

/** Compact live list of the six stages, plus a chip per section. */
export function RunProgress({ run, onOpenSection, onRetry, readOnly }) {
  if (!run) return null;
  const stages = run.stages || {};
  const sections = run.sections || {};
  const active = ACTIVE.includes(run.status);
  const findings = run.findings || [];
  const verified = findings.filter((f) => f.verified === "verified").length;
  const total = run.timings?.total?.ms;

  return (
    <section className="card overflow-hidden" aria-label="Analysis progress">
      <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
        <p className="text-sm font-medium text-fg">{run.title}</p>
        <span className="text-xs text-fg-muted">
          {active
            ? "Working… you can keep chatting"
            : run.status === "awaiting_plan"
              ? "Waiting for you to check the plan"
              : run.status === "failed"
                ? "Could not finish"
                : `Done${total ? ` in ${duration(total)}` : ""} · ${findings.length} findings · ${verified} verified`}
        </span>
      </div>
      <ol className="space-y-1.5 px-4 py-3">
        {STAGES.map(([name, label]) => {
          const meta = stages[name];
          const info = stageInfo(name, meta);
          return (
            <li key={name} className="flex items-center gap-2.5 text-sm">
              <StageIcon status={meta?.status} />
              <span className={meta?.status ? "text-fg" : "text-fg-subtle"}>{label}</span>
              {info && <span className="truncate text-xs text-fg-subtle">· {info}</span>}
              {meta?.status === "done" && meta.ms != null && <span className="ml-auto shrink-0 text-xs text-fg-subtle">{seconds(meta.ms)}</span>}
              {meta?.status === "failed" && (
                <span className="ml-auto flex shrink-0 items-center gap-2 text-xs text-warning">
                  {meta.error || "Failed"}
                  {!readOnly && !active && (name === "research" || name === "analyze") && (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => onRetry({ start: name })}>
                      <RotateCcw aria-hidden="true" /> Retry
                    </button>
                  )}
                </span>
              )}
            </li>
          );
        })}
      </ol>
      {(stages.analyze || active) && (
        <div className="flex flex-wrap gap-1.5 border-t border-line px-4 py-3">
          {SECTIONS.map((s) => {
            const meta = sections[s] || {};
            const busy = ["queued", "running", "analyzed"].includes(meta.status) && active;
            const bad = ["unavailable", "failed"].includes(meta.status);
            return (
              <button key={s} type="button" onClick={() => onOpenSection(s)} className="btn btn-secondary btn-sm" aria-label={`Open ${SECTION_LABEL[s]}`}>
                {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : bad ? <AlertTriangle className="text-warning" aria-hidden="true" /> : null}
                {SECTION_LABEL[s]}
                {meta.status === "done" && (meta.count ?? 0) > 0 && (
                  <span
                    aria-hidden="true"
                    className={`h-1.5 w-1.5 rounded-full ${sectionDotClass(s)}`}
                  />
                )}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

const blankPlan = (plan) => ({
  questions: (plan?.questions || []).map((q) => ({ ...q })),
  competitors: (plan?.competitors || []).map((c) => ({ ...c })),
});

/** The research plan: edit questions, add or remove competitors, then (re-)run. */
export function PlanCard({ run, readOnly, onSave }) {
  const [draft, setDraft] = useState(() => blankPlan(run?.plan));
  const [newComp, setNewComp] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(run?.status === "awaiting_plan");
  const awaiting = run?.status === "awaiting_plan";
  const active = ACTIVE.includes(run?.status);

  useEffect(() => {
    setDraft(blankPlan(run?.plan));
    if (run?.status === "awaiting_plan") setOpen(true);
  }, [run?.plan, run?.status]);

  if (!run?.plan) return null;
  const dirty = JSON.stringify(draft) !== JSON.stringify(blankPlan(run.plan));
  const canEdit = !readOnly && !active;

  const addCompetitor = () => {
    const name = newComp.trim();
    if (!name || draft.competitors.length >= 6 || draft.competitors.some((c) => c.name.toLowerCase() === name.toLowerCase())) return;
    setDraft((d) => ({ ...d, competitors: [...d.competitors, { name, url: "" }] }));
    setNewComp("");
  };

  const submit = async () => {
    setBusy(true);
    try {
      await onSave({ questions: draft.questions.filter((q) => q.text.trim()), competitors: draft.competitors, rerun: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card overflow-hidden" aria-label="Research plan">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full cursor-pointer items-center gap-2 px-4 py-3 text-left"
      >
        <ListChecks className="h-4 w-4 text-fg-muted" aria-hidden="true" />
        <span className="flex-1 text-sm font-medium text-fg">
          Research plan · {run.plan.questions?.length || 0} questions · {run.plan.competitors?.length || 0} competitors
        </span>
        <span className="text-xs text-fg-subtle">{open ? "Hide" : canEdit ? "View or edit" : "View"}</span>
      </button>
      {open && (
        <div className="space-y-4 border-t border-line px-4 py-3">
          {awaiting && <p className="text-sm text-fg-muted">Nothing has been searched yet. Adjust anything, then run it.</p>}
          <div className="space-y-2">
            <p className="field-label">Questions</p>
            {draft.questions.map((q, i) => (
              <div key={i} className="flex items-center gap-2">
                <input
                  className="input input-sm flex-1"
                  aria-label={`Question ${i + 1}`}
                  value={q.text}
                  disabled={!canEdit}
                  onChange={(e) => setDraft((d) => ({ ...d, questions: d.questions.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) }))}
                />
                {canEdit && (
                  <button type="button" aria-label={`Remove question ${i + 1}`} className="btn btn-ghost btn-sm btn-icon" onClick={() => setDraft((d) => ({ ...d, questions: d.questions.filter((_, j) => j !== i) }))}>
                    <X />
                  </button>
                )}
              </div>
            ))}
            {canEdit && draft.questions.length < 6 && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDraft((d) => ({ ...d, questions: [...d.questions, { text: "", section: "market" }] }))}>
                <Plus aria-hidden="true" /> Add a question
              </button>
            )}
          </div>
          <div className="space-y-2">
            <p className="field-label">Competitors to check</p>
            <div className="flex flex-wrap gap-1.5">
              {draft.competitors.map((c) => (
                <span key={c.name} className="badge badge-outline gap-1">
                  {c.name}
                  {canEdit && (
                    <button type="button" aria-label={`Remove ${c.name}`} className="cursor-pointer" onClick={() => setDraft((d) => ({ ...d, competitors: d.competitors.filter((x) => x.name !== c.name) }))}>
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </span>
              ))}
              {draft.competitors.length === 0 && <span className="text-xs text-fg-subtle">None yet. I'll find them.</span>}
            </div>
            {canEdit && draft.competitors.length < 6 && (
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  addCompetitor();
                }}
              >
                <input className="input input-sm flex-1" aria-label="Add a competitor" placeholder="Add a competitor, e.g. Otter.ai" value={newComp} onChange={(e) => setNewComp(e.target.value)} />
                <button type="submit" className="btn btn-secondary btn-sm" disabled={!newComp.trim()}>
                  Add
                </button>
              </form>
            )}
          </div>
          {canEdit && (awaiting || dirty) && (
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={submit}>
                {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
                {awaiting ? "Run with this plan" : "Save and re-run research"}
              </button>
              {dirty && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDraft(blankPlan(run.plan))}>
                  Undo changes
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
