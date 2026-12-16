import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Check,
  Download,
  Lightbulb,
  Megaphone,
  MessageSquareQuote,
  Pencil,
  Presentation,
  Radar,
  Sparkles,
  TrendingUp,
  UserSearch,
  X,
} from "lucide-react";
import { runAgentActivity } from "../api/client";
import { estimatedMinutesFor } from "../lib/researchStore";

/**
 * AI Studio — all six business activities in one workspace.
 *
 * FRONTEND-FIRST BUILD: every activity runs here today. When a run is
 * submitted the page first tries the future backend endpoint
 * POST /api/agent/run ({ activity, inputs }); if the backend is not
 * connected yet it falls back to a local generator so the full flow
 * (form → draft → approve/edit/reject → history → CSV export) works
 * with no backend changes. Runs are persisted in localStorage.
 */

// ---------------------------------------------------------------- activities
export const ACTIVITIES = [
  {
    id: "ideation",
    title: "Ideation",
    icon: Lightbulb,
    tagline: "Generate and evaluate new business ideas from a problem.",
    fields: [
      { key: "problem", label: "Problem", type: "textarea", required: true, placeholder: "Describe the problem you want to solve…" },
      { key: "audience", label: "Target customer", type: "text", required: true, placeholder: "e.g. Solo founders selling online" },
      { key: "constraints", label: "Constraints (optional)", type: "text", placeholder: "e.g. Bootstrapped, no-code MVP in 30 days" },
    ],
  },
  {
    id: "discovery",
    title: "Customer Discovery",
    icon: MessageSquareQuote,
    tagline: "Turn customer feedback into the most common pain points.",
    fields: [
      { key: "feedback", label: "Customer feedback", type: "textarea", required: true, placeholder: "Paste reviews / comments / interview notes here…" },
      { key: "focus", label: "Focus area (optional)", type: "text", placeholder: "e.g. pricing, onboarding, support" },
    ],
  },
  {
    id: "market",
    title: "Market Research",
    icon: Radar,
    tagline: "Competitors, pricing, features and positioning — one brief.",
    fields: [
      { key: "competitors", label: "Competitors", type: "text", required: true, placeholder: "Acme Cloud, RivalBase, …" },
      { key: "market", label: "Market / niche", type: "text", required: true, placeholder: "e.g. invoicing tools for freelancers" },
      { key: "focus", label: "Focus (optional)", type: "select", options: ["Pricing & packaging", "Features", "Positioning & messaging", "Full overview"] },
    ],
  },
  {
    id: "leads",
    title: "Lead Generation",
    icon: UserSearch,
    tagline: "Organise target companies against your ICP and export a list.",
    fields: [
      { key: "icp", label: "Ideal customer profile", type: "textarea", required: true, placeholder: "e.g. Shopify stores doing $10k–$100k/mo, US-based" },
      { key: "companies", label: "Companies to qualify (one per line: Name, Website, Why they fit)", type: "textarea", required: true, placeholder: "Acme Store, https://acme.example, sells skincare online" },
    ],
  },
  {
    id: "gtm",
    title: "Go-To-Market",
    icon: Megaphone,
    tagline: "Channels, audiences and a launch plan for your product.",
    fields: [
      { key: "product", label: "Product", type: "text", required: true, placeholder: "What are you launching?" },
      { key: "audience", label: "Target audience", type: "text", required: true, placeholder: "Who should hear about it first?" },
      { key: "goal", label: "First goal", type: "select", options: ["Waitlist signups", "First 100 customers", "Demo bookings", "Community awareness"] },
    ],
  },
  {
    id: "investor",
    title: "Investor Preparation",
    icon: Presentation,
    tagline: "Pitch summary, deck outline and likely investor questions.",
    fields: [
      { key: "product", label: "Product", type: "text", required: true, placeholder: "One-line product description" },
      { key: "traction", label: "Traction so far", type: "textarea", required: true, placeholder: "Users, revenue, growth — your real numbers" },
      { key: "ask", label: "The ask", type: "text", required: true, placeholder: "e.g. Raising $250k pre-seed for 12 months runway" },
    ],
  },
];

