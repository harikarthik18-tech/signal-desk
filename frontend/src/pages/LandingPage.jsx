import React from "react";
import {
  ArrowRight,
  Check,
  FileText,
  Lightbulb,
  Megaphone,
  MessageSquareQuote,
  Presentation,
  Radar,
  ScanSearch,
  ShieldCheck,
  UserSearch,
} from "lucide-react";

const STUDIO_ACTIVITIES = [
  { icon: Lightbulb, title: "Ideation", text: "New business ideas scored against a real problem and audience." },
  { icon: MessageSquareQuote, title: "Customer Discovery", text: "Pain points and themes mined from real customer feedback." },
  { icon: Radar, title: "Market Research", text: "Competitor pricing, features and positioning in one brief." },
  { icon: UserSearch, title: "Lead Generation", text: "Target companies matched to your ICP, exported as CSV." },
  { icon: Megaphone, title: "Go-To-Market", text: "Channels, audience and a 30-60-90 launch plan." },
  { icon: Presentation, title: "Investor Preparation", text: "Pitch summary, deck outline and likely investor questions." },
];

const FEATURES = [
  {
    icon: Radar,
    title: "Weekly competitor scans",
    text: "Pricing, feature and docs pages are re-checked every week, and whenever you ask.",
  },
  {
    icon: ScanSearch,
    title: "Verified AI summaries",
    text: "Only changed text is summarised. Every finding must quote the real page, or it is marked unverified.",
  },
  {
    icon: ShieldCheck,
    title: "Human review first",
    text: "Approve, edit or reject each finding. Rejected items never reach a report.",
  },
  {
    icon: FileText,
    title: "PDF reports",
    text: "Approved findings become a PDF brief, grouped by competitor, with dates and source links.",
  },
];

const container = "mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8";

function Wordmark() {
  return (
    <span className="flex items-center gap-2">
      <span
        aria-hidden="true"
        className="flex h-6 w-6 items-center justify-center rounded-sm bg-accent text-xs font-semibold text-on-accent"
      >
        S
      </span>
      <span className="text-base font-semibold tracking-tight text-fg">SignalDesk</span>
    </span>
  );
}

