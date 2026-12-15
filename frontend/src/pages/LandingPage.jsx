import React from "react";
import {
  ArrowRight,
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
    text: "SignalDesk quietly re-checks your competitors' pricing, features and docs pages every week — and whenever you ask.",
  },
  {
    icon: ScanSearch,
    title: "AI summaries, verified",
    text: "Only the changed text is summarised, and every finding must quote the real page text — or it is marked unverified.",
  },
  {
    icon: ShieldCheck,
    title: "Nothing ships without you",
    text: "Approve, edit or reject each finding in the review queue. Rejected items never reach a report.",
  },
  {
    icon: FileText,
    title: "Reports worth forwarding",
    text: "Turn approved findings into a clean PDF brief, grouped by competitor, with dates and source links.",
  },
];

export function LandingPage({ onLogin, onGetStarted }) {
  return (
    <div className="relative min-h-screen text-[#241a12]">
      {/* Original photo background — landing page only */}
      <div
        className="pointer-events-none fixed inset-0 z-0 bg-cover bg-[right_bottom] bg-no-repeat"
        style={{ backgroundImage: "url(/background.png)" }}
        aria-hidden="true"
      />
      {/* Top navigation */}
      <header className="relative z-10 mx-auto flex w-full max-w-7xl items-center justify-between px-5 py-5 sm:px-8 lg:px-12">
        <a href="#home" className="font-display-serif text-2xl font-bold tracking-tight text-[#1d1710]">
          SignalDesk<span className="text-[#67132b]">.</span>
        </a>

        <nav aria-label="Landing navigation" className="hidden items-center gap-10 text-[15px] font-medium text-[#2b2118] md:flex">
          <a href="#home" className="border-b-2 border-[#2b2118] pb-1">
            Home
          </a>
          <a href="#features" className="transition hover:text-[#67132b]">
            Features
          </a>
          <a href="#studio" className="transition hover:text-[#67132b]">
            AI Studio
          </a>
          <a href="#pricing" className="transition hover:text-[#67132b]">
            Pricing
          </a>
        </nav>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onLogin}
            className="rounded-full border border-[#2b2118]/50 bg-white/20 px-5 py-2 text-sm font-semibold text-[#241a12] backdrop-blur-sm transition hover:border-[#2b2118] hover:bg-white/50"
          >
            Log In
          </button>
          <button
            type="button"
            onClick={onGetStarted}
            className="inline-flex items-center gap-2 rounded-full bg-[#67132b] px-5 py-2 text-sm font-semibold text-white shadow-lg shadow-[#67132b]/25 transition hover:bg-[#7d1a36]"
          >
            Get Started
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Hero — original background photo shows through behind this section */}
      <section id="home" className="relative z-10 mx-auto flex w-full max-w-7xl flex-col justify-center px-5 pb-24 pt-10 sm:px-8 lg:min-h-[calc(100dvh-5.5rem)] lg:px-12 lg:pt-0">
        <div className="max-w-3xl">
          <h1 className="font-display-serif text-6xl font-bold leading-none tracking-tight text-[#5c1126] sm:text-7xl lg:text-8xl">
            SignalDesk<span className="text-[#8e1f3f]">.</span>
          </h1>
          <p className="font-display-serif mt-5 text-2xl italic text-[#241a12] sm:text-3xl">
            Turn competitor moves into clear signals.
          </p>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-[#4a3b2c]">
            Weekly scans of your competitors&apos; public pages, AI summaries of
            what actually changed, and a founder-approved brief — without the noise.
          </p>

          <div className="mt-9 flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={onGetStarted}
              className="inline-flex items-center gap-2.5 rounded-full bg-[#67132b] px-8 py-3.5 text-[15px] font-semibold text-white shadow-xl shadow-[#67132b]/25 transition hover:bg-[#7d1a36]"
            >
              Get Started
              <ArrowRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onLogin}
              className="rounded-full border border-[#2b2118]/50 bg-white/20 px-8 py-3.5 text-[15px] font-semibold text-[#241a12] backdrop-blur-sm transition hover:border-[#2b2118] hover:bg-white/50"
            >
              Log In
            </button>
          </div>

          <p className="mt-10 text-xs font-semibold uppercase tracking-[0.22em] text-[#6b5844]">
            Weekly scans · Verified evidence · Founder-approved reports
          </p>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="relative z-10 border-t border-[#2b2118]/10 bg-[#f8f2e9]/95">
        <div className="mx-auto w-full max-w-7xl px-5 py-20 sm:px-8 lg:px-12">
          <h2 className="font-display-serif text-4xl font-bold text-[#241a12] sm:text-5xl">
            Know what changed<span className="text-[#67132b]">.</span>
          </h2>
          <p className="mt-4 max-w-2xl text-[#4a3b2c]">
            Prices change, features launch, docs quietly disappear. SignalDesk
            watches the pages that matter and tells you only what moved.
          </p>

          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map((feature) => {
              const Icon = feature.icon;
              return (
                <article
                  key={feature.title}
                  className="rounded-2xl border border-[#2b2118]/10 bg-white/80 p-6 shadow-sm transition hover:shadow-md"
                >
                  <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#67132b]/10 text-[#67132b]">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="mt-5 text-base font-bold text-[#241a12]">{feature.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#5c4b38]">{feature.text}</p>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* AI Studio — six business activities */}
      <section id="studio" className="relative z-10 bg-[#f8f2e9]/95">
        <div className="mx-auto w-full max-w-7xl px-5 py-20 sm:px-8 lg:px-12">
          <h2 className="font-display-serif text-4xl font-bold text-[#241a12] sm:text-5xl">
            One studio for the whole journey<span className="text-[#67132b]">.</span>
          </h2>
          <p className="mt-4 max-w-2xl text-[#4a3b2c]">
            From first idea to investor meeting — SignalDesk AI Studio turns your
            competitor intelligence into six founder-ready drafts, each reviewed
            by you before it ships.
          </p>
          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {STUDIO_ACTIVITIES.map((a) => {
              const Icon = a.icon;
              return (
                <article
                  key={a.title}
                  className="rounded-2xl border border-[#2b2118]/10 bg-white/80 p-6 shadow-sm transition hover:shadow-md"
                >
                  <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#67132b]/10 text-[#67132b]">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="mt-5 text-base font-bold text-[#241a12]">{a.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#5c4b38]">{a.text}</p>
                </article>
              );
            })}
          </div>
          <button
            type="button"
            onClick={onGetStarted}
            className="mt-10 inline-flex items-center gap-2.5 rounded-full bg-[#67132b] px-8 py-3.5 text-[15px] font-semibold text-white shadow-xl shadow-[#67132b]/25 transition hover:bg-[#7d1a36]"
          >
            Try AI Studio
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="relative z-10 bg-[#f8f2e9]/95">
        <div className="mx-auto w-full max-w-7xl px-5 pb-24 sm:px-8 lg:px-12">
          <h2 className="font-display-serif text-4xl font-bold text-[#241a12] sm:text-5xl">
            Simple pricing<span className="text-[#67132b]">.</span>
          </h2>

          <div className="mt-12 grid gap-5 md:grid-cols-2">
            <article className="rounded-3xl border border-[#2b2118]/10 bg-white/80 p-8">
              <h3 className="text-sm font-bold uppercase tracking-[0.18em] text-[#6b5844]">Starter</h3>
              <p className="font-display-serif mt-4 text-5xl font-bold text-[#241a12]">
                Free
              </p>
              <p className="mt-3 text-sm leading-relaxed text-[#5c4b38]">
                Watch up to 3 competitors and get your first weekly signal brief.
              </p>
              <button
                type="button"
                onClick={onGetStarted}
                className="mt-8 inline-flex items-center gap-2 rounded-full border border-[#2b2118]/50 px-6 py-3 text-sm font-semibold text-[#241a12] transition hover:border-[#67132b] hover:text-[#67132b]"
              >
                Start free
                <ArrowRight className="h-4 w-4" />
              </button>
            </article>

            <article className="rounded-3xl bg-[#67132b] p-8 text-white shadow-xl shadow-[#67132b]/20">
              <h3 className="text-sm font-bold uppercase tracking-[0.18em] text-white/70">Pro</h3>
              <p className="font-display-serif mt-4 text-5xl font-bold">
                For founders
              </p>
              <p className="mt-3 text-sm leading-relaxed text-white/85">
                Unlimited competitors and pages, on-demand scans, the review
                queue, research chat and PDF reports.
              </p>
              <button
                type="button"
                onClick={onGetStarted}
                className="mt-8 inline-flex items-center gap-2 rounded-full bg-white px-6 py-3 text-sm font-semibold text-[#67132b] transition hover:bg-[#f8f2e9]"
              >
                Get Started
                <ArrowRight className="h-4 w-4" />
              </button>
            </article>
          </div>

          <footer className="mt-16 flex flex-col items-center justify-between gap-4 border-t border-[#2b2118]/10 pt-8 text-sm text-[#6b5844] sm:flex-row">
            <span className="font-display-serif text-lg font-bold text-[#241a12]">
              SignalDesk<span className="text-[#67132b]">.</span>
            </span>
            <span>Competitor intelligence for founders.</span>
          </footer>
        </div>
      </section>
    </div>
  );
}