// ------------------------------------------------------------ local generator
const STOPWORDS = new Set([
  "the", "and", "for", "with", "this", "that", "they", "them", "then", "than",
  "have", "has", "had", "are", "was", "were", "but", "not", "you", "your",
  "our", "their", "its", "it", "is", "to", "of", "in", "on", "a", "an", "we",
  "i", "my", "me", "so", "very", "just", "really", "because", "when", "what",
  "how", "can", "could", "would", "should", "from", "about", "more", "much",
]);

function themesFromFeedback(text) {
  const counts = new Map();
  for (const raw of String(text || "").toLowerCase().split(/[^a-z0-9]+/)) {
    if (raw.length < 4 || STOPWORDS.has(raw)) continue;
    counts.set(raw, (counts.get(raw) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([word, n]) => ({ word, mentions: n }));
}

function parseLeads(icp, companiesText) {
  return String(companiesText || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, idx) => {
      const [name, website, ...why] = line.split(",").map((s) => s.trim());
      return {
        id: `local-${idx}-${name}`,
        company: name || `Company ${idx + 1}`,
        website: website || "",
        why_it_fits: why.join(", ") || icp || "",
        icp_match: "Listed by you — verify before outreach",
      };
    });
}

function localGenerate(activity, inputs) {
  const v = (k) => String(inputs[k] || "").trim();
  switch (activity) {
    case "ideation":
      return {
        output: [
          `IDEATION BRIEF — for ${v("audience")}`,
          "",
          `Problem: ${v("problem")}`,
          v("constraints") ? `Constraints: ${v("constraints")}` : "",
          "",
          "IDEA 1 — Focused fix: Sell one narrow outcome to your audience (the single most painful step of the problem above) as a paid starter offer. Validate with 5 problem interviews before building.",
          "IDEA 2 — Done-for-you service first: Offer the outcome manually at a premium, productise the repeated steps later. Fastest path to revenue and learning.",
          "IDEA 3 — Tooling wedge: A small free tool that solves step one of the problem, monetised via the full workflow. Good for distribution.",
          "IDEA 4 — Marketplace/community angle: Connect people who have the problem with people who solve it; take a margin. Slower start, stronger moat if it works.",
          "",
          "Score each idea 1–5 on: pain intensity, willingness to pay, reachable customers this month, build cost. Pick the highest total — then interview 5 people from the target audience before writing code.",
        ].filter(Boolean).join("\n"),
        leads: null,
      };
    case "discovery": {
      const themes = themesFromFeedback(v("feedback"));
      const lines = themes.length
        ? themes.map((t, i) => `${i + 1}. "${t.word}" — mentioned ${t.mentions}×`)
        : ["No clear recurring themes detected — paste more feedback text for stronger themes."];
      return {
        output: [
          "CUSTOMER DISCOVERY — PAIN POINTS",
          v("focus") ? `Focus area: ${v("focus")}` : "",
          "",
          "Top themes in the feedback you provided:",
          ...lines,
          "",
          "Next steps: 1) Quote 2–3 raw customer lines per theme in your notes. 2) Interview 5 customers on the top theme only. 3) Rank themes by frequency × severity before prioritising your roadmap.",
          "",
          "(Local analysis of the text you pasted. Connect the backend agent for clustering across all your tracked feedback pages.)",
        ].filter(Boolean).join("\n"),
        leads: null,
      };
    }
    case "market":
      return {
        output: [
          `MARKET RESEARCH — ${v("market")}`,
          `Focus: ${v("focus") || "Full overview"}`,
          "",
          `Competitors under review: ${v("competitors")}`,
          "",
          "WHAT TO CAPTURE PER COMPETITOR",
          "• Pricing tiers, entry price and packaging changes (tracked in Price History)",
          "• Feature launches and removed features (from detected changes)",
          "• Positioning language on homepage/pricing pages",
          "• Visual changes — banners, promotions, repositioning (screenshot diffs)",
          "",
          "OPPORTUNITY LENS",
          "Look for: features everyone charges for but users call complicated in reviews, pricing jumps that leave a gap below them, and audiences none of them mention. Turn each gap into a testable wedge.",
          "",
          "(Structure generated locally from your inputs. Connect the backend agent to analyse your live tracked competitor data.)",
        ].join("\n"),
        leads: null,
      };
    case "leads": {
      const leads = parseLeads(v("icp"), v("companies"));
      return {
        output: [
          "LEAD GENERATION — QUALIFIED COMPANIES",
          `ICP: ${v("icp")}`,
          "",
          `${leads.length} compan${leads.length === 1 ? "y" : "ies"} recorded. Review the table below, verify each website, then export the CSV for your outreach tool.`,
          "Suggested first touch: reference one specific, public detail about their business (a product, a page they publish) — never bulk-blast.",
        ].join("\n"),
        leads,
      };
    }
    case "gtm":
      return {
        output: [
          `GO-TO-MARKET PLAN — ${v("product")}`,
          `First audience: ${v("audience")}`,
          `First goal: ${v("goal") || "First 100 customers"}`,
          "",
          "CHANNELS (in order)",
          "1. Direct outreach to 20 named prospects from your audience (personalised, specific)",
          "2. Communities where your audience already gathers (answer real questions, no spam)",
          "3. One lighthouse customer story or demo video you can reuse everywhere",
          "4. Partnerships/content only after 1–3 produce replies",
          "",
          "30-60-90",
          "Days 1–30: 5 customer interviews/week; landing page with the #1 pain point as headline.",
          "Days 31–60: onboard first 10 users manually; publish one teardown of a competitor weakness.",
          "Days 61–90: turn the best results into a case study; double down on the channel that replied most.",
          "",
          "Messaging rule: lead with the outcome and the proof, not features. Differentiate on the gap your competitor research found.",
        ].join("\n"),
        leads: null,
      };
    case "investor":
      return {
        output: [
          `INVESTOR PREPARATION — ${v("product")}`,
          "",
          "PITCH SUMMARY",
          `Product: ${v("product")}`,
          `Traction: ${v("traction")}`,
          `Ask: ${v("ask")}`,
          "",
          "DECK OUTLINE (8 slides)",
          "1. Problem — one painful, frequent problem with a customer quote",
          "2. Solution — your product in one demo screenshot",
          "3. Product — how it works in 3 steps",
          "4. Market — who pays, how many, why now",
          "5. Traction — the numbers above, honestly framed",
          "6. Business model — price, margin, path to revenue",
          "7. Competition — the gap you found in competitor research",
          `8. Ask — ${v("ask")} and what it buys (milestones, not salaries)`,
          "",
          "LIKELY INVESTOR QUESTIONS",
          "• Why now?  • Who is your first 100 customers and how do you reach them?",
          "• What have you learned that contradicts your original plan?",
          "• Why can't incumbents copy this?  • What does success look like in 12 months?",
          "",
          "Rule: every number in the deck must be traceable to your own data. Connect the backend agent to draft this from your approved SignalDesk reports.",
        ].join("\n"),
        leads: null,
      };
    default:
      return { output: "Draft generated.", leads: null };
  }
}

// ------------------------------------------------------------------- storage
const STORAGE_KEY = "signaldesk_agent_runs";

function loadRuns() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveRuns(runs) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(runs));
  } catch {
    /* storage unavailable — runs still work in-memory */
  }
}

