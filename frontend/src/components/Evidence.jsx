import React, { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, ExternalLink, Link2, X } from "lucide-react";
import { extractErrorMessage, getRunSource } from "../api/client";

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

/** Side panel with the text we read; the finding's quote is highlighted. */
export function SourceDrawer({ runId, refNo, quote, onClose }) {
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

  const parts = useMemo(() => splitOnQuote(source?.text, quote), [source, quote]);
  useEffect(() => {
    markRef.current?.scrollIntoView?.({ block: "center" });
  }, [parts]);

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button type="button" aria-label="Close source" className="absolute inset-0 cursor-default bg-black/20" onClick={onClose} />
      <aside role="dialog" aria-modal="true" aria-label={`Source ${refNo}`} className="relative flex h-full w-full max-w-xl flex-col border-l border-line bg-surface shadow-xl">
        <header className="flex items-start gap-3 border-b border-line p-4">
          <div className="min-w-0 flex-1">
            <p className="text-xs text-fg-subtle">Source [{refNo}]{source?.kind === "discussion" ? " · discussion" : source?.kind === "connector" ? " · your connector" : ""}</p>
            <h2 className="truncate text-sm font-semibold text-fg">{source?.title || "Loading…"}</h2>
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
        <div className="flex-1 overflow-y-auto p-4 text-sm leading-relaxed text-fg">
          {error && <p className="text-danger">{error}</p>}
          {source && quote && !parts && (
            <p className="mb-3 rounded-md border border-warning-line bg-warning-bg p-2 text-xs text-warning">
              The quote “{quote}” does not appear word for word in the text we read.
            </p>
          )}
          {source && !source.fetched && (
            <p className="mb-3 text-xs text-fg-subtle">We could only read the search snippet for this page.</p>
          )}
          {source && (
            <p className="whitespace-pre-wrap break-words">
              {parts ? (
                <>
                  {parts[0]}
                  <mark ref={markRef} className="rounded bg-warning-bg px-0.5 text-fg">{parts[1]}</mark>
                  {parts[2]}
                </>
              ) : (
                source.text || "No text was captured for this source."
              )}
            </p>
          )}
        </div>
      </aside>
    </div>
  );
}
