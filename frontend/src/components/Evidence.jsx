import React, { useContext, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, ExternalLink, Link2, Sparkles, X } from "lucide-react";
import { extractErrorMessage, getRunSource } from "../api/client";
import { ProjectContext } from "../context/ProjectContext";
import { RunContext } from "../context/RunContext";

const EVIDENCE = {
  verified: { icon: CheckCircle2, label: "Verified", cls: "border-success-line bg-success-bg text-success", tip: "The quote was found word for word in the page we read." },
  unverified: { icon: AlertTriangle, label: "Unverified", cls: "border-warning-line bg-warning-bg text-warning", tip: "We could not find this quote in the page text. Check it before relying on it." },
  source_only: { icon: Link2, label: "Source only", cls: "border-line bg-subtle text-fg-muted", tip: "Cited without a quote." },
};

export function EvidenceBadge({ status }) {
  const e = EVIDENCE[status] || EVIDENCE.unverified;
  const Icon = e.icon;
  return (
    <span title={e.tip} className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${e.cls}`}>
      <Icon className="h-3 w-3" aria-hidden="true" />
      {e.label}
    </span>
  );
}

export function SourceChip({ source, onOpen }) {
  if (!source) return <span className="text-xs text-fg-subtle">No source</span>;
  let host = "";
  try {
    host = new URL(source.url).hostname.replace(/^www\./, "");
  } catch {
    host = source.url;
  }
  return (
    <button
      type="button"
      onClick={() => onOpen(source.ref)}
      aria-label={`Open source ${source.ref}: ${source.title}`}
      className="inline-flex max-w-full cursor-pointer items-center gap-1 rounded-md border border-line bg-surface px-1.5 py-0.5 text-xs text-fg-muted hover:bg-subtle hover:text-fg"
    >
      <span className="font-semibold text-fg">[{source.ref}]</span>
      <span className="truncate">{host}</span>
    </button>
  );
}

const CONF_LABEL = { high: "High", medium: "Medium", low: "Low" };

export function ConfidenceLine({ meta }) {
  if (!meta || meta.status !== "done") return null;
  return (
    <p className="text-sm text-fg-muted">
      <span className="font-medium text-fg">Confidence: {CONF_LABEL[meta.confidence] || "Low"}</span>
      {" · "}
      {meta.verified ?? 0} of {meta.count ?? 0} findings verified · {meta.sources ?? 0} source{meta.sources === 1 ? "" : "s"}
      {meta.note ? ` · ${meta.note}` : ""}
    </p>
  );
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Split text around the quote (whitespace/case tolerant) so it can be highlighted. */
export function splitOnQuote(text, quote) {
  if (!text || !quote || quote.trim().length < 8) return null;
  const words = quote.replace(/[“”"‘’']/g, " ").trim().split(/\s+/).filter(Boolean).map(escapeRegExp);
  if (!words.length) return null;
  const re = new RegExp(words.join("[\\s\\S]{0,3}?\\s*"), "i");
  const m = re.exec(text);
  if (!m) return null;
  return [text.slice(0, m.index), m[0], text.slice(m.index + m[0].length)];
}

const FOOTER_MARKER_RE =
  /^(?:©\s*\d{4}.*|.*all rights reserved\.?|privacy policy|terms of (?:service|use)|cookie(?:s| policy)?|help center|customer support|contact(?: us| information| sales| support| finance)?|stay connected|connect with us.*|follow us|quick links|join our mailing list|keep up with.*|request a demo.*|last updated:.*|subscribe(?:\s+to\s+our\s+newsletter.*|\s+now)?|newsletter|learn more\s*→?|instagram|youtube|linkedin|twitter|facebook|tiktok|x)$/i;
const FOOTER_MENU_RE =
  /^(?:features|resources|careers|pricing|blog|about(?: us)?|mentorship|events|networking|clubs\s*&\s*communities|career opportunities|campus ambassadors|←?\s*all blog posts|sign in|log in|get started|[\w.+-]+@[\w-]+\.[\w.-]+|\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}|\d{2,5}\s+[A-Za-z0-9.\s]+,\s*[A-Za-z]{2}\s+\d{5}.*|\d{2,5}\s+[A-Za-z0-9.\s#]+,\s*[A-Za-z]+\s+[A-Z]\d[A-Z]\s*\d[A-Z]\d.*)$/i;

/** Strip trailing footer/subscribe/contact boilerplate so users get clean text + a direct Visit link. */
export function cleanSourceText(text) {
  if (!text) return "";
  const lines = text.split(/\r?\n/);
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  if (lines.length < 4) return text;
  let cut = lines.length;
  let markers = 0;
  for (let i = lines.length - 1; i >= Math.max(0, lines.length - 45); i -= 1) {
    const s = lines[i].trim();
    if (!s) {
      cut = i;
      continue;
    }
    if (s.length > 100) break;
    if (FOOTER_MARKER_RE.test(s)) {
      markers += 1;
      cut = i;
      continue;
    }
    if (FOOTER_MENU_RE.test(s) || (markers >= 1 && s.split(/\s+/).length <= 5 && !/[.!?]$/.test(s))) {
      cut = i;
      continue;
    }
    break;
  }
  if (markers >= 2 && cut > 0 && lines.slice(0, cut).join("\n").trim()) {
    return lines.slice(0, cut).join("\n").trimEnd();
  }
  return text;
}

const STOPWORDS = new Set([
  "about", "after", "also", "been", "between", "build", "building", "business", "company",
  "could", "during", "every", "first", "found", "from", "have", "here", "into", "just",
  "like", "many", "more", "most", "much", "need", "only", "other", "over", "platform",
  "product", "project", "really", "research", "same", "should", "some", "startup", "still",
  "such", "than", "that", "their", "them", "then", "there", "these", "they", "this", "those",
  "through", "untitled", "used", "using", "very", "want", "well", "were", "what", "when",
  "where", "which", "while", "with", "without", "would", "your",
]);

function extractProjectKeywords(projectName, run, relatedFindings) {
  const bag = [];
  if (projectName && !/untitled project/i.test(projectName)) bag.push(projectName);
  for (const f of relatedFindings || []) {
    bag.push(f.edited_text || f.claim || "");
    if (f.detail?.name) bag.push(f.detail.name);
    if (f.detail?.positioning) bag.push(f.detail.positioning);
  }
  for (const q of run?.plan?.questions || []) bag.push(q.text || "");
  for (const c of run?.plan?.competitors || []) bag.push(c.name || "");

  const counts = new Map();
  for (const phrase of bag) {
    for (const raw of phrase.toLowerCase().match(/[a-z0-9]{4,}/g) || []) {
      if (STOPWORDS.has(raw)) continue;
      counts.set(raw, (counts.get(raw) || 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 14)
    .map(([w]) => w);
}

function isRelevantSentence(sentence, keywords) {
  const s = sentence.trim();
  if (s.length < 35 || s.length > 420 || !keywords.length) return false;
  const lower = s.toLowerCase();
  let hits = 0;
  for (const kw of keywords) {
    if (lower.includes(kw)) {
      hits += 1;
      if (hits >= 2) return true;
    }
  }
  return false;
}

const URL_OR_EMAIL_RE = /(https?:\/\/[^\s<>()]+|[\w.+-]+@[\w-]+\.[\w.-]{2,})/g;

function LinkifiedText({ text }) {
  if (!text) return null;
  const tokens = text.split(URL_OR_EMAIL_RE);
  return tokens.map((part, idx) => {
    if (!part) return null;
    if (/^https?:\/\//i.test(part)) {
      return (
        <a key={idx} href={part} target="_blank" rel="noopener noreferrer" className="link underline">
          {part}
        </a>
      );
    }
    if (/^[\w.+-]+@[\w-]+\.[\w.-]{2,}$/.test(part)) {
      return (
        <a key={idx} href={`mailto:${part}`} className="link underline">
          {part}
        </a>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function RelevantHighlightedText({ text, keywords }) {
  if (!text) return null;
  if (!keywords.length) return <LinkifiedText text={text} />;
  const sentences = text.split(/(?<=[.!?])\s+(?=[A-Z0-9"“])/);
  return sentences.map((chunk, idx) => {
    const prefix = idx > 0 ? " " : "";
    if (isRelevantSentence(chunk, keywords)) {
      return (
        <React.Fragment key={idx}>
          {prefix}
          <mark className="rounded bg-success-bg px-1 py-0.5 text-fg ring-1 ring-success-line">
            <LinkifiedText text={chunk} />
          </mark>
        </React.Fragment>
      );
    }
    return (
      <React.Fragment key={idx}>
        {prefix}
        <LinkifiedText text={chunk} />
      </React.Fragment>
    );
  });
}

const SECTION_SHORT = {
  market: "Market",
  competitors: "Competitors",
  customers: "Customers",
  opportunities: "Opportunities",
  risks: "Risks",
};

/** Centered modal with the source text; highlights quotes and points related to your project. */
export function SourceDrawer({ runId, refNo, quote, onClose }) {
  const runCtx = useContext(RunContext);
  const projectCtx = useContext(ProjectContext);
  const run = runCtx?.run;
  const projectName = projectCtx?.currentProject?.name;

  const [source, setSource] = useState(null);
  const [error, setError] = useState("");
  const markRef = useRef(null);

  useEffect(() => {
    let alive = true;
    setSource(null);
    setError("");
    getRunSource(runId, refNo)
      .then((s) => alive && setSource(s))
      .catch((err) => alive && setError(extractErrorMessage(err, "Could not open this source.")));
    return () => {
      alive = false;
    };
  }, [runId, refNo]);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const cleanedText = useMemo(() => {
    if (!source?.text) return "";
    const trimmed = cleanSourceText(source.text);
    // Preserve full text only if the quote itself sits inside the trimmed footer.
    if (quote && !splitOnQuote(trimmed, quote) && splitOnQuote(source.text, quote)) {
      return source.text;
    }
    return trimmed;
  }, [source, quote]);

  const relatedFindings = useMemo(() => {
    const rows = (run?.findings || []).filter((f) => f.source_ref === refNo && f.decision !== "dropped");
    if (!quote) return rows;
    return [...rows].sort((a, b) => ((b.quote === quote ? 1 : 0) - (a.quote === quote ? 1 : 0)));
  }, [run, refNo, quote]);

  const projectKeywords = useMemo(
    () => extractProjectKeywords(projectName, run, relatedFindings),
    [projectName, run, relatedFindings],
  );

  const fallbackRelevantPoints = useMemo(() => {
    if (relatedFindings.length > 0 || !cleanedText || !projectKeywords.length) return [];
    const seen = new Set();
    const out = [];
    for (const s of cleanedText.split(/(?<=[.!?])\s+|\n+/)) {
      const clean = s.trim();
      if (!seen.has(clean) && isRelevantSentence(clean, projectKeywords)) {
        seen.add(clean);
        out.push(clean);
        if (out.length >= 3) break;
      }
    }
    return out;
  }, [relatedFindings.length, cleanedText, projectKeywords]);

  const parts = useMemo(() => splitOnQuote(cleanedText, quote), [cleanedText, quote]);
  useEffect(() => {
    markRef.current?.scrollIntoView?.({ block: "center" });
  }, [parts]);

  const hasSummaryPoints = relatedFindings.length > 0 || fallbackRelevantPoints.length > 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
      <button type="button" aria-label="Close source" className="absolute inset-0 cursor-default bg-black/35 backdrop-blur-[1px]" onClick={onClose} />
      <aside role="dialog" aria-modal="true" aria-label={`Source ${refNo}`} className="relative flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-2xl">
        <header className="flex items-start gap-3 border-b border-line p-4">
          <div className="min-w-0 flex-1">
            <p className="text-xs text-fg-subtle">Source [{refNo}]{source?.kind === "discussion" ? " · discussion" : source?.kind === "connector" ? " · your connector" : ""}</p>
            <h2 className="truncate text-base font-semibold text-fg">{source?.title || "Loading…"}</h2>
            {source?.url && (
              <a href={source.url} target="_blank" rel="noopener noreferrer" className="link inline-flex items-center gap-1 text-xs">
                Open the original <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            )}
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="btn btn-ghost btn-sm btn-icon">
            <X />
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-sm leading-relaxed text-fg">
          {error && <p className="text-danger">{error}</p>}

          {source && hasSummaryPoints && (
            <section aria-label="Important points for your project" className="space-y-2 rounded-lg border border-success-line bg-success-bg/50 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg">
                  <Sparkles className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                  Important &amp; related to {projectName && !/untitled project/i.test(projectName) ? projectName : "your project"}
                </p>
                <div className="flex items-center gap-3 text-[11px] text-fg-muted">
                  {parts && (
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2 w-2 rounded-sm bg-warning-line" aria-hidden="true" /> Exact quote
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-sm bg-success-line" aria-hidden="true" /> Project match
                  </span>
                </div>
              </div>
              <ul className="space-y-1.5 text-xs text-fg">
                {relatedFindings.map((f) => (
                  <li key={f.id} className="flex items-start gap-2">
                    <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-success" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      {SECTION_SHORT[f.section] && (
                        <span className="mr-1.5 font-medium text-fg-muted">[{SECTION_SHORT[f.section]}]</span>
                      )}
                      {f.edited_text || f.claim}
                    </span>
                  </li>
                ))}
                {fallbackRelevantPoints.map((pt, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-success" aria-hidden="true" />
                    <span className="min-w-0 flex-1">{pt}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {source && quote && !parts && (
            <p className="rounded-md border border-warning-line bg-warning-bg p-2 text-xs text-warning">
              The quote “{quote}” does not appear word for word in the text we read.
            </p>
          )}
          {source && !source.fetched && (
            <p className="text-xs text-fg-subtle">We could only read the search snippet for this page.</p>
          )}
          {source && (
            <p className="whitespace-pre-wrap break-words">
              {parts ? (
                <>
                  <RelevantHighlightedText text={parts[0]} keywords={projectKeywords} />
                  <mark ref={markRef} className="rounded bg-warning-bg px-1 py-0.5 font-medium text-fg ring-1 ring-warning-line">
                    {parts[1]}
                  </mark>
                  <RelevantHighlightedText text={parts[2]} keywords={projectKeywords} />
                </>
              ) : (
                <RelevantHighlightedText text={cleanedText || "No text was captured for this source."} keywords={projectKeywords} />
              )}
            </p>
          )}
        </div>
        {source?.url && (
          <footer className="flex items-center justify-between gap-3 border-t border-line bg-subtle/40 px-4 py-3 text-xs">
            <span className="truncate text-fg-muted">{source.url}</span>
            <a
              href={source.url}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-secondary btn-sm inline-flex shrink-0 items-center gap-1.5"
            >
              Visit page <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </footer>
        )}
      </aside>
    </div>
  );
}
