import React, { useMemo, useState } from "react";
import { FileUp, MessageSquareQuote, Trash2 } from "lucide-react";
import { CustomerDiscovery } from "../components/CustomerDiscovery";
import { EmptyState } from "../components/StateViews";
import { CardHeader, PageHeader, PiiGuardNotice } from "../components/ui";
import { scanClientPii } from "../lib/piiGuard";
import { loadCustomerInsights, saveCustomerInsights } from "../lib/researchStore";

const POSITIVE = ["love", "great", "easy", "fast", "helpful", "excellent", "amazing", "recommend", "perfect", "smooth", "best", "good"];
const NEGATIVE = ["slow", "bug", "broken", "hate", "expensive", "crash", "frustrating", "terrible", "worst", "confusing", "missing", "fail", "error", "refund"];
const STOP = new Set(["the", "and", "for", "with", "this", "that", "they", "them", "then", "than", "have", "has", "had", "are", "was", "were", "but", "not", "you", "your", "our", "their", "its", "it", "is", "to", "of", "in", "on", "a", "an", "we", "my", "me", "so", "very", "just", "really", "because", "when", "what", "how", "can", "could", "would", "should", "from", "about", "more", "much", "will", "all", "one"]);

function analyzeFeedback(text) {
  const lines = String(text || "").split("\n").map((l) => l.trim()).filter(Boolean);
  const counts = new Map();
  let positive = 0;
  let negative = 0;
  const featureRequests = [];
  for (const line of lines) {
    const words = line.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    for (const w of words) {
      if (w.length >= 4 && !STOP.has(w)) counts.set(w, (counts.get(w) || 0) + 1);
      if (POSITIVE.includes(w)) positive += 1;
      if (NEGATIVE.includes(w)) negative += 1;
    }
    if (/\b(wish|need|would like|please add|missing|should have)\b/i.test(line) && featureRequests.length < 6) {
      featureRequests.push(line);
    }
  }
  const themes = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([word, mentions]) => ({ word, mentions }));
  const total = positive + negative;
  const examples = themes.length
    ? lines.filter((l) => themes.slice(0, 3).some((t) => l.toLowerCase().includes(t.word))).slice(0, 4)
    : [];
  const personas = themes.slice(0, 2).map((t, i) => ({
    name: i === 0 ? "The Frustrated Switcher" : "The Pragmatic Evaluator",
    need: `Cares most about "${t.word}" (mentioned ${t.mentions}×). Wants it fixed simply and visibly.`,
    quote: examples[i] || "—",
  }));
  return {
    id: `${Date.now()}`,
    createdAt: new Date().toISOString(),
    lines: lines.length,
    themes,
    problemsCount: themes.length,
    positive,
    negative,
    sentiment: total ? Math.round((positive / total) * 100) : null,
    featureRequests,
    examples,
    personas,
  };
}