function downloadCsv(filename, rows) {
  const escape = (cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`;
  const csv = rows.map((r) => r.map(escape).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------------- page
export function AiStudioPage({ initialActivity = "market" }) {
  const [activeId, setActiveId] = useState(initialActivity);
  const [inputs, setInputs] = useState({});
  const [running, setRunning] = useState(false);
  const [runs, setRuns] = useState(() => loadRuns());
  const [editingId, setEditingId] = useState(null);
  const [editText, setEditText] = useState("");

  const active = ACTIVITIES.find((a) => a.id === activeId) || ACTIVITIES[0];
  const ActiveIcon = active.icon;

  useEffect(() => {
    saveRuns(runs);
  }, [runs]);

  const setField = (key, value) =>
    setInputs((prev) => ({ ...prev, [key]: value }));

  const handleRun = async () => {
    setRunning(true);
    const startedAt = Date.now();
    let output = null;
    let leads = null;
    try {
      if (typeof runAgentActivity === "function") {
        const res = await runAgentActivity({ activity: activeId, inputs });
        output =
          res?.output || res?.result || res?.draft ||
          (res ? JSON.stringify(res, null, 2) : null);
        leads = res?.leads || null;
      }
      if (!output) throw new Error("backend not connected");
    } catch {
      // Backend not connected yet — local generator keeps the full flow working.
      const local = localGenerate(activeId, inputs);
      output = local.output;
      leads = local.leads;
    }
    const run = {
      id: `${Date.now()}`,
      activity: activeId,
      inputs: { ...inputs },
      output,
      leads,
      status: "draft",
      createdAt: new Date(startedAt).toISOString(),
      aiSeconds: Math.round((Date.now() - startedAt) / 1000),
      estimatedMinutes: estimatedMinutesFor(activeId),
      reviewedAt: null,
      reviewSeconds: null,
    };
    setRuns((prev) => [run, ...prev]);
    setRunning(false);
  };

  const setRunStatus = (id, status, output) =>
    setRuns((prev) =>
      prev.map((r) => {
        if (r.id !== id) return r;
        const now = Date.now();
        return {
          ...r,
          status,
          ...(output ? { output } : {}),
          reviewedAt: r.reviewedAt || new Date(now).toISOString(),
          reviewSeconds:
            r.reviewSeconds ??
            Math.max(0, Math.round((now - new Date(r.createdAt).getTime()) / 1000)),
        };
      })
    );

  const handleExportLeads = (run) => {
    if (!run.leads?.length) return;
    downloadCsv("signaldesk-leads.csv", [
      ["Company", "Website", "Why it fits", "ICP match"],
      ...run.leads.map((l) => [l.company, l.website, l.why_it_fits, l.icp_match]),
    ]);
  };

  const latestRun = runs[0] || null;

  const canRun = useMemo(
    () =>
      active.fields
        .filter((f) => f.required)
        .every((f) => String(inputs[f.key] || "").trim().length > 0),
    [active, inputs]
  );

  return (
    <div className="space-y-6 text-[#241a12]">
      <div>
        <h1 className="font-display-serif flex items-center gap-3 text-3xl font-bold tracking-tight text-[#5c1126] sm:text-4xl">
          <Sparkles className="h-8 w-8" />
          AI Studio
        </h1>
        <p className="mt-2 max-w-2xl text-[15px] text-[#6b5844]">
          Six business activities in one workspace — powered by your SignalDesk
          competitor data. Every draft goes through your review before it can
          reach a report.
        </p>
      </div>

      {/* Activity picker */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {ACTIVITIES.map((a) => {
          const Icon = a.icon;
          const selected = a.id === activeId;
          return (
            <button
              key={a.id}
              type="button"
              onClick={() => setActiveId(a.id)}
              aria-pressed={selected}
              className={`rounded-2xl border p-4 text-left shadow-sm backdrop-blur-sm transition ${
                selected
                  ? "border-[#67132b] bg-[#67132b] text-white shadow-lg shadow-[#67132b]/25"
                  : "border-[#ecdcc8] bg-white/85 hover:border-[#67132b]/50"
              }`}
            >
              <div
                className={`flex h-10 w-10 items-center justify-center rounded-full ${
                  selected ? "bg-white/20 text-white" : "bg-[#f9e8e4] text-[#67132b]"
                }`}
              >
                <Icon className="h-5 w-5" />
              </div>
              <div className="font-display-serif mt-3 text-lg font-bold">{a.title}</div>
              <p className={`mt-1 text-sm leading-snug ${selected ? "text-white/85" : "text-[#6b5844]"}`}>
                {a.tagline}
              </p>
            </button>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Input form */}
        <section className="rounded-2xl border border-[#ecdcc8] bg-white/85 p-5 shadow-sm backdrop-blur-sm sm:p-6">
          <h2 className="font-display-serif flex items-center gap-2.5 text-xl font-bold text-[#5c1126]">
            <ActiveIcon className="h-5 w-5" />
            {active.title}
          </h2>
          <form
            className="mt-5 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (canRun && !running) handleRun();
            }}
          >
            {active.fields.map((field) => (
              <div key={field.key}>
                <label
                  htmlFor={`studio-${field.key}`}
                  className="mb-1.5 block text-sm font-bold text-[#241a12]"
                >
                  {field.label}
                  {field.required ? " *" : ""}
                </label>
                {field.type === "textarea" ? (
                  <textarea
                    id={`studio-${field.key}`}
                    rows={4}
                    required={field.required}
                    placeholder={field.placeholder}
                    value={inputs[field.key] || ""}
                    onChange={(e) => setField(field.key, e.target.value)}
                    className="w-full rounded-xl border border-[#ddc9ae] bg-[#fdfaf3] px-3.5 py-2.5 text-sm text-[#241a12] placeholder-[#9b8a76] focus:border-[#67132b] focus:outline-none"
                  />
                ) : field.type === "select" ? (
                  <select
                    id={`studio-${field.key}`}
                    value={inputs[field.key] || field.options[0]}
                    onChange={(e) => setField(field.key, e.target.value)}
                    className="w-full rounded-xl border border-[#ddc9ae] bg-[#fdfaf3] px-3.5 py-2.5 text-sm text-[#241a12] focus:border-[#67132b] focus:outline-none"
                  >
                    {field.options.map((op) => (
                      <option key={op} value={op}>
                        {op}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id={`studio-${field.key}`}
                    type="text"
                    required={field.required}
                    placeholder={field.placeholder}
                    value={inputs[field.key] || ""}
                    onChange={(e) => setField(field.key, e.target.value)}
                    className="w-full rounded-xl border border-[#ddc9ae] bg-[#fdfaf3] px-3.5 py-2.5 text-sm text-[#241a12] placeholder-[#9b8a76] focus:border-[#67132b] focus:outline-none"
                  />
                )}
              </div>
            ))}
            <button
              type="submit"
              disabled={!canRun || running}
              className="inline-flex items-center gap-2 rounded-full bg-[#67132b] px-6 py-3 text-sm font-bold text-white shadow-lg shadow-[#67132b]/25 transition hover:bg-[#7d1a36] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {running ? "Generating…" : "Generate draft"}
              {!running && <ArrowRight className="h-4 w-4" />}
            </button>
          </form>
        </section>

        {/* Result / skeleton */}
        <section className="rounded-2xl border border-[#ecdcc8] bg-white/85 p-5 shadow-sm backdrop-blur-sm sm:p-6">
          {running ? (
            <div role="status" aria-busy="true" className="space-y-3">
              <span className="sr-only">Generating draft…</span>
              <div className="h-6 w-48 animate-pulse rounded-lg bg-[#e9dcc8]" />
              {[100, 92, 96, 70, 88, 60].map((w, i) => (
                <div
                  key={i}
                  className="h-4 animate-pulse rounded-lg bg-[#e9dcc8]"
                  style={{ width: `${w}%` }}
                />
              ))}
              <div className="mt-4 h-40 animate-pulse rounded-xl bg-[#e9dcc8]" />
            </div>
          ) : latestRun ? (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display-serif text-xl font-bold text-[#5c1126]">
                  Draft — {ACTIVITIES.find((a) => a.id === latestRun.activity)?.title || latestRun.activity}
                </h2>
                <span
                  className={`rounded-full px-3 py-1 text-xs font-bold capitalize ${
                    latestRun.status === "approved"
                      ? "bg-emerald-100 text-emerald-800"
                      : latestRun.status === "rejected"
                        ? "bg-rose-100 text-rose-800"
                        : latestRun.status === "edited"
                          ? "bg-sky-100 text-sky-800"
                          : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {latestRun.status}
                </span>
              </div>

              {editingId === latestRun.id ? (
                <div className="mt-4 space-y-3">
                  <textarea
                    aria-label="Edit draft output"
                    rows={14}
                    value={editText}
                    onChange={(e) => setEditText(e.target.value)}
                    className="w-full rounded-xl border border-[#ddc9ae] bg-[#fdfaf3] p-3 font-mono text-xs leading-relaxed text-[#241a12] focus:border-[#67132b] focus:outline-none"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setRunStatus(latestRun.id, "edited", editText);
                        setEditingId(null);
                      }}
                      className="rounded-full bg-[#67132b] px-4 py-2 text-xs font-bold text-white hover:bg-[#7d1a36]"
                    >
                      Save &amp; approve edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="rounded-full border border-[#ddc9ae] px-4 py-2 text-xs font-bold text-[#67132b]"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <pre className="mt-4 whitespace-pre-wrap break-words rounded-xl bg-[#fdfaf3] p-4 font-sans text-sm leading-relaxed text-[#3d2c1c]">
                    {latestRun.output}
                  </pre>

                  {latestRun.leads?.length > 0 && (
                    <div className="mt-4">
                      <div className="mb-2 flex items-center justify-between">
                        <h3 className="text-sm font-bold text-[#241a12]">
                          Leads ({latestRun.leads.length})
                        </h3>
                        <button
                          type="button"
                          onClick={() => handleExportLeads(latestRun)}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#67132b] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#7d1a36]"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Export CSV
                        </button>
                      </div>
                      <div className="overflow-x-auto rounded-xl border border-[#ecdcc8]">
                        <table className="w-full min-w-[520px] text-left text-sm">
                          <thead className="bg-[#fdf3e7] text-xs font-bold uppercase tracking-wide text-[#8a6f52]">
                            <tr>
                              <th className="px-3 py-2">Company</th>
                              <th className="px-3 py-2">Website</th>
                              <th className="px-3 py-2">Why it fits</th>
                            </tr>
                          </thead>
                          <tbody>
                            {latestRun.leads.map((lead) => (
                              <tr key={lead.id} className="border-t border-[#f3e8d8]">
                                <td className="px-3 py-2 font-semibold text-[#241a12]">{lead.company}</td>
                                <td className="px-3 py-2 text-[#67132b]">{lead.website}</td>
                                <td className="px-3 py-2 text-[#6b5844]">{lead.why_it_fits}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setRunStatus(latestRun.id, "approved")}
                      className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500"
                    >
                      <Check className="h-3.5 w-3.5" /> Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(latestRun.id);
                        setEditText(latestRun.output);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#67132b] px-4 py-2 text-xs font-bold text-white hover:bg-[#7d1a36]"
                    >
                      <Pencil className="h-3.5 w-3.5" /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setRunStatus(latestRun.id, "rejected")}
                      className="inline-flex items-center gap-1.5 rounded-full bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-500"
                    >
                      <X className="h-3.5 w-3.5" /> Reject
                    </button>
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="flex h-full min-h-64 flex-col items-center justify-center text-center">
              <TrendingUp className="h-10 w-10 text-[#c9a98c]" />
              <p className="mt-3 max-w-xs text-sm text-[#6b5844]">
                Pick an activity, fill the form, and generate your first draft.
                It will appear here for approval.
              </p>
            </div>
          )}
        </section>
      </div>

      {/* History */}
      {runs.length > 1 && (
        <section className="rounded-2xl border border-[#ecdcc8] bg-white/85 p-5 shadow-sm backdrop-blur-sm sm:p-6">
          <h2 className="font-display-serif text-xl font-bold text-[#5c1126]">Run history</h2>
          <ul className="mt-3 divide-y divide-[#f3e8d8]">
            {runs.slice(1).map((run) => (
              <li key={run.id} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
                <span className="font-bold text-[#241a12]">
                  {ACTIVITIES.find((a) => a.id === run.activity)?.title || run.activity}
                </span>
                <span className="capitalize text-[#6b5844]">{run.status}</span>
                <span className="ml-auto text-xs text-[#9b8a76]">
                  {new Date(run.createdAt).toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
