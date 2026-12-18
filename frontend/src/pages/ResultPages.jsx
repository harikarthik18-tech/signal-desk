import React, { useState } from "react";
import { BookmarkPlus, Check, Loader2, Play, RotateCcw } from "lucide-react";
import { ConfidenceLine, EvidenceBadge, SourceChip, SourceDrawer } from "../components/Evidence";
import { CustomerInsightsView } from "../components/CustomerInsightsView";
import { SECTION_LABEL, sectionDotClass } from "../components/RunProgress";
import { EmptyState, ErrorBanner, LoadingState } from "../components/StateViews";
import { CardHeader, Notice, PageHeader } from "../components/ui";
import { useProjects } from "../context/ProjectContext";
import { ACTIVE, SECTIONS, useRun } from "../context/RunContext";
import { VIEW_COPY } from "./PlaceholderView";

function useDrawer() {
  const [open, setOpen] = useState(null); // {ref, quote}
  return [open, setOpen];
}

function NoRun({ view, onStart, readOnly }) {
  const copy = VIEW_COPY[view] || {};
  return (
    <div className="mx-auto w-full max-w-[820px] space-y-6">
      <PageHeader title={copy.title} description={copy.description} />
      <EmptyState
        title="No analysis yet"
        description="One click researches the market, competitors, customers, opportunities and risks, with sources you can check."
        action={
          !readOnly && (
            <button type="button" className="btn btn-primary btn-sm" onClick={onStart}>
              <Play aria-hidden="true" /> Run the analysis
            </button>
          )
        }
      />
    </div>
  );
}

function FindingCard({ finding, source, onOpenSource, boxed = false }) {
  const d = finding.detail || {};
  const extras = Object.entries(d).filter(([k]) => !["name", "url"].includes(k));
  return (
    <li
      className={
        boxed
          ? "card flex flex-col gap-2.5 rounded-xl border border-line-strong bg-surface p-4 shadow-xs"
          : "list-row flex-col items-stretch gap-2"
      }
    >
      <div className="flex flex-wrap items-start gap-2">
        {boxed && (
          <span
            aria-hidden="true"
            className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${sectionDotClass(finding.section)}`}
          />
        )}
        <p className="min-w-0 flex-1 text-sm font-medium text-fg">{finding.edited_text || finding.claim}</p>
        <EvidenceBadge status={finding.verified} />
      </div>
      {finding.quote && (
        <blockquote className="border-l-2 border-line-strong pl-3 text-sm italic text-fg-muted">“{finding.quote}”</blockquote>
      )}
      {extras.length > 0 && (
        <dl className="grid gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
          {extras.map(([k, v]) => (
            <div key={k} className="flex min-w-0 gap-1.5">
              <dt className="shrink-0 font-medium text-fg-subtle">{k.replace(/_/g, " ")}:</dt>
              <dd className="min-w-0 flex-1 break-words text-fg">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="flex flex-wrap items-center gap-2 text-xs text-fg-subtle">
        <SourceChip source={source} onOpen={(ref) => onOpenSource({ ref, quote: finding.quote })} />
        <span>Model confidence: {finding.confidence}</span>
      </div>
    </li>
  );
}

function CompetitorCard({ finding, source, onOpenSource }) {
  const d = finding.detail || {};
  return (
    <li className="card flex min-w-0 flex-col gap-2 p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-start gap-2">
          <span
            aria-hidden="true"
            className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${sectionDotClass(finding.section)}`}
          />
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-sm font-semibold text-fg">{d.name || "Competitor"}</h3>
            {d.url && (
              <a
                href={d.url}
                target="_blank"
                rel="noopener noreferrer"
                title={d.url}
                className="link block max-w-full truncate text-xs"
              >
                {d.url.replace(/^https?:\/\/(www\.)?/, "")}
              </a>
            )}
          </div>
        </div>
        <span className="shrink-0">
          <EvidenceBadge status={finding.verified} />
        </span>
      </div>
      <p className="break-words text-sm text-fg">{finding.edited_text || finding.claim}</p>
      <dl className="space-y-1 text-xs">
        {[
          ["Pricing", d.pricing],
          ["Positioning", d.positioning],
          ["Size", d.size_signal],
          ["For a team like yours", d.relevance],
        ]
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k} className="flex min-w-0 gap-1.5">
              <dt className="shrink-0 text-fg-subtle">{k}:</dt>
              <dd className="min-w-0 flex-1 break-words text-fg">{v}</dd>
            </div>
          ))}
      </dl>
      {finding.quote && (
        <blockquote className="break-words border-l-2 border-line-strong pl-3 text-xs italic text-fg-muted">
          “{finding.quote}”
        </blockquote>
      )}
      <div className="mt-auto pt-1">
        <SourceChip source={source} onOpen={(ref) => onOpenSource({ ref, quote: finding.quote })} />
      </div>
    </li>
  );
}

