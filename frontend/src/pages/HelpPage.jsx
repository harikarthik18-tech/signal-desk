import React from "react";
import { ChevronDown, Mail } from "lucide-react";
import { CardHeader, PageHeader } from "../components/ui";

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


export function HelpPage() {
  return (
    <div className="page">
      <PageHeader
        title="Help & Support"
        description="Guides, answers to common questions, and how to reach the team."
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card">
          <CardHeader title="Guides" />
          <div className="card-body space-y-5">
            {SECTIONS.map((s) => (
              <div key={s.title}>
                <h3 className="text-base font-medium text-fg">{s.title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-fg-muted">{s.body}</p>
              </div>
            ))}
          </div>
        </section>

        <div className="space-y-6">
          <section className="card overflow-hidden">
            <CardHeader title="Frequently asked questions" />
            <div className="list">
              {FAQS.map((f) => (
                <details key={f.q} className="group">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-medium text-fg hover:bg-canvas sm:px-6 [&::-webkit-details-marker]:hidden">
                    {f.q}
                    <ChevronDown
                      className="h-4 w-4 shrink-0 text-fg-subtle transition-transform group-open:rotate-180"
                      aria-hidden="true"
                    />
                  </summary>
                  <p className="px-4 pb-4 text-sm leading-relaxed text-fg-muted sm:px-6">{f.a}</p>
                </details>
              ))}
            </div>
          </section>

          <section className="card card-body">
            <h2 className="section-title">Contact support</h2>
            <p className="mt-1 text-sm text-fg-muted">
              Email{" "}
              <a href="mailto:support@signaldesk.ai" className="link inline-flex items-center gap-1">
                <Mail className="h-3.5 w-3.5" aria-hidden="true" /> support@signaldesk.ai
              </a>
              . Include what you clicked and the exact error message shown. Never send your password.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
