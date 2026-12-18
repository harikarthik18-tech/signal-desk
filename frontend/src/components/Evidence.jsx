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
      <span className="min-w-0 truncate">{host}</span>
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
  /^(?:©\s*\d{4}.*|.*all rights reserved\.?|privacy policy|terms of (?:service|use)|cookie(?:s| policy)?|help center|customer support|contact(?: us| information| sales| support| finance)?|stay connected|connect with us.*|follow us|quick links|join our mailing list|keep up with.*|request (?:a )?(?:free )?demo.*|last updated:.*|subscribe(?:\s+to\s+our\s+newsletter.*|\s+now)?|newsletter|learn more\s*→?|instagram|youtube|linkedin|twitter|facebook|tiktok|x)$/i;
const FOOTER_MENU_RE =
  /^(?:features|resources|careers|pricing|blog|about(?: us)?|mentorship|events|networking|clubs\s*&\s*communities|career opportunities|campus ambassadors|←?\s*all blog posts|sign in|log in|get started|[\w.+-]+@[\w-]+\.[\w.-]+|\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}|\d{2,5}\s+[A-Za-z0-9.\s]+,\s*[A-Za-z]{2}\s+\d{5}.*|\d{2,5}\s+[A-Za-z0-9.\s#]+,\s*[A-Za-z]+\s+[A-Z]\d[A-Z]\s*\d[A-Z]\d.*)$/i;

const JUNK_LINE_RE =
  /^(?:skip to (?:main )?content|no[- ]access|unlock premium(?:\s+.*)?|related (?:industry )?(?:reports?|posts?|articles?)(?:\s+.*)?|recent posts?|see all|read more|show more|load more|accept(?: all)?|we use cookies.*|cookie(?:s)? settings|request (?:a )?(?:free )?sample|download(?: pdf)?|buy now|table of contents?|listen|talk to our experts|share(?: this)?(?: article)?|advertisement|sponsored|subscribe(?: to .*)?|sign in|log in|login|menu|search|close|previous|next|back to top|←?\s*all (?:blog )?posts|more articles|view all.*|join (?:our|the).*|stay connected|follow us.*)$/i;

const SECTION_END_RE =
  /^(?:related (?:industry )?(?:reports?|posts?|articles?)|recent posts?|more articles|recommended(?: for you)?|you may also like|quick links)$/i;

const SUPPORT_LINK_RE =
  /^(?:contact(?:\s+us)?|customer\s+support|support|help(?:\s+center)?|get\s+(?:help|support)|faq|privacy\s+policy|terms(?:\s+(?:of\s+)?(?:service|use))?)$/i;

function isSupportLine(text) {
  const s = (text || "").trim();
  if (SUPPORT_LINK_RE.test(s)) return true;
  const md = /^\[([^\]]+)\]\((?:https?:\/\/|mailto:)[^\s)]+\)$/.exec(s);
  return Boolean(md && SUPPORT_LINK_RE.test(md[1].trim()));
}

const MD_LINK_RE = /\[([^\]]+)\]\(((?:https?:\/\/|mailto:)[^\s)]+)\)/g;
const TABLE_ROW_RE = /^\s*\|.*\|\s*$/;
const TABLE_SEP_RE = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?\s*$/;

function decodeHtmlEntities(text) {
  if (!text || typeof document === "undefined") return text || "";
  const area = document.createElement("textarea");
  area.innerHTML = text;
  return area.value;
}

/** Convert HTML/XML/RSS fragments that sometimes slip through readers into readable text. */
function stripHtmlNoise(text) {
  if (!text) return "";
  let s = text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  if (!/<[a-z!/][^>]*>/i.test(s)) return s;
  s = s.replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, " ");
  s = s.replace(/<br\s*\/?>/gi, "\n");
  s = s.replace(/<li\b[^>]*>/gi, "\n• ");
  s = s.replace(/<\/(p|div|li|h[1-6]|tr|item|title|description|section|article|ul|ol)>/gi, "\n");
  s = s.replace(/<[^>]+>/g, " ");
  s = s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  s = decodeHtmlEntities(s);
  return s.replace(/\u00a0/g, " ");
}