function SourceList({ sources, onOpenSource }) {
  if (!sources.length) return null;
  return (
    <section className="card overflow-hidden">
      <CardHeader title="Sources" description="Numbered as cited. Open one to see the exact text we read." />
      <ol className="list">
        {sources.map((s) => (
          <li key={s.ref} className="list-row gap-2 text-sm">
            <button type="button" className="link shrink-0 font-semibold" onClick={() => onOpenSource({ ref: s.ref, quote: null })} aria-label={`Read source ${s.ref}`}>
              [{s.ref}]
            </button>
            <span className="min-w-0 flex-1 truncate text-fg">{s.title}</span>
            <span className="shrink-0 text-xs text-fg-subtle">{s.kind === "discussion" ? "discussion" : s.kind === "connector" ? "your connector" : s.fetched ? "page read" : "snippet only"}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function SectionPage({ section, onStart }) {
  const { readOnly } = useProjects();
  const { run, loading, error, rerun } = useRun();
  const [drawer, setDrawer] = useDrawer();
  const [busy, setBusy] = useState(false);
  if (loading) return <LoadingState message="Loading the analysis..." />;
  if (!run) return <NoRun view={section} onStart={onStart} readOnly={readOnly} />;

  const copy = VIEW_COPY[section] || { title: SECTION_LABEL[section] };
  const meta = run.sections?.[section] || {};
  const active = ACTIVE.includes(run.status);
  const findings = (run.findings || []).filter((f) => f.section === section && f.decision !== "dropped");
  const byRef = Object.fromEntries((run.sources || []).map((s) => [s.ref, s]));
  const cited = new Set(findings.map((f) => f.source_ref).filter(Boolean));
  const sources = (run.sources || []).filter((s) => cited.has(s.ref) || ((meta.status === "unavailable" || meta.status === "failed") && s.sections.includes(section)));
  const retry = async () => {
    setBusy(true);
    try {
      await rerun({ start: "analyze", sections: [section] });
    } finally {
      setBusy(false);
    }
  };

  if (section === "customers") {
    return (
      <CustomerInsightsView
        run={run}
        meta={meta}
        findings={findings}
        sources={sources}
        byRef={byRef}
        active={active}
        readOnly={readOnly}
        busy={busy}
        error={error}
        onRetry={retry}
        onOpenSource={setDrawer}
        drawer={drawer}
        onCloseDrawer={() => setDrawer(null)}
      />
    );
  }

  return (
    <div className="mx-auto w-full max-w-[820px] space-y-5">
      <PageHeader title={copy.title} description={copy.description} />
      <ConfidenceLine meta={meta} />
      <ErrorBanner message={error} />
      {active && findings.length === 0 && <LoadingState message={`Working on ${SECTION_LABEL[section]}…`} />}
      {meta.status === "failed" && <ErrorBanner message="This section failed. The others are unaffected." onRetry={readOnly || active ? undefined : retry} />}
      {meta.status === "unavailable" && (
        <Notice tone="warning">
          {meta.note || "AI summary unavailable."} {!readOnly && !active && (
            <button type="button" className="link" onClick={retry} disabled={busy}>
              {busy ? "Retrying…" : "Retry this section"}
            </button>
          )}
        </Notice>
      )}
      {!active && meta.status === "done" && findings.length === 0 && (
        <EmptyState title="Nothing solid found" description="The sources did not support any claim for this section. Add a competitor or question to the plan in Chat and re-run." />
      )}
      {findings.length > 0 &&
        (section === "competitors" ? (
          <ul className="grid gap-3 sm:grid-cols-2">
            {findings.map((f) => (
              <CompetitorCard key={f.id} finding={f} source={byRef[f.source_ref]} onOpenSource={setDrawer} />
            ))}
          </ul>
        ) : section === "market" || section === "risks" || section === "opportunities" ? (
          <ul className="space-y-4">
            {findings.map((f) => (
              <FindingCard key={f.id} finding={f} source={byRef[f.source_ref]} onOpenSource={setDrawer} boxed />
            ))}
          </ul>
        ) : (
          <section className="card overflow-hidden">
            <ul className="list">
              {findings.map((f) => (
                <FindingCard key={f.id} finding={f} source={byRef[f.source_ref]} onOpenSource={setDrawer} />
              ))}
            </ul>
          </section>
        ))}
      {!active && meta.status === "done" && !readOnly && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={retry} disabled={busy}>
          {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <RotateCcw aria-hidden="true" />} Re-analyze this section
        </button>
      )}
      <SourceList sources={sources} onOpenSource={setDrawer} />
      {drawer && <SourceDrawer runId={run.id} refNo={drawer.ref} quote={drawer.quote} onClose={() => setDrawer(null)} />}
    </div>
  );
}

function List({ title, items, empty }) {
  return (
    <section className="card overflow-hidden">
      <CardHeader title={title} />
      {items?.length ? (
        <ul className="list">
          {items.map((t, i) => (
            <li key={i} className="list-row text-sm text-fg">
              {t}
            </li>
          ))}
        </ul>
      ) : (
        <p className="card-body text-sm text-fg-subtle">{empty}</p>
      )}
    </section>
  );
}

function Suggestion({ text, onSave, readOnly }) {
  const [state, setState] = useState("idle");
  return (
    <li className="list-row gap-2 text-sm">
      <span className="min-w-0 flex-1 text-fg">{text}</span>
      {!readOnly &&
        (state === "saved" ? (
          <span className="inline-flex items-center gap-1 text-xs text-success">
            <Check className="h-3.5 w-3.5" aria-hidden="true" /> Saved
          </span>
        ) : (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={state === "saving"}
            onClick={async () => {
              setState("saving");
              try {
                await onSave(text);
                setState("saved");
              } catch {
                setState("idle");
              }
            }}
          >
            <BookmarkPlus aria-hidden="true" /> Save to Knowledge Hub
          </button>
        ))}
    </li>
  );
}

export function OverviewPage({ onNavigate, onStart }) {
  const { readOnly } = useProjects();
  const { run, loading, error, remember } = useRun();
  const [drawer, setDrawer] = useDrawer();
  if (loading) return <LoadingState message="Loading the analysis..." />;
  if (!run) return <NoRun view="overview" onStart={onStart} readOnly={readOnly} />;

  const active = ACTIVE.includes(run.status);
  const findings = (run.findings || []).filter((f) => f.decision !== "dropped");
  const verified = findings.filter((f) => f.verified === "verified").length;
  const read = (run.sources || []).filter((s) => s.fetched).length;
  const byRef = Object.fromEntries((run.sources || []).map((s) => [s.ref, s]));
  const c = run.critique || {};
  const total = run.timings?.total?.ms;

  return (
    <div className="mx-auto w-full max-w-[820px] space-y-5">
      <PageHeader title="Overview" description={c.headline || "The whole analysis on one page. Every claim links to its source."} />
      <ErrorBanner message={error} />
      {active && <LoadingState message="The analysis is still running. Results appear here as sections finish." />}
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["Findings", findings.length],
          ["Verified quotes", verified],
          ["Sources read", read],
          ["Time", total ? `${Math.round(total / 1000)} s` : "–"],
        ].map(([k, v]) => (
          <div key={k} className="card p-3">
            <dt className="text-xs text-fg-subtle">{k}</dt>
            <dd className="text-lg font-semibold text-fg">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="grid gap-3 sm:grid-cols-2">
        {SECTIONS.map((s) => {
          const top = findings.filter((f) => f.section === s).slice(0, 2);
          const meta = run.sections?.[s] || {};
          return (
            <section key={s} className="card flex flex-col p-4">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-fg">
                  <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${sectionDotClass(s)}`} />
                  {SECTION_LABEL[s]}
                </h2>
                <button type="button" className="link text-xs" onClick={() => onNavigate(s)}>
                  See all{meta.count ? ` ${meta.count}` : ""}
                </button>
              </div>
              {top.length ? (
                <ul className="space-y-2">
                  {top.map((f) => (
                    <li key={f.id} className="space-y-1 text-sm text-fg">
                      <p>{f.edited_text || f.claim}</p>
                      <div className="flex flex-wrap items-center gap-2">
                        <EvidenceBadge status={f.verified} />
                        <SourceChip source={byRef[f.source_ref]} onOpen={(ref) => setDrawer({ ref, quote: f.quote })} />
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-fg-subtle">
                  {meta.status === "unavailable" || meta.status === "failed" ? "AI summary unavailable for this section." : active ? "Working…" : "No findings."}
                </p>
              )}
            </section>
          );
        })}
      </div>
      {run.critique && (
        <>
          <List title="Devil's advocate" items={c.devils_advocate} empty="No counter-arguments were generated." />
          <List title="What we could not verify" items={c.unknowns} empty="Nothing flagged." />
          <List title="Questions only you can answer" items={c.questions_for_you} empty="None." />
          {c.memory_suggestions?.length > 0 && (
            <section className="card overflow-hidden">
              <CardHeader title="Worth remembering?" description="Nothing is saved unless you click. Saved notes appear in the Knowledge Hub and improve the next analysis." />
              <ul className="list">
                {c.memory_suggestions.map((t) => (
                  <Suggestion key={t} text={t} readOnly={readOnly} onSave={remember} />
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      <p className="text-xs text-fg-subtle">
        {run.usage?.searches ?? 0} searches · {run.usage?.fetches ?? 0} pages · {run.usage?.calls ?? 0} AI calls · ~{run.usage?.tokens_estimated ?? 0} tokens (estimated) · open-weight models on free tiers
      </p>
      {drawer && <SourceDrawer runId={run.id} refNo={drawer.ref} quote={drawer.quote} onClose={() => setDrawer(null)} />}
    </div>
  );
}
