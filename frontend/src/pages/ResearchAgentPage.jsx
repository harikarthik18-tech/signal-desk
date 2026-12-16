import React, { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  Loader2,
  MessageSquare,
  Play,
  RotateCcw,
  Square,
} from "lucide-react";
import {
  cancelResearchWorkflow,
  getResearchWorkflow,
  runAgentActivity,
  startResearchWorkflow,
} from "../api/client";
import { CardHeader, Notice, PageHeader } from "../components/ui";
import { ALL_LOCATIONS, COUNTRIES, REGIONS } from "../lib/countries";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
import {
  estimatedMinutesFor,
  hasProfile,
  loadProfile,
  loadRuns,
  saveRuns,
} from "../lib/researchStore";
import { Markdown } from "../components/Markdown";

const STEPS = [
  "Understand the research objective",
  "Identify the information required",
  "Collect relevant public information",
  "Analyze the collected information",
  "Identify market trends",
  "Identify competitors",
  "Identify customer problems",
  "Discover potential opportunities",
  "Generate findings with source references",
  "Send findings to the Human Review Center",
];

function localResearchOutput(inputs) {
  const sources = String(inputs.sourceUrls || "")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  const domains = sources.map((u) => {
    try {
      return new URL(u.startsWith("http") ? u : `https://${u}`).hostname;
    } catch {
      return u;
    }
  });
  return [
    `RESEARCH FINDINGS — ${inputs.topic}`,
    `Startup: ${inputs.startupName} · Industry: ${inputs.industry} · Location: ${inputs.targetLocation}`,
    `Audience: ${inputs.targetAudience}`,
    "",
    "OBJECTIVE (Step 1–2)",
    inputs.objective || inputs.topic,
    "",
    "MARKET TRENDS (Step 5)",
    `• Demand signals to verify for ${inputs.industry} in ${inputs.targetLocation || "your target location"}: search interest, new entrants, pricing changes University-style — record each with a source URL and date before trusting it.`,
    "• Treat every number below as a hypothesis until a source backs it.",
    "",
    "COMPETITORS (Step 6)",
    domains.length
      ? domains.map((d) => `• ${d}`).join("\n")
      : "• No source URLs provided yet — add competitor pages in Competitor Analysis so scans collect evidence automatically. (Missing information)",
    "",
    "CUSTOMER PROBLEMS (Step 7)",
    `• Interview ${inputs.targetAudience || "target customers"} about: current workaround, cost of the problem, what they tried already.`,
    "• Paste real feedback into Customer Insights to group problems with evidence quotes.",
    "",
    "OPPORTUNITIES (Step 8)",
    "• Underserved segment: the audience above, specifically where current solutions are expensive, complex, or missing a feature they request repeatedly.",
    "• Validate before building: 5 problem interviews + one landing-page test.",
    "",
    "SOURCES",
    sources.length ? sources.map((u) => `• ${u}`).join("\n") : "• None provided — findings above are a research plan, not collected evidence.",
    "",
    inputs.instructions ? `ADDITIONAL INSTRUCTIONS APPLIED\n${inputs.instructions}` : "",
    "",
    "LIMITATIONS: Local draft generated from your inputs only. Connect the backend agent (POST /api/agent/run) for source-backed analysis of live public pages.",
  ].filter(Boolean).join("\n");
}

