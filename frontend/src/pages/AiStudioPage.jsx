import React, { useEffect, useMemo, useState } from "react";
import {
  Check,
  Download,
  FileText,
  Lightbulb,
  Loader2,
  Mail,
  Megaphone,
  MessageSquareQuote,
  Pencil,
  Presentation,
  Radar,
  UserSearch,
  X,
} from "lucide-react";
import {
  draftOutreachEmail,
  extractErrorMessage,
  gmailComposeUrl,
  listCompetitors,
  runAgentActivity,
} from "../api/client";
import { ExportButtons } from "../components/ExportButtons";
import { estimatedMinutesFor, hasProfile, profileDefaults } from "../lib/researchStore";
import { scanClientPii } from "../lib/piiGuard";
import { CardHeader, Notice, PageHeader, PiiGuardNotice, StatusBadge } from "../components/ui";
import { Markdown } from "../components/Markdown";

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
      { key: "audience", label: "Target customer", type: "text", required: true, profile: "targetAudience", placeholder: "e.g. Solo founders selling online" },
      { key: "constraints", label: "Constraints (optional)", type: "text", advanced: true, placeholder: "e.g. Bootstrapped, no-code MVP in 30 days" },
    ],
  },
  {
    id: "discovery",
    title: "Customer Discovery",
    icon: MessageSquareQuote,
    tagline: "Turn customer feedback into the most common pain points.",
    fields: [
      { key: "feedback", label: "Customer feedback", type: "textarea", required: true, placeholder: "Paste reviews / comments / interview notes here…" },
      { key: "focus", label: "Focus area (optional)", type: "text", advanced: true, placeholder: "e.g. pricing, onboarding, support" },
    ],
  },
  {
    id: "market",
    title: "Market Research",
    icon: Radar,
    tagline: "Competitors, pricing, features and positioning — one brief.",
    fields: [
      { key: "competitors", label: "Competitors", type: "text", required: true, profile: "competitors", placeholder: "Acme Cloud, RivalBase, …" },
      { key: "market", label: "Market / niche", type: "text", required: true, profile: "market", placeholder: "e.g. invoicing tools for freelancers" },
      { key: "focus", label: "Focus (optional)", type: "select", advanced: true, options: ["Full overview", "Pricing & packaging", "Features", "Positioning & messaging"] },
    ],
  },
  {
    id: "leads",
    title: "Lead Generation",
    icon: UserSearch,
    tagline: "Organise target companies against your ICP and export a list.",
    fields: [
      { key: "icp", label: "Ideal customer profile", type: "textarea", required: true, profile: "icp", placeholder: "e.g. Shopify stores doing $10k–$100k/mo, US-based" },
      { key: "companies", label: "Companies to qualify (optional, one per line: Name, Website, Why they fit)", type: "textarea", advanced: true, hint: "Leave blank and the agent finds companies on the web that match your customer profile.", placeholder: "Acme Store, https://acme.example, sells skincare online" },
    ],
  },
  {
    id: "gtm",
    title: "Go-To-Market",
    icon: Megaphone,
    tagline: "Channels, audiences and a launch plan for your product.",
    fields: [
      { key: "product", label: "Product", type: "text", required: true, profile: "product", placeholder: "What are you launching?" },
      { key: "audience", label: "Target audience", type: "text", required: true, profile: "targetAudience", placeholder: "Who should hear about it first?" },
      { key: "goal", label: "First goal", type: "select", advanced: true, options: ["Waitlist signups", "First 100 customers", "Demo bookings", "Community awareness"] },
    ],
  },
  {
    id: "investor",
    title: "Investor Preparation",
    icon: Presentation,
    tagline: "Pitch summary, deck outline and likely investor questions.",
    fields: [
      { key: "product", label: "Product", type: "text", required: true, profile: "product", placeholder: "One-line product description" },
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
          leads.length
            ? `${leads.length} compan${leads.length === 1 ? "y" : "ies"} recorded. Review the table below, verify each website, then export the CSV for your outreach tool.`
            : "Finding companies on the web needs the backend agent, which is not connected. Add companies under More options to qualify your own list.",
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
function defaultsFor(activity, defaults) {
  const out = {};
  for (const f of activity.fields) {
    if (f.profile && defaults[f.profile]) out[f.key] = defaults[f.profile];
  }
  return out;
}

export function AiStudioPage({ initialActivity = "market", onNavigate }) {
  const [activeId, setActiveId] = useState(initialActivity);
  const [defaults, setDefaults] = useState(() => profileDefaults());
  const [profileReady] = useState(() => hasProfile());
  const [inputs, setInputs] = useState(() =>
    defaultsFor(ACTIVITIES.find((a) => a.id === initialActivity) || ACTIVITIES[0], profileDefaults())
  );
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState("");
  const [runs, setRuns] = useState(() => loadRuns());
  const [editingId, setEditingId] = useState(null);
  const [editText, setEditText] = useState("");

  const active = ACTIVITIES.find((a) => a.id === activeId) || ACTIVITIES[0];
  const ActiveIcon = active.icon;

  useEffect(() => {
    saveRuns(runs);
  }, [runs]);

  // Tracked competitors fill the "Competitors" field when the profile has none.
  useEffect(() => {
    if (defaults.competitors) return;
    let cancelled = false;
    Promise.resolve(typeof listCompetitors === "function" ? listCompetitors() : null)
      .then((rows) => {
        if (cancelled || !Array.isArray(rows) || !rows.length) return;
        const names = rows.map((c) => c.name).filter(Boolean).join(", ");
        setDefaults((d) => ({ ...d, competitors: names }));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [defaults.competitors]);

  // Fill empty fields from the profile whenever the activity or defaults change.
  useEffect(() => {
    const fill = defaultsFor(active, defaults);
    setInputs((prev) => {
      const next = { ...prev };
      for (const [k, v] of Object.entries(fill)) {
        if (!String(next[k] || "").trim()) next[k] = v;
      }
      return next;
    });
  }, [active, defaults]);

  const isPrefilled = (f) => !f.advanced && f.profile && Boolean(defaults[f.profile]);
  const upfrontFields = active.fields.filter((f) => !f.advanced && !isPrefilled(f));
  const hiddenFields = active.fields.filter((f) => f.advanced || isPrefilled(f));
  const prefilledCount = active.fields.filter(isPrefilled).length;

  const setField = (key, value) =>
    setInputs((prev) => ({ ...prev, [key]: value }));

  const handleRun = async () => {
    setRunning(true);
    setRunError("");
    const startedAt = Date.now();
    let output = null;
    let leads = null;
    let piiGuardrail = null;
    try {
      if (typeof runAgentActivity === "function") {
        const res = await runAgentActivity({ activity: activeId, inputs });
        output =
          res?.output || res?.result || res?.draft ||
          (res ? JSON.stringify(res, null, 2) : null);
        leads = res?.leads || null;
        piiGuardrail = res?.pii_guardrail || null;
      }
      if (!output) throw new Error("backend not connected");
    } catch (err) {
      if (err?.response?.status === 422) {
        setRunError(extractErrorMessage(err, "Blocked by PII Guardrail."));
        setRunning(false);
        return;
      }
      // Backend not connected yet — local generator keeps the full flow working.
      const sanitizedInputs = {};
      const counts = {};
      for (const [k, v] of Object.entries(inputs)) {
        if (typeof v === "string") {
          const g = scanClientPii(v);
          sanitizedInputs[k] = g.sanitizedText;
          if (g.detected) {
            for (const [et, c] of Object.entries(g.summary.entity_counts)) {
              counts[et] = (counts[et] || 0) + c;
            }
          }
        } else {
          sanitizedInputs[k] = v;
        }
      }
      const local = localGenerate(activeId, sanitizedInputs);
      output = local.output;
      leads = local.leads;
      if (Object.keys(counts).length > 0) {
        piiGuardrail = {
          detected: true,
          action: "redacted",
          mode: "redact",
          total: Object.values(counts).reduce((a, b) => a + b, 0),
          entities: Object.keys(counts),
          entity_counts: counts,
        };
      }
    }
    const run = {
      id: `${Date.now()}`,
      activity: activeId,
      inputs: { ...inputs },
      output,
      leads,
      piiGuardrail,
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

  const renderField = (field) => (
              <div key={field.key}>
                <label htmlFor={`studio-${field.key}`} className="field-label">
                  {field.label}
                  {field.required ? " *" : ""}
                </label>
                {field.hint && <p className="field-hint mb-1.5">{field.hint}</p>}
                {field.type === "textarea" ? (
                  <textarea
                    id={`studio-${field.key}`}
                    rows={4}
                    required={field.required}
                    placeholder={field.placeholder}
                    value={inputs[field.key] || ""}
                    onChange={(e) => setField(field.key, e.target.value)}
                    className="textarea"
                  />
                ) : field.type === "select" ? (
                  <select
                    id={`studio-${field.key}`}
                    value={inputs[field.key] || field.options[0]}
                    onChange={(e) => setField(field.key, e.target.value)}
                    className="select"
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
                    className="input"
                  />
                )}
              </div>
  );

  const [draftingLead, setDraftingLead] = useState(null);
  const [outreachNote, setOutreachNote] = useState("");

  // Writes a cold email and opens it as a Gmail draft. The founder edits and sends it.
  const handleDraftEmail = async (lead) => {
    const win = window.open("", "_blank"); // open now so pop-up blockers allow it
    setDraftingLead(lead.id);
    setOutreachNote("");
    try {
      const draft = await draftOutreachEmail({ company: lead.company, website: lead.website || "", why: lead.why_it_fits || "" });
      const url = gmailComposeUrl({ subject: draft.subject, body: draft.body });
      if (win) win.location.href = url;
      else window.location.assign(url);
      setOutreachNote(`Draft for ${lead.company} opened in Gmail. Review it and add the recipient before sending.`);
    } catch (err) {
      win?.close();
      setOutreachNote(extractErrorMessage(err, "Could not write the email."));
    } finally {
      setDraftingLead(null);
    }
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
    <div className="page">
      <PageHeader
        title="AI Studio"
        description="Pick an activity and press Generate. Your profile fills the details; every draft waits for your approval."
      />

      {!profileReady && (
        <Notice>
          Set up your startup profile once (three questions) and these forms fill themselves in.{" "}
          <button type="button" onClick={() => onNavigate?.("profile")} className="link">
            Set up profile
          </button>
        </Notice>
      )}

      {/* Activity picker */}
      <div role="group" aria-label="Activity" className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {ACTIVITIES.map((a) => {
          const Icon = a.icon;
          const selected = a.id === activeId;
          return (
            <button
              key={a.id}
              type="button"
              onClick={() => setActiveId(a.id)}
              aria-pressed={selected}
              className={`flex cursor-pointer items-start gap-3 rounded-lg border bg-surface p-4 text-left transition-colors ${
                selected ? "border-fg" : "border-line hover:border-line-strong hover:bg-canvas"
              }`}
            >
              <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${selected ? "text-fg" : "text-fg-subtle"}`} aria-hidden="true" />
              <span className="min-w-0">
                <span className="block text-base font-medium text-fg">{a.title}</span>
                <span className="mt-0.5 block text-sm leading-snug text-fg-muted">{a.tagline}</span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Input form */}
        <section className="card">
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <ActiveIcon className="h-4 w-4 text-fg-muted" aria-hidden="true" />
                {active.title}
              </span>
            }
          />
          <form
            className="card-body space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (canRun && !running) handleRun();
            }}
          >
            {upfrontFields.length === 0 && (
              <p className="text-sm text-fg-muted">
                Everything this needs is already in your profile. Press Generate, or check the details below.
              </p>
            )}
            {upfrontFields.map(renderField)}
            {hiddenFields.length > 0 && (
              <details className="rounded-md border border-line">
                <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-fg">
                  {prefilledCount > 0
                    ? `Filled from your profile (${prefilledCount}) and more options`
                    : "More options"}
                </summary>
                <div className="space-y-4 border-t border-line p-3">{hiddenFields.map(renderField)}</div>
              </details>
            )}
            <div className="pt-1">
              <button type="submit" disabled={!canRun || running} className="btn btn-primary">
                {running && <Loader2 className="animate-spin" aria-hidden="true" />}
                {running ? "Generating…" : "Generate draft"}
              </button>
            </div>
            {runError && <Notice tone="danger" role="alert">{runError}</Notice>}
          </form>
        </section>

        {/* Result / skeleton */}
        <section className="card">
          {running ? (
            <div role="status" aria-busy="true" className="card-body space-y-3">
              <span className="sr-only">Generating draft…</span>
              <div className="skeleton h-5 w-48" aria-hidden="true" />
              {[100, 92, 96, 70, 88, 60].map((w, i) => (
                <div key={i} className="skeleton h-3.5" style={{ width: `${w}%` }} aria-hidden="true" />
              ))}
            </div>
          ) : latestRun ? (
            <>
              <CardHeader
                title={`Draft — ${ACTIVITIES.find((a) => a.id === latestRun.activity)?.title || latestRun.activity}`}
                actions={<StatusBadge status={latestRun.status} label={latestRun.status} />}
              />

              {editingId === latestRun.id ? (
                <div className="card-body space-y-3">
                  <textarea
                    aria-label="Edit draft output"
                    rows={14}
                    value={editText}
                    onChange={(e) => setEditText(e.target.value)}
                    className="textarea font-mono text-sm"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setRunStatus(latestRun.id, "edited", editText);
                        setEditingId(null);
                      }}
                      className="btn btn-primary btn-sm"
                    >
                      Save &amp; approve edit
                    </button>
                    <button type="button" onClick={() => setEditingId(null)} className="btn btn-secondary btn-sm">
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="card-body space-y-4">
                    {latestRun.piiGuardrail?.detected && <PiiGuardNotice guard={latestRun.piiGuardrail} />}
                    <Markdown>{latestRun.output}</Markdown>

                    {latestRun.leads?.length > 0 && (
                      <div>
                        <div className="mb-2 flex items-center justify-between">
                          <h3 className="text-sm font-medium text-fg">Leads ({latestRun.leads.length})</h3>
                          <button
                            type="button"
                            onClick={() => handleExportLeads(latestRun)}
                            className="btn btn-secondary btn-sm"
                          >
                            <Download aria-hidden="true" />
                            Export CSV
                          </button>
                        </div>
                        <div className="overflow-x-auto rounded-md border border-line">
                          <table className="table min-w-[520px]">
                            <thead>
                              <tr>
                                <th scope="col">Company</th>
                                <th scope="col">Website</th>
                                <th scope="col">Why it fits</th>
                                <th scope="col"><span className="sr-only">Outreach</span></th>
                              </tr>
                            </thead>
                            <tbody>
                              {latestRun.leads.map((lead) => (
                                <tr key={lead.id}>
                                  <td className="font-medium">{lead.company}</td>
                                  <td className="font-mono text-xs text-fg-muted">{lead.website}</td>
                                  <td className="text-fg-muted">{lead.why_it_fits}</td>
                                  <td className="text-right">
                                    <button
                                      type="button"
                                      disabled={draftingLead === lead.id}
                                      onClick={() => handleDraftEmail(lead)}
                                      className="btn btn-ghost btn-sm whitespace-nowrap"
                                    >
                                      {draftingLead === lead.id ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Mail aria-hidden="true" />}
                                      Draft email
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        {outreachNote && <p role="status" className="mt-2 text-sm text-fg-muted">{outreachNote}</p>}
                        {(latestRun.status === "approved" || latestRun.status === "edited") && (
                          <div className="mt-3">
                            <ExportButtons
                              title="SignalDesk leads"
                              rows={[
                                ["Company", "Website", "Why it fits", "ICP match"],
                                ...latestRun.leads.map((l) => [l.company, l.website, l.why_it_fits, l.icp_match]),
                              ]}
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="card-footer">
                    <button
                      type="button"
                      onClick={() => setRunStatus(latestRun.id, "approved")}
                      className="btn btn-primary btn-sm"
                    >
                      <Check aria-hidden="true" /> Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(latestRun.id);
                        setEditText(latestRun.output);
                      }}
                      className="btn btn-secondary btn-sm"
                    >
                      <Pencil aria-hidden="true" /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setRunStatus(latestRun.id, "rejected")}
                      className="btn btn-danger btn-sm"
                    >
                      <X aria-hidden="true" /> Reject
                    </button>
                  </div>
                </>
              )}
            </>
          ) : (
            <div className="flex h-full min-h-64 flex-col items-center justify-center p-6 text-center">
              <FileText className="h-6 w-6 text-fg-subtle" aria-hidden="true" />
              <p className="mt-3 text-base font-medium text-fg">No draft yet</p>
              <p className="mt-1 max-w-xs text-sm text-fg-muted">
                Pick an activity, fill in the form and generate a draft. It will appear here for approval.
              </p>
            </div>
          )}
        </section>
      </div>

      {/* History */}
      {runs.length > 1 && (
        <section className="card overflow-hidden">
          <CardHeader title="Run history" />
          <ul className="list">
            {runs.slice(1).map((run) => (
              <li key={run.id} className="list-row flex flex-wrap items-center gap-3 text-sm">
                <span className="font-medium text-fg">
                  {ACTIVITIES.find((a) => a.id === run.activity)?.title || run.activity}
                </span>
                <StatusBadge status={run.status} label={run.status} />
                <span className="ml-auto text-xs text-fg-subtle">{new Date(run.createdAt).toLocaleString()}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