export function LandingPage({ onLogin, onGetStarted, onDemo }) {
  return (
    <div className="min-h-screen bg-surface text-fg">
      {/* Top navigation */}
      <header className="sticky top-0 z-10 border-b border-line bg-surface">
        <div className={`${container} flex h-14 items-center justify-between gap-4`}>
          <a href="#home" aria-label="SignalDesk home">
            <Wordmark />
          </a>

          <nav aria-label="Landing navigation" className="hidden items-center gap-6 text-sm text-fg-muted md:flex">
            <a href="#home" className="text-fg hover:text-fg">
              Home
            </a>
            <a href="#features" className="transition-colors hover:text-fg">
              Features
            </a>
            <a href="#studio" className="transition-colors hover:text-fg">
              AI Studio
            </a>
            <a href="#pricing" className="transition-colors hover:text-fg">
              Pricing
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <button type="button" onClick={onLogin} className="btn btn-ghost">
              Log In
            </button>
            <button type="button" onClick={onGetStarted} className="btn btn-primary">
              Get Started
            </button>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section id="home" className="border-b border-line">
        <div className={`${container} py-16 sm:py-24`}>
          <div className="max-w-2xl">
            <h1>
              <span className="block text-sm font-medium text-fg-muted">SignalDesk</span>
              <span className="mt-3 block text-3xl font-semibold tracking-tight text-fg sm:text-4xl">
                Turn competitor moves into clear signals.
              </span>
            </h1>
            <p className="mt-4 max-w-xl text-lg leading-relaxed text-fg-muted">
              Weekly scans of your competitors&apos; public pages, AI summaries of what changed,
              and a brief you approve before anyone reads it.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <button type="button" onClick={onGetStarted} className="btn btn-primary h-10 px-4">
                Get Started
                <ArrowRight aria-hidden="true" />
              </button>
              <button type="button" onClick={onLogin} className="btn btn-secondary h-10 px-4">
                Log In
              </button>
              {onDemo && (
                <button type="button" onClick={onDemo} className="btn btn-ghost h-10 px-4">
                  Try the demo
                </button>
              )}
            </div>

            <ul className="mt-10 flex flex-wrap gap-x-6 gap-y-2 text-sm text-fg-muted">
              {["Weekly scans", "Verified evidence", "Founder-approved reports"].map((item) => (
                <li key={item} className="flex items-center gap-1.5">
                  <Check className="h-4 w-4 text-fg" aria-hidden="true" />
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="border-b border-line bg-canvas">
        <div className={`${container} py-16 sm:py-20`}>
          <h2 className="text-2xl font-semibold tracking-tight">Know what changed</h2>
          <p className="mt-2 max-w-2xl text-base text-fg-muted">
            Prices change, features launch, docs disappear. SignalDesk watches the pages that matter
            and reports only what moved.
          </p>

          <div className="mt-10 grid gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map((feature) => {
              const Icon = feature.icon;
              return (
                <article key={feature.title} className="bg-surface p-6">
                  <Icon className="h-5 w-5 text-fg" aria-hidden="true" />
                  <h3 className="mt-4 text-base font-semibold">{feature.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-fg-muted">{feature.text}</p>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* AI Studio */}
      <section id="studio" className="border-b border-line">
        <div className={`${container} py-16 sm:py-20`}>
          <h2 className="text-2xl font-semibold tracking-tight">One studio for the whole journey</h2>
          <p className="mt-2 max-w-2xl text-base text-fg-muted">
            Six founder workflows built on your competitor data. You review every draft before it is used.
          </p>
          <div className="mt-10 grid gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
            {STUDIO_ACTIVITIES.map((a) => {
              const Icon = a.icon;
              return (
                <article key={a.title} className="flex gap-4 bg-surface p-6">
                  <Icon className="mt-0.5 h-5 w-5 shrink-0 text-fg" aria-hidden="true" />
                  <div>
                    <h3 className="text-base font-semibold">{a.title}</h3>
                    <p className="mt-1 text-sm leading-relaxed text-fg-muted">{a.text}</p>
                  </div>
                </article>
              );
            })}
          </div>
          <button type="button" onClick={onGetStarted} className="btn btn-secondary mt-8">
            Try AI Studio
            <ArrowRight aria-hidden="true" />
          </button>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="bg-canvas">
        <div className={`${container} py-16 sm:py-20`}>
          <h2 className="text-2xl font-semibold tracking-tight">Pricing</h2>

          <div className="mt-10 grid gap-4 md:grid-cols-2">
            <article className="card flex flex-col p-6 sm:p-8">
              <h3 className="text-sm font-medium text-fg-muted">Starter</h3>
              <p className="mt-2 text-3xl font-semibold tracking-tight">Free</p>
              <p className="mt-3 text-sm leading-relaxed text-fg-muted">
                Watch up to 3 competitors and get your first weekly brief.
              </p>
              <div className="mt-8">
                <button type="button" onClick={onGetStarted} className="btn btn-secondary">
                  Start free
                </button>
              </div>
            </article>

            <article className="card flex flex-col border-fg p-6 sm:p-8">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-medium text-fg-muted">Pro</h3>
                <span className="badge badge-solid">Recommended</span>
              </div>
              <p className="mt-2 text-3xl font-semibold tracking-tight">For founders</p>
              <p className="mt-3 text-sm leading-relaxed text-fg-muted">
                Unlimited competitors and pages, on-demand scans, the review queue, research chat and
                PDF reports.
              </p>
              <div className="mt-8">
                <button type="button" onClick={onGetStarted} className="btn btn-primary">
                  Get Started
                </button>
              </div>
            </article>
          </div>

          <footer className="mt-16 flex flex-col items-start justify-between gap-3 border-t border-line pt-6 text-sm text-fg-muted sm:flex-row sm:items-center">
            <Wordmark />
            <span>Competitor intelligence for founders.</span>
          </footer>
        </div>
      </section>
    </div>
  );
}