export function CustomerInsightsPage() {
  const [text, setText] = useState("");
  const [result, setResult] = useState(null);
  const [saved, setSaved] = useState(() => loadCustomerInsights());

  const persist = (rows) => {
    setSaved(rows);
    saveCustomerInsights(rows);
  };

  const handleFile = (file) => {
    if (!file) return;
    file.text().then((content) => {
      // CSV rows become feedback lines; plain text used as-is.
      const cleaned = content
        .split("\n")
        .map((l) => l.replace(/"/g, "").split(",").map((c) => c.trim()).filter(Boolean).join(" — "))
        .filter(Boolean)
        .join("\n");
      setText((prev) => (prev ? `${prev}\n${cleaned}` : cleaned));
    }).catch(() => {});
  };

  const handleAnalyze = () => {
    const pii = scanClientPii(text);
    const analysis = analyzeFeedback(pii.sanitizedText);
    analysis.piiGuardrail = pii.summary;
    setResult(analysis);
    persist([analysis, ...saved].slice(0, 20));
  };

  const shown = result || saved[0] || null;
  const sentimentLabel = useMemo(() => {
    if (!shown || shown.sentiment === null) return "No data";
    if (shown.sentiment >= 60) return "Mostly positive";
    if (shown.sentiment >= 40) return "Mixed";
    return "Mostly negative";
  }, [shown]);

  return (
    <div className="page">
      <PageHeader
        title="Customer Insights"
        description="Paste customer reviews or upload a feedback CSV. Themes, sentiment, feature requests and personas are grouped automatically, with the exact feedback lines as evidence."
      />

      <CustomerDiscovery />

      <section className="card">
        <div className="card-body">
          <label htmlFor="customer-feedback" className="field-label">
            Customer feedback *
          </label>
          <textarea
            id="customer-feedback"
            rows={7}
            placeholder={"Paste one review per line, e.g.\n\"Love the reports but exports are slow and confusing…\""}
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="textarea"
          />
          <p className="field-hint">{text.split("\n").filter(Boolean).length} line(s) ready</p>
        </div>
        <div className="card-footer">
          <button type="button" disabled={!text.trim()} onClick={handleAnalyze} className="btn btn-primary">
            Analyze feedback
          </button>
          <label className="btn btn-secondary focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-fg">
            <FileUp aria-hidden="true" />
            Upload CSV
            <input
              type="file"
              accept=".csv,.txt"
              className="sr-only"
              onChange={(e) => handleFile(e.target.files?.[0])}
            />
          </label>
        </div>
      </section>

      {shown ? (
        <div className="space-y-4">
          {shown.piiGuardrail?.detected && <PiiGuardNotice guard={shown.piiGuardrail} />}
          <div className="grid gap-6 lg:grid-cols-2">
          <section className="card">
            <CardHeader title="Common problems & themes" />
            <div className="card-body space-y-6">
              {shown.themes.length === 0 ? (
                <p className="text-sm text-fg-muted">No recurring themes in this feedback yet.</p>
              ) : (
                <ul className="divide-y divide-line rounded-md border border-line">
                  {shown.themes.map((t) => (
                    <li key={t.word} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                      <span className="font-medium capitalize text-fg">“{t.word}”</span>
                      <span className="text-xs tabular-nums text-fg-muted">
                        {t.mentions} mention{t.mentions === 1 ? "" : "s"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              <div>
                <h3 className="text-sm font-medium text-fg">Sentiment</h3>
                <p className="mt-1 text-sm text-fg-muted">
                  {sentimentLabel}
                  {shown.sentiment !== null &&
                    ` — ${shown.positive} positive vs ${shown.negative} negative signal word(s) across ${shown.lines} line(s).`}
                </p>
              </div>

              <div>
                <h3 className="text-sm font-medium text-fg">Supporting feedback examples</h3>
                {shown.examples.length ? (
                  <ul className="mt-2 space-y-2">
                    {shown.examples.map((ex, i) => (
                      <li key={i} className="quote">
                        “{ex}”
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-sm text-fg-muted">No example lines matched the top themes.</p>
                )}
              </div>
            </div>
          </section>

          <section className="card">
            <CardHeader title="Feature requests & personas" />
            <div className="card-body space-y-6">
              <div>
                <h3 className="text-sm font-medium text-fg">Frequently requested</h3>
                {shown.featureRequests.length ? (
                  <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-fg-muted">
                    {shown.featureRequests.map((f, i) => (
                      <li key={i}>{f}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-sm text-fg-muted">
                    No explicit feature requests (“wish / need / please add”) detected in this text.
                  </p>
                )}
              </div>

              <div>
                <h3 className="text-sm font-medium text-fg">Generated personas</h3>
                {shown.personas.length ? (
                  <ul className="mt-2 divide-y divide-line border-y border-line">
                    {shown.personas.map((p) => (
                      <li key={p.name} className="py-3">
                        <p className="text-sm font-medium text-fg">{p.name}</p>
                        <p className="mt-0.5 text-sm text-fg-muted">{p.need}</p>
                        {p.quote !== "—" && <p className="mt-1 text-xs text-fg-subtle">“{p.quote}”</p>}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-sm text-fg-muted">Not enough themes to suggest personas.</p>
                )}
              </div>

              <p className="text-xs text-fg-subtle">
                Confidence: theme counts are exact word frequencies in your text; personas are interpretations —
                validate them in interviews.
              </p>
            </div>
          </section>
          </div>
        </div>
      ) : (
        <EmptyState
          icon={MessageSquareQuote}
          title="No analyses yet"
          description="Paste feedback above. Themes, sentiment and personas will appear here."
        />
      )}

      {saved.length > 0 && (
        <section className="card overflow-hidden">
          <CardHeader title="Saved analyses" />
          <ul className="list">
            {saved.map((s) => (
              <li key={s.id} className="list-row flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                <span className="font-medium text-fg">{s.problemsCount} problem theme(s)</span>
                <span className="text-fg-muted">{s.lines} feedback line(s)</span>
                <span className="ml-auto text-xs text-fg-subtle">{new Date(s.createdAt).toLocaleString()}</span>
                <button
                  type="button"
                  aria-label="Delete saved analysis"
                  title="Delete"
                  onClick={() => persist(saved.filter((x) => x.id !== s.id))}
                  className="btn btn-ghost btn-sm btn-icon hover:text-danger"
                >
                  <Trash2 />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