export function ResearchAgentPage({ onNavigate }) {
  const [form, setForm] = useState(() => {
    const p = loadProfile();
    return {
      topic: "",
      startupName: p.startupName || "",
      industry: p.industry || "",
      targetLocation: p.targetLocation || "",
      targetAudience: p.targetAudience || "",
      objective: "",
      instructions: "",
      sourceUrls: "",
    };
  });
  const [profileReady] = useState(() => hasProfile());
  const [status, setStatus] = useState("idle"); // idle|running|done|stopped|error
  const [stepIdx, setStepIdx] = useState(-1);
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");
  const [sourceCount, setSourceCount] = useState(0);
  const [aiSeconds, setAiSeconds] = useState(0);
  const [lastInputs, setLastInputs] = useState(null);
  const timerRef = useRef(null);
  const cancelledRef = useRef(false);
  const workflowIdRef = useRef(null);

  useEffect(() => () => {
    if (timerRef.current) clearInterval(timerRef.current);
  }, []);

  const setField = (k, v) => setForm((prev) => ({ ...prev, [k]: v }));

  const stopTimer = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const handleStop = () => {
    cancelledRef.current = true;
    stopTimer();
    if (workflowIdRef.current && typeof cancelResearchWorkflow === "function") {
      cancelResearchWorkflow(workflowIdRef.current).catch(() => {});
    }
    setStatus("stopped");
    setError("Research stopped by you. Partial steps above were not saved as findings.");
  };

  const handleRun = async (inputsToUse) => {
    const inputs = inputsToUse || form;
    cancelledRef.current = false;
    setStatus("running");
    setError("");
    setOutput("");
    setStepIdx(0);
    setLastInputs(inputs);
    const started = Date.now();
    timerRef.current = setInterval(() => {
      setStepIdx((prev) => Math.min(prev + 1, STEPS.length - 1));
    }, 650);

    let text = null;
    // Prefer the Temporal workflow when enabled; any failure (including
    // the default 503 while TEMPORAL_ENABLED=false) falls through to the
    // agent endpoint / local generator below.
    try {
      if (typeof startResearchWorkflow === "function") {
        const started = await startResearchWorkflow(inputs);
        workflowIdRef.current = started?.workflow_id || null;
        const deadline = Date.now() + 90000;
        while (workflowIdRef.current && !cancelledRef.current && Date.now() < deadline) {
          await sleep(2000);
          const state = await getResearchWorkflow(workflowIdRef.current);
          if (state?.output) {
            text = state.output;
            break;
          }
          if (state?.status && !["running", "awaiting_review"].includes(state.status)) break;
        }
      }
    } catch {
      text = null; // fall through to existing paths
    }
    if (cancelledRef.current) return;
    try {
      if (!text && typeof runAgentActivity === "function") {
        const res = await runAgentActivity({ activity: "research", inputs });
        text = res?.output || res?.result || res?.draft || null;
      }
      if (!text) throw new Error("backend not connected");
    } catch {
      text = localResearchOutput(inputs);
    }
    stopTimer();
    if (cancelledRef.current) return;

    const seconds = Math.round((Date.now() - started) / 1000);
    setAiSeconds(seconds);
    setStepIdx(STEPS.length - 1);
    setOutput(text);
    setSourceCount(
      String(inputs.sourceUrls || "").split("\n").map((s) => s.trim()).filter(Boolean).length
    );
    setStatus("done");

    const run = {
      id: `${Date.now()}`,
      activity: "research",
      inputs: { ...inputs },
      output: text,
      leads: null,
      status: "draft",
      createdAt: new Date().toISOString(),
      aiSeconds: seconds,
      estimatedMinutes: estimatedMinutesFor("research"),
      reviewedAt: null,
      reviewSeconds: null,
    };
    saveRuns([run, ...loadRuns()]);
  };

  const field = (key, label, { textarea = false, required = true, placeholder = "", mono = false } = {}) => (
    <div>
      <label htmlFor={`research-${key}`} className="field-label">
        {label}
        {required ? " *" : ""}
      </label>
      {textarea ? (
        <textarea
          id={`research-${key}`}
          rows={3}
          required={required}
          placeholder={placeholder}
          value={form[key]}
          onChange={(e) => setField(key, e.target.value)}
          className={`textarea${mono ? " font-mono text-sm" : ""}`}
        />
      ) : (
        <input
          id={`research-${key}`}
          type="text"
          required={required}
          placeholder={placeholder}
          value={form[key]}
          onChange={(e) => setField(key, e.target.value)}
          className="input"
        />
      )}
    </div>
  );

  const findingsCount = output ? output.split("\n").filter((l) => l.trim().startsWith("•")).length : 0;

  return (
    <div className="page">
      <PageHeader
        title="AI Research Agent"
        description="Ask one question. The agent researches it in 10 steps, cites its sources and sends the findings to you for approval."
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card">
          <CardHeader title="Research task" />
          <form
            className="card-body space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (status !== "running") handleRun(form);
            }}
          >
            {field("topic", "What do you want to find out?", {
              textarea: true,
              placeholder: "e.g. Is there demand for an invoicing tool for freelancers in India, and who already sells one?",
            })}
            {!profileReady && (
              <p className="field-hint">
                Tip: set up your{" "}
                <button type="button" onClick={() => onNavigate?.("profile")} className="link">
                  startup profile
                </button>{" "}
                once and the agent uses it for every task.
              </p>
            )}
            <details className="rounded-md border border-line">
              <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-fg">
                {profileReady ? "Filled from your profile, and more options" : "More options"}
              </summary>
              <div className="space-y-4 border-t border-line p-3">
                <div className="grid gap-4 sm:grid-cols-2">
                  {field("startupName", "Startup name", { required: false })}
                  {field("industry", "Industry", { required: false })}
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="research-targetLocation" className="field-label">
                      Target location
                    </label>
                    <select
                      id="research-targetLocation"
                      value={form.targetLocation}
                      onChange={(e) => setField("targetLocation", e.target.value)}
                      className="select"
                    >
                      <option value="">Select country / region…</option>
                      {form.targetLocation && !ALL_LOCATIONS.includes(form.targetLocation) && (
                        <option value={form.targetLocation}>{form.targetLocation}</option>
                      )}
                      <optgroup label="Regions">
                        {REGIONS.map((r) => (
                          <option key={r} value={r}>{r}</option>
                        ))}
                      </optgroup>
                      <optgroup label="Countries">
                        {COUNTRIES.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </optgroup>
                    </select>
                  </div>
                  {field("targetAudience", "Target audience", { required: false })}
                </div>
                {field("objective", "What decision will this support?", { textarea: true, required: false, placeholder: "e.g. Whether to build for India first" })}
                {field("instructions", "Additional instructions", { textarea: true, required: false, placeholder: "Anything the agent must focus on or avoid…" })}
                {field("sourceUrls", "Source URLs (optional, one per line)", { textarea: true, required: false, placeholder: "https://competitor.example/pricing", mono: true })}
              </div>
            </details>

            <div className="flex flex-wrap gap-2 pt-1">
              {status !== "running" ? (
                <button type="submit" className="btn btn-primary">
                  <Play aria-hidden="true" />
                  Start research
                </button>
              ) : (
                <button type="button" onClick={handleStop} className="btn btn-secondary">
                  <Square aria-hidden="true" /> Stop task
                </button>
              )}
              {lastInputs && status !== "running" && (
                <button type="button" onClick={() => handleRun(lastInputs)} className="btn btn-secondary">
                  <RotateCcw aria-hidden="true" /> Retry
                </button>
              )}
              <button type="button" onClick={() => onNavigate?.("chat")} className="btn btn-ghost">
                <MessageSquare aria-hidden="true" /> Open Research Chat
              </button>
            </div>
          </form>
        </section>

        <section className="card">
          <CardHeader
            title="Workflow progress"
            actions={
              <span className="text-sm text-fg-muted">
                Status: <span className="font-medium capitalize text-fg">{status}</span>
              </span>
            }
          />
          <div className="card-body">
            {status === "done" && (
              <p className="mb-4 text-sm text-fg-muted">
                {aiSeconds}s · {sourceCount} source(s) · {findingsCount} finding line(s)
              </p>
            )}

            <ol className="space-y-2.5" aria-label="Workflow steps">
              {STEPS.map((label, i) => {
                const complete = status === "done" || i < stepIdx;
                const current = status === "running" && i === stepIdx;
                return (
                  <li key={label} className="flex items-center gap-3 text-sm" aria-current={current ? "step" : undefined}>
                    {complete ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-label="Complete" />
                    ) : current ? (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin text-fg" aria-label="In progress" />
                    ) : (
                      <span
                        className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-line-strong text-[10px] font-medium text-fg-subtle"
                        aria-hidden="true"
                      >
                        {i + 1}
                      </span>
                    )}
                    <span className={i <= stepIdx && status !== "idle" ? "text-fg" : "text-fg-muted"}>{label}</span>
                  </li>
                );
              })}
            </ol>

            {error && (
              <div className="mt-4">
                <Notice tone="warning" role="alert">
                  {error}
                </Notice>
              </div>
            )}

            {output && status === "done" && (
              <div className="mt-5 space-y-3">
                <Markdown className="max-h-[32rem] overflow-y-auto">{output}</Markdown>
                <button type="button" onClick={() => onNavigate?.("reviews")} className="btn btn-primary">
                  Send to Human Review Center
                  <ArrowRight aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
