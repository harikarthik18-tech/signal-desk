import React from "react";
import { LifeBuoy, Mail } from "lucide-react";

const SECTIONS = [
  {
    title: "Getting started guide",
    body: "1) Click Get Started and create your account. 2) Add your startup details in My Startup Profile. 3) Track 2–3 competitors (Competitor Analysis) and run Scan Now. 4) Review findings in the Human Review Center. 5) Generate your first PDF in Reports & History.",
  },
  {
    title: "How to use the AI Research Agent",
    body: "Open AI Research Agent, fill the topic, startup, industry, location, audience and objective, optionally add source URLs, then Start research. The 10-step workflow collects public sources and drafts findings; Stop cancels safely and Retry re-runs your last inputs. Every draft goes to the Human Review Center — nothing is final until you approve it.",
  },
  {
    title: "How to review AI findings",
    body: "In the Human Review Center, check the evidence quote against the source, then Approve, Edit (with a reason), or Reject (with a reason). Use “Request more research” when evidence is thin and “Mark for verification” when a claim needs a second source. Only approved findings can appear in PDF reports.",
  },
  {
    title: "Market Research, Customer Insights & Opportunities",
    body: "Market Research builds a brief from your tracked competitors. Customer Insights turns pasted reviews or a CSV upload into pain-point themes, sentiment and personas. Opportunity Discovery combines approved findings and customer themes into opportunities with evidence and explicit uncertainty — suggestions are hypotheses to investigate, never guarantees.",
  },
  {
    title: "How time savings are measured",
    body: "Estimated manual time uses a configurable baseline (Settings). Actual AI processing time and your review time are measured per run. Time Saved = Estimated − (AI + Review). Estimated and measured values are always shown separately on the dashboard — we never present estimates as measured results.",
  },
];

const FAQS = [
  { q: "Does SignalDesk invent competitor data?", a: "No. Findings must quote text actually collected from public pages; quotes that cannot be verified are marked Unverified, and you approve everything in the Human Review Center." },
  { q: "Which AI models are used, and do they cost anything?", a: "Self-hosted open-weight Ollama models (Qwen3 4B primary, Qwen2.5 3B secondary) — free to run, no API keys, no per-token charges. See Settings for details." },
  { q: "What happens if the AI is unavailable?", a: "SignalDesk falls back to the secondary model, then to no-AI mode: you still see the raw before/after diff with an “AI summary unavailable” note, and can retry later." },
  { q: "Can another user see my research?", a: "No. Every competitor, finding, report and draft is scoped to your account; cross-account access returns not-found." },
  { q: "Where do reports come from?", a: "Reports & History generates PDFs from approved findings only, grouped by competitor, with sources and dates." },
];

const card = "rounded-2xl border border-[#ecdcc8] bg-white/85 p-5 shadow-sm backdrop-blur-sm sm:p-6";

export function HelpPage() {
  return (
    <div className="space-y-6 text-[#241a12]">
      <div>
        <h1 className="font-display-serif flex items-center gap-3 text-3xl font-bold tracking-tight text-[#5c1126] sm:text-4xl">
          <LifeBuoy className="h-8 w-8" />
          Help & Support
        </h1>
        <p className="mt-2 max-w-2xl text-[15px] text-[#6b5844]">
          Guides, answers and contact — everything you need to run SignalDesk with confidence.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className={card}>
          <h2 className="font-display-serif text-xl font-bold text-[#5c1126]">Guides</h2>
          <div className="mt-4 space-y-4">
            {SECTIONS.map((s) => (
              <div key={s.title}>
                <h3 className="text-sm font-bold">{s.title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-[#6b5844]">{s.body}</p>
              </div>
            ))}
          </div>
        </section>

        <section className={card}>
          <h2 className="font-display-serif text-xl font-bold text-[#5c1126]">Frequently asked questions</h2>
          <div className="mt-4 space-y-3">
            {FAQS.map((f) => (
              <details key={f.q} className="rounded-xl border border-[#ecdcc8] bg-[#fdfaf3] px-4 py-3">
                <summary className="cursor-pointer text-sm font-bold">{f.q}</summary>
                <p className="mt-2 text-sm leading-relaxed text-[#6b5844]">{f.a}</p>
              </details>
            ))}
          </div>
          <div className="mt-6 rounded-xl bg-[#fdf3e7] p-4">
            <h3 className="text-sm font-bold">Still stuck?</h3>
            <p className="mt-1 text-sm text-[#6b5844]">
              Reach the team at{" "}
              <a href="mailto:support@signaldesk.ai" className="inline-flex items-center gap-1 font-bold text-[#67132b] hover:underline">
                <Mail className="h-3.5 w-3.5" /> support@signaldesk.ai
              </a>{" "}
              — include what you clicked and the exact error message shown, never your password.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
