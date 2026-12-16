import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Bot,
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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
import {
  estimatedMinutesFor,
  loadProfile,
  loadRuns,
  saveRuns,
} from "../lib/researchStore";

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

const FIELD_CLASS =
  "w-full rounded-xl border border-[#ddc9ae] bg-[#fdfaf3] px-3.5 py-2.5 text-sm text-[#241a12] placeholder-[#9b8a76] focus:border-[#67132b] focus:outline-none";
const LABEL_CLASS = "mb-1.5 block text-sm font-bold text-[#241a12]";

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
    inputs.objective,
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

  const field = (key, label, { textarea = false, required = true, placeholder = "" } = {}) => (
    <div>
      <label htmlFor={`research-${key}`} className={LABEL_CLASS}>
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
          className={FIELD_CLASS}
        />
      ) : (
        <input
          id={`research-${key}`}
          type="text"
          required={required}
          placeholder={placeholder}
          value={form[key]}
          onChange={(e) => setField(key, e.target.value)}
          className={FIELD_CLASS}
        />
      )}
    </div>
  );

  const findingsCount = output ? output.split("\n").filter((l) => l.trim().startsWith("•")).length : 0;

  return (
    <div className="space-y-6 text-[#241a12]">
      <div>
        <h1 className="font-display-serif flex items-center gap-3 text-3xl font-bold tracking-tight text-[#5c1126] sm:text-4xl">
          <Bot className="h-8 w-8" />
          AI Research Agent
        </h1>
        <p className="mt-2 max-w-2xl text-[15px] text-[#6b5844]">
          Create a research task — the agent works through 10 steps, collects
          sources, and sends findings to the Human Review Center for your approval.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-[#ecdcc8] bg-white/85 p-5 shadow-sm backdrop-blur-sm sm:p-6">
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (status !== "running") handleRun(form);
            }}
          >
            {field("topic", "Research topic", { placeholder: "e.g. Invoicing tools for freelancers in India" })}
            <div className="grid gap-4 sm:grid-cols-2">
              {field("startupName", "Startup name")}
              {field("industry", "Industry")}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {field("targetLocation", "Target location")}
              {field("targetAudience", "Target audience")}
            </div>
            {field("objective", "Research objective", { textarea: true, placeholder: "What decision will this research support?" })}
            {field("instructions", "Additional instructions", { textarea: true, required: false, placeholder: "Anything the agent must focus on or avoid…" })}
            {field("sourceUrls", "Source URLs (optional, one per line)", { textarea: true, required: false, placeholder: "https://competitor.example/pricing" })}

            <div className="flex flex-wrap gap-2 pt-1">
              {status !== "running" ? (
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 rounded-full bg-[#67132b] px-6 py-3 text-sm font-bold text-white shadow-lg shadow-[#67132b]/25 transition hover:bg-[#7d1a36]"
                >
                  <Play className="h-4 w-4" />
                  Start research
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStop}
                  className="inline-flex items-center gap-2 rounded-full bg-[#241a12] px-6 py-3 text-sm font-bold text-white hover:opacity-90"
                >
                  <Square className="h-4 w-4" /> Stop task
                </button>
              )}
              {lastInputs && status !== "running" && (
                <button
                  type="button"
                  onClick={() => handleRun(lastInputs)}
                  className="inline-flex items-center gap-2 rounded-full border border-[#67132b] px-5 py-3 text-sm font-bold text-[#67132b] transition hover:bg-[#67132b] hover:text-white"
                >
                  <RotateCcw className="h-4 w-4" /> Retry
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate?.("chat")}
                className="inline-flex items-center gap-2 rounded-full border border-[#ddc9ae] bg-white px-5 py-3 text-sm font-bold text-[#3d2c1c] transition hover:border-[#67132b]"
              >
                <MessageSquare className="h-4 w-4" /> Open Research Chat
              </button>
            </div>
          </form>
        </section>

        <section className="rounded-2xl border border-[#ecdcc8] bg-white/85 p-5 shadow-sm backdrop-blur-sm sm:p-6">
          <h2 className="font-display-serif text-xl font-bold text-[#5c1126]">Workflow progress</h2>
          <p className="mt-1 text-sm capitalize text-[#6b5844]">
            Status: <span className="font-bold text-[#241a12]">{status}</span>
            {status === "done" && ` · ${aiSeconds}s · ${sourceCount} source(s) · ${findingsCount} finding line(s)`}
          </p>

          <ol className="mt-5 space-y-2.5">
            {STEPS.map((label, i) => (
              <li key={label} className="flex items-center gap-3 text-sm">
                {status === "done" || i < stepIdx ? (
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                ) : status === "running" && i === stepIdx ? (
                  <Loader2 className="h-5 w-5 shrink-0 animate-spin text-[#67132b]" />
                ) : (
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[#ddc9ae] text-[10px] font-bold text-[#9b8a76]">
                    {i + 1}
                  </span>
                )}
                <span className={i <= stepIdx && status !== "idle" ? "font-semibold text-[#241a12]" : "text-[#6b5844]"}>
                  {label}
                </span>
              </li>
            ))}
          </ol>

          {error && (
            <p role="alert" className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
            </p>
          )}

          {output && status === "done" && (
            <div className="mt-5">
              <pre className="max-h-96 overflow-y-auto whitespace-pre-wrap break-words rounded-xl bg-[#fdfaf3] p-4 font-sans text-sm leading-relaxed text-[#3d2c1c]">
                {output}
              </pre>
              <button
                type="button"
                onClick={() => onNavigate?.("reviews")}
                className="mt-3 rounded-full bg-[#67132b] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#7d1a36]"
              >
                Send to Human Review Center →
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