/** Strip inline markdown/HTML emphasis while keeping real markdown links for LinkifiedText. */
function cleanInline(s) {
  if (!s) return "";
  let out = s.replace(/\u00a0/g, " ");
  out = out.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1");
  const links = [];
  out = out.replace(MD_LINK_RE, (m) => {
    links.push(m);
    return `\u0000${links.length - 1}\u0000`;
  });
  out = out.replace(/<(?:br|hr)\s*\/?>/gi, " ");
  out = out.replace(/<[^>]+>/g, " ");
  out = out.replace(/\*\*([^*]+)\*\*/g, "$1");
  out = out.replace(/__([^_]+)__/g, "$1");
  out = out.replace(/~~([^~]+)~~/g, "$1");
  out = out.replace(/`([^`]+)`/g, "$1");
  out = out.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1$2");
  out = out.replace(/(^|[^_])_([^_\n]+)_(?!_)/g, "$1$2");
  out = out.replace(/\\([\\`*_{}\[\]()#+\-.!|])/g, "$1");
  out = out.replace(/\u0000(\d+)\u0000/g, (_, i) => links[Number(i)]);
  out = out.replace(/\s+/g, " ").trim();
  return out;
}

function tidyLine(s) {
  let out = cleanInline(s);
  out = out.replace(/^#{1,6}\s+/, "").replace(/\s+#+\s*$/, "");
  out = out.replace(/^\s*[-*+]\s+/, "• ");
  out = out.replace(/^\s*>\s?/, "");
  out = out.replace(/\s+\/\s+/g, ", ");
  out = out.replace(/,(?=\S)/g, ", ");
  out = out.replace(/\[\s*(?:\.\.\.|…)\s*\]/g, "");
  out = out.replace(/\s+([,.;:!?])/g, "$1");
  out = out.replace(/^[\s|•·\-–—]+$/, "");
  return out.replace(/\s+/g, " ").trim();
}

function splitTableRow(line) {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|")) s = s.slice(0, -1);
  return s.split("|").map((c) => tidyLine(c).replace(/^\[\s*(?:\.\.\.|…)?\s*\]$/, "").trim());
}

/** Turn raw markdown tables into readable "Label: value" lines, never pipe fragments. */
function convertTableBlock(block) {
  const rawRows = [];
  let header = null;
  for (const line of block) {
    if (TABLE_SEP_RE.test(line)) {
      if (rawRows.length) header = rawRows.pop();
      continue;
    }
    rawRows.push(splitTableRow(line));
  }
  const out = [];
  if (header && header.some(Boolean) && !header.every((c) => /^(?:name|item|metric|field|value)$/i.test(c))) {
    const label = header.filter(Boolean).join(" — ");
    if (label) out.push(label);
  }
  for (const cells of rawRows) {
    if (!cells.some(Boolean)) continue;
    if (cells.length >= 2 && cells[0] && cells[1]) {
      const rest = cells.slice(1).filter(Boolean);
      out.push(`${cells[0]}: ${rest.join(" — ")}`);
    } else if (cells[0]) {
      out.push(cells[0]);
    } else {
      const rest = cells.filter(Boolean);
      if (rest.length) out.push(rest.join(" — "));
    }
  }
  return out;
}

/** Strip trailing footer/subscribe/contact boilerplate so users get clean text + a direct Visit link. */
export function cleanSourceText(text) {
  if (!text) return "";
  const raw = stripHtmlNoise(text);
  let lines = raw.split(/\r?\n/).map((l) => l.replace(/\u00a0/g, " "));

  // Drop leading navigation menus when a page starts with many short nav lines before the article.
  const firstContent = lines.findIndex((l) => l.trim().length >= 120 && /[.!?](\s|$)/.test(l.trim()));
  if (firstContent >= 6) {
    const before = lines.slice(0, firstContent);
    if (before.every((l) => l.trim().length <= 120)) lines = lines.slice(firstContent);
  }

  const blocks = [];
  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();
    if (TABLE_ROW_RE.test(trimmed) || TABLE_SEP_RE.test(trimmed)) {
      const block = [];
      while (i < lines.length && (TABLE_ROW_RE.test(lines[i].trim()) || TABLE_SEP_RE.test(lines[i].trim()))) {
        block.push(lines[i]);
        i += 1;
      }
      i -= 1;
      const rows = convertTableBlock(block);
      if (rows.length && blocks.length && blocks[blocks.length - 1] !== "") blocks.push("");
      for (const row of rows) {
        if (row) {
          blocks.push(row);
          blocks.push("");
        }
      }
      continue;
    }
    const isHeading = /^#{1,6}\s+/.test(trimmed);
    const cleaned = tidyLine(rawLine);
    if (!cleaned) {
      if (blocks.length && blocks[blocks.length - 1] !== "") blocks.push("");
      continue;
    }
    if (SECTION_END_RE.test(cleaned) && blocks.filter(Boolean).length >= 4) {
      // Keep standalone support/contact/help lines found after a "Related posts" block as links.
      for (const restLine of lines.slice(i + 1)) {
        const support = tidyLine(restLine);
        if (support && isSupportLine(support)) {
          blocks.push("", support);
        }
      }
      break;
    }
    if (JUNK_LINE_RE.test(cleaned)) continue;
    if (/^[|•·\-–—\s]+$/.test(cleaned)) continue;
    if (isHeading && blocks.length && blocks[blocks.length - 1] !== "") blocks.push("");
    blocks.push(cleaned);
    if (isHeading) blocks.push("");
  }

  // Remove exact consecutive duplicate lines.
  const deduped = [];
  for (const line of blocks) {
    if (line && deduped.length && deduped[deduped.length - 1] === line) continue;
    deduped.push(line);
  }

  // Drop trailing footer / subscribe / contact boilerplate when markers cluster at the end.
  // Standalone contact/support/help lines are kept so they render as links.
  let end = deduped.length;
  while (end > 0 && !deduped[end - 1].trim()) end -= 1;
  let cut = end;
  let markers = 0;
  const supportLines = [];
  for (let i = end - 1, seen = 0; i >= 0 && seen < 100; i -= 1) {
    const s = deduped[i].trim();
    if (!s) {
      cut = i;
      continue;
    }
    seen += 1;
    if (isSupportLine(s)) {
      supportLines.unshift({ i, s });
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
  let resultLines;
  if (markers >= 2 && cut > 0) {
    resultLines = deduped.slice(0, cut);
    const kept = supportLines.filter((x) => x.i >= cut && x.i < end).map((x) => x.s);
    if (kept.length) {
      while (resultLines.length && !resultLines[resultLines.length - 1].trim()) resultLines.pop();
      for (const line of kept) resultLines.push("", line);
    }
  } else {
    resultLines = deduped;
  }

  const result = resultLines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return result || raw.trim();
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

const LINK_OR_URL_RE = /(\[[^\]]+\]\((?:https?:\/\/|mailto:)[^\s)]+\)|https?:\/\/[^\s<>()]+|[\w.+-]+@[\w-]+\.[\w.-]{2,})/g;

function TextLink({ href, children }) {
  const isMail = href.startsWith("mailto:");
  return (
    <a
      href={href}
      {...(isMail ? {} : { target: "_blank", rel: "noopener noreferrer" })}
      className="link font-medium underline decoration-1 underline-offset-2"
    >
      {children}
    </a>
  );
}

function LinkifiedText({ text, sourceUrl }) {
  if (!text) return null;
  if (sourceUrl && SUPPORT_LINK_RE.test(text.trim())) {
    return <TextLink href={sourceUrl}>{text}</TextLink>;
  }
  const tokens = text.split(LINK_OR_URL_RE);
  return tokens.map((part, idx) => {
    if (!part) return null;
    const md = /^\[([^\]]+)\]\(((?:https?:\/\/|mailto:)[^\s)]+)\)$/.exec(part);
    if (md) {
      return (
        <TextLink key={idx} href={md[2]}>
          {md[1]}
        </TextLink>
      );
    }
    if (/^https?:\/\//i.test(part)) {
      return (
        <TextLink key={idx} href={part}>
          {part}
        </TextLink>
      );
    }
    if (/^[\w.+-]+@[\w-]+\.[\w.-]{2,}$/.test(part)) {
      return (
        <TextLink key={idx} href={`mailto:${part}`}>
          {part}
        </TextLink>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function RelevantHighlightedText({ text, keywords, sourceUrl }) {
  if (!text) return null;
  if (!keywords.length) return <LinkifiedText text={text} sourceUrl={sourceUrl} />;
  const sentences = text.split(/(?<=[.!?])\s+(?=[A-Z0-9"“])/);
  return sentences.map((chunk, idx) => {
    const prefix = idx > 0 ? " " : "";
    if (isRelevantSentence(chunk, keywords)) {
      return (
        <React.Fragment key={idx}>
          {prefix}
          <mark className="rounded bg-success-bg px-1 py-0.5 text-fg ring-1 ring-success-line">
            <LinkifiedText text={chunk} sourceUrl={sourceUrl} />
          </mark>
        </React.Fragment>
      );
    }
    return (
      <React.Fragment key={idx}>
        {prefix}
        <LinkifiedText text={chunk} sourceUrl={sourceUrl} />
      </React.Fragment>
    );
  });
}

function SourceBody({ text, parts, keywords, sourceUrl, markRef }) {
  const paragraphs = text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!paragraphs.length) return null;

  const quote = parts?.[1];
  let markedIdx = -1;
  if (quote) {
    markedIdx = paragraphs.findIndex((p) => splitOnQuote(p, quote));
  }

  // Quote spans a paragraph break: fall back to rendering around the whole quote.
  if (quote && markedIdx === -1) {
    return (
      <p className="whitespace-pre-wrap break-words leading-7">
        <RelevantHighlightedText text={parts[0]} keywords={keywords} sourceUrl={sourceUrl} />
        <mark ref={markRef} className="rounded bg-warning-bg px-1 py-0.5 font-medium text-fg ring-1 ring-warning-line">
          {parts[1]}
        </mark>
        <RelevantHighlightedText text={parts[2]} keywords={keywords} sourceUrl={sourceUrl} />
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {paragraphs.map((para, idx) => {
        const pParts = quote && idx === markedIdx ? splitOnQuote(para, quote) : null;
        return (
          <p key={idx} className="whitespace-pre-wrap break-words leading-7">
            {pParts ? (
              <>
                <RelevantHighlightedText text={pParts[0]} keywords={keywords} sourceUrl={sourceUrl} />
                <mark ref={markRef} className="rounded bg-warning-bg px-1 py-0.5 font-medium text-fg ring-1 ring-warning-line">
                  {pParts[1]}
                </mark>
                <RelevantHighlightedText text={pParts[2]} keywords={keywords} sourceUrl={sourceUrl} />
              </>
            ) : (
              <RelevantHighlightedText text={para} keywords={keywords} sourceUrl={sourceUrl} />
            )}
          </p>
        );
      })}
    </div>
  );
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
            <SourceBody
              text={cleanedText || "No text was captured for this source."}
              parts={parts}
              keywords={projectKeywords}
              sourceUrl={source.url}
              markRef={markRef}
            />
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
