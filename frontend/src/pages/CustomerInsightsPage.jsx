import React, { useMemo, useState } from "react";
import { FileUp, MessageSquareQuote, Sparkles, Trash2, Users } from "lucide-react";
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

const card = "rounded-2xl border border-[#ecdcc8] bg-white/85 p-5 shadow-sm backdrop-blur-sm sm:p-6";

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
    const analysis = analyzeFeedback(text);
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
    <div className="space-y-6 text-[#241a12]">
      <div>
        <h1 className="font-display-serif flex items-center gap-3 text-3xl font-bold tracking-tight text-[#5c1126] sm:text-4xl">
          <MessageSquareQuote className="h-8 w-8" />
          Customer Insights
        </h1>
        <p className="mt-2 max-w-2xl text-[15px] text-[#6b5844]">
          Paste customer reviews or upload a feedback CSV — themes, sentiment,
          feature requests and personas are grouped automatically, with the
          exact feedback lines as evidence.
        </p>
      </div>

      <section className={card}>
        <label htmlFor="customer-feedback" className="block text-sm font-bold">
          Customer feedback *
        </label>
        <textarea
          id="customer-feedback"
          rows={7}
          placeholder={"Paste one review per line, e.g.\n\"Love the reports but exports are slow and confusing…\""}
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="mt-2 w-full rounded-xl border border-[#ddc9ae] bg-[#fdfaf3] px-3.5 py-2.5 text-sm text-[#241a12] placeholder-[#9b8a76] focus:border-[#67132b] focus:outline-none"
        />
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-[#ddc9ae] bg-white px-4 py-2 text-sm font-semibold text-[#3d2c1c] transition hover:border-[#67132b]">
            <FileUp className="h-4 w-4 text-[#67132b]" />
            Upload CSV
            <input type="file" accept=".csv,.txt" className="hidden" onChange={(e) => handleFile(e.target.files?.[0])} />
          </label>
          <button
            type="button"
            disabled={!text.trim()}
            onClick={handleAnalyze}
            className="inline-flex items-center gap-2 rounded-full bg-[#67132b] px-6 py-2.5 text-sm font-bold text-white shadow-lg shadow-[#67132b]/25 transition hover:bg-[#7d1a36] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4" /> Analyze feedback
          </button>
          <span className="text-xs text-[#9b8a76]">{text.split("\n").filter(Boolean).length} line(s) ready</span>
        </div>
      </section>

      {shown ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <section className={card}>
            <h2 className="font-display-serif text-xl font-bold text-[#5c1126]">Common problems & themes</h2>
            {shown.themes.length === 0 ? (
              <p className="mt-3 text-sm text-[#6b5844]">No recurring themes in this feedback yet.</p>
            ) : (
              <ul className="mt-4 space-y-2.5">
                {shown.themes.map((t) => (
                  <li key={t.word} className="flex items-center justify-between gap-3 text-sm">
                    <span className="font-semibold capitalize">“{t.word}”</span>
                    <span className="rounded-full bg-[#f9e8e4] px-2.5 py-0.5 text-xs font-bold text-[#67132b]">
                      {t.mentions} mention{t.mentions === 1 ? "" : "s"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <h3 className="mt-6 text-sm font-bold">Sentiment</h3>
            <p className="mt-1 text-sm text-[#6b5844]">
              {sentimentLabel}
              {shown.sentiment !== null && ` — ${shown.positive} positive vs ${shown.negative} negative signal word(s) across ${shown.lines} line(s).`}
            </p>
            <h3 className="mt-6 text-sm font-bold">Supporting feedback examples</h3>
            {shown.examples.length ? (
              <ul className="mt-2 space-y-2">
                {shown.examples.map((ex, i) => (
                  <li key={i} className="rounded-lg border-l-4 border-[#67132b] bg-[#fdfaf3] px-3 py-2 text-xs text-[#3d2c1c]">“{ex}”</li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-sm text-[#6b5844]">No example lines matched the top themes.</p>
            )}
          </section>

          <section className={card}>
            <h2 className="font-display-serif text-xl font-bold text-[#5c1126]">Feature requests & personas</h2>
            <h3 className="mt-4 text-sm font-bold">Frequently requested</h3>
            {shown.featureRequests.length ? (
              <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-[#4a3b2c]">
                {shown.featureRequests.map((f, i) => <li key={i}>{f}</li>)}
              </ul>
            ) : (
              <p className="mt-1 text-sm text-[#6b5844]">No explicit feature requests (“wish / need / please add”) detected in this text.</p>
            )}
            <h3 className="mt-6 flex items-center gap-2 text-sm font-bold">
              <Users className="h-4 w-4 text-[#67132b]" /> Generated personas
            </h3>
            <div className="mt-3 space-y-3">
              {shown.personas.map((p) => (
                <div key={p.name} className="rounded-xl border border-[#ecdcc8] bg-[#fdfaf3] p-3.5">
                  <p className="text-sm font-bold text-[#241a12]">{p.name}</p>
                  <p className="mt-1 text-sm text-[#6b5844]">{p.need}</p>
                  {p.quote !== "—" && <p className="mt-1.5 text-xs italic text-[#8a6f52]">“{p.quote}”</p>}
                </div>
              ))}
            </div>
            <p className="mt-4 text-xs text-[#9b8a76]">
              Confidence: theme counts are exact word frequencies in your text; personas are interpretations — validate them in interviews.
            </p>
          </section>
        </div>
      ) : (
        <section className={card}>
          <p className="text-center text-sm text-[#6b5844]">
            No analyses yet. Paste feedback above — themes, sentiment and personas will appear here.
          </p>
        </section>
      )}

      {saved.length > 0 && (
        <section className={card}>
          <h2 className="font-display-serif text-xl font-bold text-[#5c1126]">Saved analyses</h2>
          <ul className="mt-3 divide-y divide-[#f3e8d8]">
            {saved.map((s) => (
              <li key={s.id} className="flex items-center gap-3 py-2.5 text-sm">
                <span className="font-semibold">{s.problemsCount} problem theme(s)</span>
                <span className="text-[#6b5844]">{s.lines} feedback line(s)</span>
                <span className="ml-auto text-xs text-[#9b8a76]">{new Date(s.createdAt).toLocaleString()}</span>
                <button
                  type="button"
                  aria-label="Delete saved analysis"
                  onClick={() => persist(saved.filter((x) => x.id !== s.id))}
                  className="rounded-full border border-rose-200 bg-rose-50 p-1.5 text-rose-600 transition hover:bg-rose-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
