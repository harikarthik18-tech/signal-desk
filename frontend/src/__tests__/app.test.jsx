import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import * as apiClient from "../api/client";

vi.mock("../api/client", async () => {
  const actual = await vi.importActual("../api/client");
  return {
    ...actual,
    loginUser: vi.fn(),
    loginDemo: vi.fn(),
    logoutUser: vi.fn().mockResolvedValue(),
    registerUser: vi.fn(),
    fetchCurrentUser: vi.fn(),
    updateCurrentUser: vi.fn(),
    changePassword: vi.fn(),
    listProjects: vi.fn(),
    createProject: vi.fn(),
    updateProject: vi.fn(),
    openProject: vi.fn().mockResolvedValue({}),
    deleteProject: vi.fn(),
    restoreProject: vi.fn(),
    duplicateProject: vi.fn(),
    getIntake: vi.fn(),
    answerIntake: vi.fn(),
    restartIntake: vi.fn(),
    undoIntake: vi.fn(),
    chatEdit: vi.fn(),
    getProfile: vi.fn(),
    updateProfile: vi.fn(),
    getProfileHistory: vi.fn(),
    revertProfileField: vi.fn(),
    listConnectors: vi.fn(),
    connectConnector: vi.fn(),
    updateConnector: vi.fn(),
    disconnectConnector: vi.fn(),
    localeRegionHint: vi.fn(() => "France"),
    startRun: vi.fn(),
    listRuns: vi.fn(),
    getRun: vi.fn(),
    patchRun: vi.fn(),
    getRunSource: vi.fn(),
    editRunPlan: vi.fn(),
    rerunRun: vi.fn(),
    sendRunMessage: vi.fn(),
    editRunMessage: vi.fn(),
    deleteRunMessage: vi.fn(),
    rememberInsight: vi.fn(),
    streamRun: vi.fn(),
    reviewRun: vi.fn(),
    patchFinding: vi.fn(),
    challengeFinding: vi.fn(),
    getReport: vi.fn(),
    patchReport: vi.fn(),
    deliverReport: vi.fn(),
    deleteRun: vi.fn(),
    restoreRun: vi.fn(),
    compareRuns: vi.fn(),
    deleteAccount: vi.fn(),
    downloadReport: vi.fn(),
    exportAccountData: vi.fn(),
    getTelegramStatus: vi.fn().mockResolvedValue({ configured: true, linked: false, bot_username: "habibiDesk_bot", chat_id_masked: null }),
    createTelegramLink: vi.fn(),
    unlinkTelegram: vi.fn(),
    sendAssistantMessage: vi.fn(),
    listConversations: vi.fn().mockResolvedValue([]),
    getConversation: vi.fn(),
    renameConversation: vi.fn(),
    deleteConversation: vi.fn(),
    listMemories: vi.fn().mockResolvedValue([]),
    addMemory: vi.fn(),
    updateMemory: vi.fn(),
    deleteMemory: vi.fn(),
    fetchIntegrationStatus: vi.fn().mockResolvedValue([]),
    exportToIntegration: vi.fn(),
    fetchKnowledgeSummary: vi.fn().mockResolvedValue({
      conversations: 0,
      messages: 0,
      memories: 0,
      by_kind: {},
      embedding_provider: "none",
    }),
  };
});

const NOW = new Date().toISOString();
const project = (id, name, extra = {}) => ({
  id,
  name,
  status: "active",
  deleted_at: null,
  last_opened_at: NOW,
  created_at: NOW,
  updated_at: NOW,
  ...extra,
});
const ADA = { id: 1, email: "ada@example.com", full_name: "Ada Lovelace", is_active: true, is_demo: false, created_at: NOW };

async function logInAs(user = ADA) {
  apiClient.loginUser.mockResolvedValue({ access_token: "jwt", token_type: "bearer", user });
  render(<App />);
  fireEvent.click((await screen.findAllByRole("button", { name: "Log In" }))[0]);
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: user.email } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "StrongPass123!" } });
  fireEvent.click(screen.getByRole("button", { name: "Log In" }));
}

const ideaView = {
  status: "in_progress",
  step: "idea",
  question: { text: "Hi Ada! 👋 What are you building? One or two sentences is perfect.", chips: ["An AI note-taker for therapists in France"], skippable: false },
  transcript: [{ role: "assistant", text: "Hi Ada! 👋 What are you building? One or two sentences is perfect.", kind: "question" }],
  progress: { current: 1, total: 8 },
  typed_answers: 0,
  errors: [],
  profile: null,
  connectors: null,
};
const field = (f, label, value, extra = {}) => ({
  field: f, label, kind: "text", options: [], value, source: value == null ? null : "said", confidence: 1, version: value == null ? 0 : 1, updated_at: NOW, ...extra,
});
const NOTION = {
  type: "notion", name: "Notion", purpose: "learn", description: "Pitch notes.", reads: "Only shared pages.", never: "Never edits pages.",
  fields: [
    { key: "token", label: "Integration token", placeholder: "secret_…", secret: true, required: true, kind: "token" },
    { key: "page_url", label: "Page to read (optional)", placeholder: "https://www.notion.so/…", secret: false, required: false, kind: "url" },
  ],
  status: "not_connected", settings: {}, has_credentials: false, credential_hint: null, connected_at: null,
};

const SECTION_META = (count, verified) => ({ status: "done", count, verified, sources: 2, confidence: verified >= 1 ? "medium" : "low", note: "" });
const RUN = {
  id: 50, project_id: 2, title: "Analysis #1", status: "completed", pinned: false, plan_pause: false,
  counts: { market: 2, competitors: 1, customers: 1, opportunities: 0, risks: 1 }, pending_review: 5,
  created_at: NOW, started_at: NOW, finished_at: NOW,
  plan: {
    questions: [{ text: "How big is the therapy notes market in France?", section: "market" }],
    competitors: [{ name: "TheraDoc", url: "" }],
    queries: [{ q: "therapy notes market France", sections: ["market"] }],
    origin: "ai", edited: false,
  },
  stages: {
    context: { status: "done", ms: 300, info: { memories: 1, documents: 0 } },
    plan: { status: "done", ms: 2100, info: { questions: 1, competitors: 1, source: "ai" } },
    research: { status: "done", ms: 9000, info: { sources: 2, pages_read: 2 } },
    analyze: { status: "done", ms: 30000 },
    verify: { status: "done", ms: 50, info: { verified: 3, unverified: 2 } },
    critique: { status: "done", ms: 4000, info: { source: "ai" } },
  },
  sections: {
    market: SECTION_META(2, 1), competitors: SECTION_META(1, 1), customers: SECTION_META(1, 1),
    opportunities: { status: "unavailable", count: 0, note: "AI summary unavailable. The sources we read are listed below." },
    risks: SECTION_META(1, 0),
  },
  critique: {
    headline: "Therapists lose hours to notes; pricing is unproven.",
    devils_advocate: ["Therapists may not trust AI with session data."],
    unknowns: ["Willingness to pay"],
    questions_for_you: ["Which therapists will you interview first?"],
    memory_suggestions: ["TheraDoc charges 49 euros per month"],
  },
  timings: { total: { ms: 95000 } },
  usage: { calls: 7, searches: 5, fetches: 9, tokens_estimated: 21000 },
  sources: [
    { id: 1, ref: 1, kind: "web", url: "https://www.health.example/notes", title: "Therapy notes study", snippet: "", fetched: true, sections: ["market", "opportunities"] },
    { id: 2, ref: 2, kind: "web", url: "https://theradoc.example/pricing", title: "TheraDoc pricing", snippet: "", fetched: true, sections: ["competitors"] },
  ],
  findings: [
    { id: 1, section: "market", claim: "Therapists spend up to ten hours a week on notes.", quote: "spend up to ten hours every week writing session notes", source_ref: 1, confidence: "high", verified: "verified", decision: "pending", edited_text: null, detail: {} },
    { id: 2, section: "market", claim: "Therapists dislike paperwork.", quote: "therapists hate paperwork", source_ref: 1, confidence: "low", verified: "unverified", decision: "pending", edited_text: null, detail: {} },
    { id: 3, section: "competitors", claim: "TheraDoc sells automatic summaries.", quote: "TheraDoc charges 49 euros per month", source_ref: 2, confidence: "high", verified: "verified", decision: "pending", edited_text: null,
      detail: { name: "TheraDoc", url: "https://www.theradoc.example/realtime/launch-pricing-model-at-%E2%82%B949-per-month", pricing: "49 €/month", relevance: "Bigger team; compete on French compliance." } },
    { id: 4, section: "customers", claim: "Notes eat evenings.", quote: "writing session notes by hand", source_ref: 1, confidence: "medium", verified: "verified", decision: "pending", edited_text: null, detail: {} },
    { id: 5, section: "risks", claim: "Health data must be hosted with HDS.", quote: "", source_ref: 1, confidence: "medium", verified: "source_only", decision: "pending", edited_text: null, detail: {} },
  ],
  messages: [],
  decisions: { pending: 5, kept: 0, edited: 0, dropped: 0 },
  review_state: "not_started",
};
const REPORT = {
  ...RUN, pending_review: 0, review_state: "reviewed", report_approved_at: null, report_exported_at: null,
  markdown: "# TheraNote: research brief\n\nPrepared for Ada Lovelace, TheraNote\n\n## Market\n\n- Therapists spend up to ten hours a week on notes. [1]\n\n## Decision log\n\n- Dropped: 1 finding (Market 1).",
  edited: false, stale: false, deliver_to: ["slack"],
};
const conflict = (detail) => Object.assign(new Error(detail), { response: { status: 409, data: { detail } } });

const sidebar = () => screen.getAllByRole("navigation", { name: "Primary Navigation" })[0];
const findSidebar = async () => (await screen.findAllByRole("navigation", { name: "Primary Navigation" }))[0];

describe("SignalDesk v4 shell", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.clearAllMocks();
    apiClient.openProject.mockResolvedValue({});
    apiClient.listConversations.mockResolvedValue([]);
    apiClient.listMemories.mockResolvedValue([]);
    apiClient.getIntake.mockResolvedValue(ideaView);
    apiClient.localeRegionHint.mockReturnValue("France");
    apiClient.listRuns.mockResolvedValue([]);
    apiClient.streamRun.mockResolvedValue(undefined);
    apiClient.startRun.mockResolvedValue({ id: 50, status: "queued" });
    apiClient.getRun.mockResolvedValue(RUN);
    apiClient.getReport.mockRejectedValue(conflict("Review the 5 remaining findings first."));
  });

  const openWithRun = async (run = RUN) => {
    apiClient.listProjects.mockResolvedValue([project(2, "TheraNote")]);
    apiClient.getIntake.mockResolvedValue({ ...ideaView, status: "complete", step: "done", question: null });
    apiClient.listRuns.mockResolvedValue([{ ...run, id: 50 }]);
    apiClient.getRun.mockResolvedValue(run);
    await logInAs();
    return findSidebar();
  };

  it("shows the landing page first; sign-up asks only name, email and password; demo is offered", async () => {
    render(<App />);
    await waitFor(() => expect(screen.getByRole("heading", { name: /SignalDesk/i })).toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Try the demo" })).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: /Get Started/i })[0]);
    expect(screen.getByRole("button", { name: "Sign Up" })).toBeInTheDocument();
    expect(screen.getByLabelText("Full name")).toBeRequired();
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
    expect(screen.getAllByRole("textbox").length + document.querySelectorAll("input[type=password]").length).toBe(3);
    expect(screen.getByRole("button", { name: /Try the demo/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Continue with Google/i })).toBeNull();
  });

  it("opens the last-used project with the new sidebar and no old pages", async () => {
    apiClient.listProjects.mockResolvedValue([project(2, "TheraNote"), project(1, "PetPal")]);
    await logInAs();

    expect(await screen.findByRole("button", { name: /Current project: TheraNote/ })).toBeInTheDocument();
    const nav = within(sidebar());
    for (const label of [
      "Chat", "Overview", "Market", "Competitors", "Customer Insights", "Opportunities", "Risks",
      "Review", "Report", "History", "What I know", "Knowledge Hub", "Connectors",
    ]) {
      expect(nav.getByRole("button", { name: label })).toBeInTheDocument();
    }
    for (const gone of ["Dashboard", "Meeting Notes", "Integrations", "Settings", "My Startup Profile", "Saved Research", "AI Research Agent"]) {
      expect(nav.queryByRole("button", { name: gone })).toBeNull();
    }
    // No global search bar or notification bell any more.
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Notifications" })).toBeNull();
    // Before any analysis, result views offer the one-click run.
    fireEvent.click(nav.getByRole("button", { name: "Competitors" }));
    expect(await screen.findByText("No analysis yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Run the analysis/ })).toBeInTheDocument();
    expect(screen.getByLabelText("Locked until reviewed")).toBeInTheDocument();
  });

  it("creates a first project automatically for a brand-new founder", async () => {
    apiClient.listProjects.mockResolvedValue([]);
    apiClient.createProject.mockResolvedValue(project(7, "Untitled project"));
    await logInAs();
    expect(await screen.findByRole("button", { name: /Current project: Untitled project/ })).toBeInTheDocument();
    expect(apiClient.createProject).toHaveBeenCalledWith({});
  });

  it("switches, creates, renames, deletes and undoes from the project switcher", async () => {
    apiClient.listProjects.mockResolvedValue([project(2, "TheraNote"), project(1, "PetPal")]);
    apiClient.createProject.mockResolvedValue(project(3, "Untitled project"));
    apiClient.updateProject.mockResolvedValue(project(3, "ShipFast"));
    apiClient.deleteProject.mockResolvedValue();
    apiClient.restoreProject.mockResolvedValue(project(3, "ShipFast"));
    await logInAs();

    const switcher = await screen.findByRole("button", { name: /Current project: TheraNote/ });
    fireEvent.click(switcher);
    fireEvent.click(screen.getByRole("menuitemradio", { name: /PetPal/ }));
    expect(screen.getByRole("button", { name: /Current project: PetPal/ })).toBeInTheDocument();
    expect(apiClient.openProject).toHaveBeenCalledWith(1);

    fireEvent.click(screen.getByRole("button", { name: /Current project: PetPal/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /New project/ }));
    expect(await screen.findByRole("button", { name: /Current project: Untitled project/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Current project: Untitled project/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Rename/ }));
    const input = screen.getByLabelText("Project name");
    fireEvent.change(input, { target: { value: "ShipFast" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(apiClient.updateProject).toHaveBeenCalledWith(3, { name: "ShipFast" }));
    expect(await screen.findByRole("button", { name: /Current project: ShipFast/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Current project: ShipFast/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Delete/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Click again to delete/ }));
    await waitFor(() => expect(apiClient.deleteProject).toHaveBeenCalledWith(3));
    expect(await screen.findByText(/deleted. You can restore it for 30 days/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(apiClient.restoreProject).toHaveBeenCalledWith(3));
    expect(await screen.findByRole("button", { name: /Current project: ShipFast/ })).toBeInTheDocument();
  });

  it("edits the founder name inline on the Account page", async () => {
    apiClient.listProjects.mockResolvedValue([project(2, "TheraNote")]);
    apiClient.updateCurrentUser.mockResolvedValue({ ...ADA, full_name: "Ada King" });
    await logInAs();
    fireEvent.click(await screen.findByRole("button", { name: "Account" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit Name on reports" }));
    const input = screen.getByLabelText("Name on reports");
    fireEvent.change(input, { target: { value: "Ada King" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(apiClient.updateCurrentUser).toHaveBeenCalledWith({ full_name: "Ada King" }));
    expect(await screen.findAllByText("Ada King")).not.toHaveLength(0);
  });

  it("the demo is read-only: no create, rename or delete", async () => {
    apiClient.loginDemo.mockResolvedValue({
      access_token: "demo-jwt",
      token_type: "bearer",
      user: { ...ADA, id: 9, email: "demo@signaldesk.app", full_name: "Demo Founder", is_demo: true },
    });
    apiClient.listProjects.mockResolvedValue([project(5, "TheraNote (demo)")]);
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Try the demo" }));
    expect(await screen.findByText(/read-only demo/)).toBeInTheDocument();
    expect(sessionStorage.getItem("signaldesk_token")).toBe("demo-jwt");
    fireEvent.click(screen.getByRole("button", { name: /Current project: TheraNote \(demo\)/ }));
    expect(screen.queryByRole("menuitem", { name: /New project/ })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: /Delete/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Run new analysis" })).toBeNull();
    expect(apiClient.createProject).not.toHaveBeenCalled();
  });

  it("renders agent Markdown as headings, tables and links, never raw HTML", async () => {
    const { Markdown } = await import("../components/Markdown");
    const md = [
      "**Research Summary**",
      "",
      "## 1. Tools",
      "",
      "| Tool | Source |",
      "|------|--------|",
      "| QuickBooks | <https://example.com/qb> |",
      "",
      "<script>alert(1)</script>",
    ].join("\n");
    const { container } = render(<Markdown>{md}</Markdown>);
    expect(screen.getByRole("heading", { level: 2, name: "1. Tools" })).toBeInTheDocument();
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Tool" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "https://example.com/qb" })).toHaveAttribute("rel", "noopener noreferrer");
    expect(container.querySelector("strong")).toHaveTextContent("Research Summary");
    expect(container.querySelector("script")).toBeNull();
  });

  it("chats conversationally, learns from the founder and lets them undo it", async () => {
    apiClient.sendAssistantMessage.mockResolvedValue({
      conversation: { id: 5, title: "Invoicing app", created: true },
      user_message: { id: 10, role: "user", content: "I sell invoicing software to freelancers in India", meta: {}, created_at: new Date().toISOString() },
      assistant_message: {
        id: 11,
        role: "assistant",
        content: "## Competitors\n- **FreshBooks**",
        meta: {
          intent: "market",
          deliverable: true,
          suggestions: ["Compare their pricing"],
          sources: [{ title: "Alt list", url: "https://example.com/alts" }],
          learned: [{ id: 99, kind: "customer", content: "The founder sells to freelancers in India." }],
          profile_updates: { targetLocation: "India" },
          used_memories: 0,
        },
        created_at: new Date().toISOString(),
      },
      learned: [{ id: 99, kind: "customer", content: "The founder sells to freelancers in India." }],
      profile_updates: { targetLocation: "India" },
      competitors: ["FreshBooks"],
      intent: "market",
      deliverable: true,
      suggestions: ["Compare their pricing"],
      sources: [],
    });
    apiClient.deleteMemory.mockResolvedValue();
    const onConversationChange = vi.fn();
    const { AssistantPage } = await import("../pages/AssistantPage");
    render(<AssistantPage onConversationChange={onConversationChange} />);

    expect(screen.getByRole("heading", { name: "How can I help?" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Message SignalDesk"), {
      target: { value: "I sell invoicing software to freelancers in India" },
    });
    fireEvent.keyDown(screen.getByLabelText("Message SignalDesk"), { key: "Enter" });

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Competitors" })).toBeInTheDocument();
    });
    expect(apiClient.sendAssistantMessage).toHaveBeenCalledWith({
      content: "I sell invoicing software to freelancers in India",
      conversation_id: undefined,
      profile: {},
      learn: true,
    });
    expect(onConversationChange).toHaveBeenCalledWith(5);

    // Learning is applied to the profile and shown, with a way back.
    const profile = JSON.parse(localStorage.getItem("signaldesk_startup_profile"));
    expect(profile.targetLocation).toBe("India");
    expect(profile.competitors).toEqual(["FreshBooks"]);
    fireEvent.click(screen.getByRole("button", { name: /Undo/ }));
    expect(JSON.parse(localStorage.getItem("signaldesk_startup_profile"))).toEqual({});
    fireEvent.click(screen.getByRole("button", { name: /Forget/ }));
    await waitFor(() => expect(apiClient.deleteMemory).toHaveBeenCalledWith(99));

    // Work products go to the human checkpoint only when the founder says so.
    fireEvent.click(screen.getByRole("button", { name: /Send to Review Center/ }));
    const runs = JSON.parse(localStorage.getItem("signaldesk_agent_runs"));
    expect(runs[0]).toMatchObject({ activity: "market", status: "draft" });
    expect(screen.getByRole("button", { name: "Compare their pricing" })).toBeInTheDocument();
  });

  it("pauses learning from the switch", async () => {
    apiClient.sendAssistantMessage.mockRejectedValue(new Error("AI down"));
    const { AssistantPage } = await import("../pages/AssistantPage");
    render(<AssistantPage />);
    fireEvent.click(screen.getByRole("switch"));
    expect(localStorage.getItem("signaldesk_learning_enabled")).toBe("false");
    fireEvent.change(screen.getByLabelText("Message SignalDesk"), { target: { value: "hello" } });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("AI down"));
    expect(apiClient.sendAssistantMessage).toHaveBeenCalledWith(expect.objectContaining({ learn: false }));
    expect(screen.getByLabelText("Message SignalDesk")).toHaveValue("hello");
  });

  it("Knowledge Hub lists, pins and deletes learned knowledge", async () => {
    apiClient.fetchKnowledgeSummary.mockResolvedValue({
      conversations: 2,
      messages: 8,
      memories: 1,
      by_kind: { competitor: 1 },
      embedding_provider: "gemini",
    });
    apiClient.listMemories.mockResolvedValue([
      {
        id: 3,
        kind: "competitor",
        content: "FreshBooks is the main competitor.",
        source: "conversation",
        conversation_id: 5,
        pinned: false,
        use_count: 2,
        updated_at: new Date().toISOString(),
      },
    ]);
    apiClient.updateMemory.mockResolvedValue({});
    apiClient.deleteMemory.mockResolvedValue();
    const onOpenConversation = vi.fn();
    const { KnowledgeHubPage } = await import("../pages/KnowledgeHubPage");
    render(<KnowledgeHubPage onOpenConversation={onOpenConversation} />);

    await waitFor(() => expect(screen.getByText("FreshBooks is the main competitor.")).toBeInTheDocument());
    expect(screen.getByText("Meaning-based search (gemini)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Pin" }));
    await waitFor(() => expect(apiClient.updateMemory).toHaveBeenCalledWith(3, { pinned: true }));
    fireEvent.click(screen.getByRole("button", { name: "Open chat" }));
    expect(onOpenConversation).toHaveBeenCalledWith(5);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(apiClient.deleteMemory).toHaveBeenCalledWith(3));
  });

  it("runs the welcome chat with one typed sentence and taps for the rest", async () => {
    apiClient.listProjects.mockResolvedValue([project(2, "Untitled project")]);
    const roleView = {
      ...ideaView,
      step: "role",
      question: { text: "And you're the…", chips: ["Founder/CEO", "Co-founder"], skippable: true },
      transcript: [
        ...ideaView.transcript,
        { role: "user", text: "TheraNote, AI notes for therapists in France", typed: true },
        { role: "assistant", text: "Got it! I already picked up the name (TheraNote).", kind: "reaction" },
        { role: "assistant", text: "And you're the…", kind: "question" },
      ],
      progress: { current: 2, total: 5 },
    };
    const connectorsView = {
      ...roleView,
      step: "connectors",
      question: { text: "Want sharper results?", chips: ["Skip for now"], skippable: false, kind: "connectors" },
      connectors: [NOTION],
    };
    const summaryView = {
      ...roleView,
      step: "summary",
      question: { text: "Here's what I've got for TheraNote.", chips: ["Looks good →"], skippable: false, kind: "summary" },
      profile: [field("startup_name", "Startup name", "TheraNote"), field("region", "Main market", "France", { source: "inferred" })],
    };
    const doneView = { ...summaryView, status: "complete", step: "done", question: null, typed_answers: 1 };
    apiClient.answerIntake
      .mockResolvedValueOnce(roleView)
      .mockResolvedValueOnce(connectorsView)
      .mockResolvedValueOnce(summaryView)
      .mockResolvedValueOnce(doneView);
    await logInAs();

    const box = await screen.findByLabelText("Message SignalDesk");
    expect(screen.getByText(/What are you building\?/)).toBeInTheDocument();
    expect(apiClient.getIntake).toHaveBeenCalledWith(2, "France");
    fireEvent.change(box, { target: { value: "TheraNote, AI notes for therapists in France" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(apiClient.answerIntake).toHaveBeenCalledWith(2, { message: "TheraNote, AI notes for therapists in France" }));

    expect(await screen.findByText(/I already picked up the name/)).toBeInTheDocument();
    expect(screen.getByText("2 of 5")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Help me" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Skip, figure it out" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Founder/CEO" }));
    await waitFor(() => expect(apiClient.answerIntake).toHaveBeenLastCalledWith(2, { chip: "Founder/CEO" }));

    // Connectors are optional: one big skip.
    expect(await screen.findByRole("switch", { name: "Connect Notion" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Skip for now" }));
    await waitFor(() => expect(apiClient.answerIntake).toHaveBeenLastCalledWith(2, { chip: "Skip for now" }));

    // Summary: inferred values are highlighted and editable in place.
    expect(await screen.findByRole("button", { name: "Edit Main market: France" })).toBeInTheDocument();
    expect(screen.getByText(/Highlighted values are my guesses/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Looks good/ }));
    await waitFor(() => expect(apiClient.answerIntake).toHaveBeenLastCalledWith(2, { chip: "Looks good →" }));
    await waitFor(() => expect(apiClient.startRun).toHaveBeenCalledWith(2, { planPause: false }));
    expect(await screen.findByRole("region", { name: "Analysis progress" })).toBeInTheDocument();
    expect(screen.getByText(/Done in 1 min 35 s · 5 findings · 3 verified/)).toBeInTheDocument();
  });

  it("connects a tool from the welcome chat by toggling it", async () => {
    apiClient.listProjects.mockResolvedValue([project(2, "TheraNote")]);
    apiClient.getIntake.mockResolvedValue({
      ...ideaView,
      step: "connectors",
      question: { text: "Want sharper results?", chips: ["Skip for now"], skippable: false, kind: "connectors" },
      connectors: [NOTION],
    });
    apiClient.answerIntake.mockResolvedValue(ideaView);
    await logInAs();
    fireEvent.click(await screen.findByRole("switch", { name: "Connect Notion" }));
    fireEvent.change(screen.getByLabelText("Integration token"), { target: { value: "secret_abc12345" } });
    fireEvent.click(screen.getByRole("button", { name: "Connect 1 selected" }));
    await waitFor(() =>
      expect(apiClient.answerIntake).toHaveBeenCalledWith(2, { connectors: { notion: { token: "secret_abc12345" } } })
    );
  });

  it("after the welcome chat, plain-language edits update the profile and other questions reach the assistant", async () => {
    apiClient.listProjects.mockResolvedValue([project(2, "TheraNote")]);
    apiClient.getIntake.mockResolvedValue({ ...ideaView, status: "complete", step: "done", question: null });
    apiClient.chatEdit
      .mockResolvedValueOnce({ handled: true, changes: [], reply: "Updated Exact headcount → 8." })
      .mockResolvedValueOnce({ handled: false, changes: [], reply: null });
    apiClient.sendAssistantMessage.mockResolvedValue({
      conversation: { id: 9 },
      assistant_message: { content: "Mostly **Otter** and **Fireflies**." },
    });
    await logInAs();
    const box = await screen.findByLabelText("Message SignalDesk");
    fireEvent.change(box, { target: { value: "we're 8 people now" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(await screen.findByText("Updated Exact headcount → 8.")).toBeInTheDocument();
    expect(apiClient.chatEdit).toHaveBeenCalledWith(2, "we're 8 people now");

    fireEvent.change(box, { target: { value: "who are my competitors?" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(await screen.findByText("Otter")).toBeInTheDocument();
    expect(apiClient.sendAssistantMessage).toHaveBeenCalledWith(expect.objectContaining({ content: "who are my competitors?" }));
  });

  it("What I know edits a value inline and restores an earlier version", async () => {
    apiClient.listProjects.mockResolvedValue([project(2, "TheraNote")]);
    apiClient.getProfile.mockResolvedValue([
      field("employee_count", "Exact headcount", 8, { kind: "number", version: 2, source: "edited" }),
      field("region", "Main market", "France", { source: "inferred" }),
      field("website", "Website", null),
    ]);
    apiClient.updateProfile.mockResolvedValue([
      field("employee_count", "Exact headcount", 9, { kind: "number", version: 3, source: "edited" }),
      field("region", "Main market", "France", { source: "inferred" }),
      field("website", "Website", null),
    ]);
    apiClient.getProfileHistory.mockResolvedValue([
      { field: "employee_count", value: 9, source: "edited", version: 3, created_at: NOW },
      { field: "employee_count", value: 4, source: "said", version: 1, created_at: NOW },
    ]);
    apiClient.revertProfileField.mockResolvedValue([field("employee_count", "Exact headcount", 4, { kind: "number", version: 4, source: "edited" })]);
    await logInAs();
    fireEvent.click(within(await findSidebar()).getByRole("button", { name: "What I know" }));

    expect(await screen.findByText("Not known yet")).toBeInTheDocument();
    expect(screen.getByText("inferred")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Change Exact headcount" }));
    const input = screen.getByLabelText("Exact headcount");
    fireEvent.change(input, { target: { value: "9" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(apiClient.updateProfile).toHaveBeenCalledWith(2, { employee_count: "9" }));
    expect(await screen.findByText("9")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "History of Exact headcount" }));
    fireEvent.click(await screen.findByRole("button", { name: "Restore version 1" }));
    await waitFor(() => expect(apiClient.revertProfileField).toHaveBeenCalledWith(2, "employee_count", 1));
    expect(await screen.findByText("4")).toBeInTheDocument();
  });

  it("Connectors page connects in place and never shows the secret again", async () => {
    apiClient.listProjects.mockResolvedValue([project(2, "TheraNote")]);
    apiClient.listConnectors.mockResolvedValue([NOTION]);
    apiClient.connectConnector.mockResolvedValue({
      ...NOTION, status: "connected", settings: { page_url: "https://notion.so/pitch" }, has_credentials: true, credential_hint: "••••2345",
    });
    await logInAs();
    fireEvent.click(within(await findSidebar()).getByRole("button", { name: "Connectors" }));
    fireEvent.click(await screen.findByRole("button", { name: "Connect" }));
    fireEvent.change(screen.getByLabelText("Integration token"), { target: { value: "secret_abc12345" } });
    fireEvent.change(screen.getByLabelText("Page to read (optional)"), { target: { value: "notion.so/pitch" } });
    fireEvent.click(screen.getByRole("button", { name: "Connect Notion" }));
    await waitFor(() =>
      expect(apiClient.connectConnector).toHaveBeenCalledWith(2, "notion", { token: "secret_abc12345", page_url: "notion.so/pitch" })
    );
    expect(await screen.findByText("••••2345")).toBeInTheDocument();
    expect(screen.queryByText("secret_abc12345")).toBeNull();
    expect(screen.getByRole("button", { name: "Disconnect" })).toBeInTheDocument();
  });


  it("shows results with evidence badges, sidebar counts and a source drawer that highlights the quote", async () => {
    apiClient.listProjects.mockResolvedValue([project(2, "TheraNote")]);
    apiClient.getIntake.mockResolvedValue({ ...ideaView, status: "complete", step: "done", question: null });
    apiClient.listRuns.mockResolvedValue([{ id: 50, status: "completed" }]);
    apiClient.getRunSource.mockResolvedValue({
      ref: 1, kind: "web", url: "https://www.health.example/notes", title: "Therapy notes study", fetched: true,
      text: "Survey 2025. Independent therapists spend up to ten  hours every week writing session notes by hand. More text.\nHelp Center\nContact Us\nSubscribe\nInstagram\n© 2026 Health Co. All rights reserved.",
    });
    await logInAs();
    const nav = await findSidebar();
    const marketBtn = within(nav).getByRole("button", { name: "Market" });
    // A finished analysis leaves no coloured section notification dots in the sidebar.
    expect(within(marketBtn).queryByLabelText("New notification")).toBeNull();
    expect(marketBtn).not.toHaveTextContent("2");
    expect(within(nav).getByLabelText("Needs attention")).toBeInTheDocument(); // Opportunities unavailable
    const risksBtn = within(nav).getByRole("button", { name: "Risks" });
    expect(within(risksBtn).queryByLabelText("New notification")).toBeNull();
    const reviewBtn = within(nav).getByRole("button", { name: "Review" });
    expect(within(reviewBtn).getByLabelText("New notification")).toHaveClass("bg-success");
    expect(reviewBtn).not.toHaveTextContent("5");

    fireEvent.click(within(nav).getByRole("button", { name: "Market" }));
    expect(within(marketBtn).queryByLabelText("New notification")).toBeNull();
    expect(within(reviewBtn).getByLabelText("New notification")).toBeInTheDocument();
    expect(await screen.findByText("Therapists spend up to ten hours a week on notes.")).toBeInTheDocument();
    expect(screen.getByText(/Confidence: Medium/)).toBeInTheDocument();
    expect(screen.getByText("Verified")).toBeInTheDocument();
    expect(screen.getByText("Unverified")).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: /Open source 1/ })[0]);
    const drawer = await screen.findByRole("dialog", { name: "Source 1" });
    await waitFor(() => expect(within(drawer).getByText(/spend up to ten\s+hours every week writing session notes/).tagName).toBe("MARK"));
    expect(within(drawer).getByRole("region", { name: "Important points for your project" })).toHaveTextContent(
      "Therapists spend up to ten hours a week on notes.",
    );
    expect(within(drawer).getByRole("link", { name: "Help Center" })).toBeInTheDocument();
    expect(within(drawer).getByRole("link", { name: "Contact Us" })).toBeInTheDocument();
    expect(within(drawer).getByText("Help Center").closest("a")).not.toBeNull();
    expect(within(drawer).queryByText("Subscribe")).toBeNull();
    expect(within(drawer).queryByText("Instagram")).toBeNull();
    expect(within(drawer).getByRole("link", { name: /Visit page/ })).toHaveAttribute(
      "href",
      "https://www.health.example/notes",
    );
    expect(apiClient.getRunSource).toHaveBeenCalledWith(50, 1);
    fireEvent.click(within(drawer).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    // Competitors show as cards sized against the founder's team.
    fireEvent.click(within(nav).getByRole("button", { name: "Competitors" }));
    const competitorDetail = await screen.findByText("Bigger team; compete on French compliance.");
    expect(competitorDetail).toBeInTheDocument();
    expect(competitorDetail).toHaveClass("break-words");
    expect(competitorDetail.closest("li")).toHaveClass("min-w-0");
    const competitorUrl = screen.getByRole("link", { name: /theradoc\.example\/realtime/ });
    expect(competitorUrl).toHaveClass("block", "truncate", "max-w-full");
  });

  it("an unavailable section lists its sources and can be retried alone", async () => {
    apiClient.listProjects.mockResolvedValue([project(2, "TheraNote")]);
    apiClient.getIntake.mockResolvedValue({ ...ideaView, status: "complete", step: "done", question: null });
    apiClient.listRuns.mockResolvedValue([{ id: 50, status: "completed" }]);
    apiClient.rerunRun.mockResolvedValue({ id: 50, status: "queued" });
    await logInAs();
    fireEvent.click(within(await findSidebar()).getByRole("button", { name: "Opportunities" }));
    expect(await screen.findByText(/AI summary unavailable/)).toBeInTheDocument();
    expect(screen.getByText("Therapy notes study")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry this section" }));
    await waitFor(() => expect(apiClient.rerunRun).toHaveBeenCalledWith(50, { start: "analyze", sections: ["opportunities"] }));
  });

  it("checks the plan first, then runs with the edited plan", async () => {
    apiClient.listProjects.mockResolvedValue([project(2, "TheraNote")]);
    apiClient.getIntake.mockResolvedValue({ ...ideaView, status: "complete", step: "done", question: null });
    const waiting = { ...RUN, status: "awaiting_plan", findings: [], sections: {}, critique: null, counts: {}, pending_review: 0,
      stages: { context: RUN.stages.context, plan: RUN.stages.plan } };
    apiClient.getRun.mockResolvedValue(waiting);
    apiClient.editRunPlan.mockResolvedValue({ ...waiting, status: "queued" });
    await logInAs();

    fireEvent.click(await screen.findByRole("checkbox", { name: /check the plan before searching/ }));
    fireEvent.click(screen.getByRole("button", { name: /Run the analysis/ }));
    await waitFor(() => expect(apiClient.startRun).toHaveBeenCalledWith(2, { planPause: true }));

    expect(await screen.findByText(/Nothing has been searched yet/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Question 1"), { target: { value: "Do clinics or solo therapists buy?" } });
    fireEvent.click(screen.getByRole("button", { name: "Remove TheraDoc" }));
    fireEvent.change(screen.getByLabelText("Add a competitor"), { target: { value: "Otter.ai" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    fireEvent.click(screen.getByRole("button", { name: "Run with this plan" }));
    await waitFor(() =>
      expect(apiClient.editRunPlan).toHaveBeenCalledWith(50, {
        questions: [{ text: "Do clinics or solo therapists buy?", section: "market" }],
        competitors: [{ name: "Otter.ai", url: "" }],
        rerun: true,
      })
    );
  });

  it("chat about an analysis: corrections and questions go to the run, sent messages can be edited and resent", async () => {
    apiClient.listProjects.mockResolvedValue([project(2, "TheraNote")]);
    apiClient.getIntake.mockResolvedValue({ ...ideaView, status: "complete", step: "done", question: null });
    apiClient.listRuns.mockResolvedValue([{ id: 50, status: "completed" }]);
    const withMessages = (q, a) => ({ ...RUN, messages: [
      { id: 7, role: "user", content: q, meta: null, created_at: NOW },
      { id: 8, role: "assistant", content: a, meta: null, created_at: NOW },
    ] });
    apiClient.sendRunMessage.mockResolvedValue(withMessages("How long do notes take?", "Up to **ten hours** a week [1]."));
    apiClient.editRunMessage.mockResolvedValue(withMessages("What does TheraDoc cost?", "49 € per month [2]."));
    await logInAs();
    const box = await screen.findByLabelText("Message SignalDesk");
    const progressRegion = await screen.findByRole("region", { name: "Analysis progress" });
    expect(within(progressRegion).getByRole("button", { name: "Open Market" })).not.toHaveTextContent("2");
    fireEvent.change(box, { target: { value: "How long do notes take?" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(await screen.findByText("ten hours")).toBeInTheDocument();
    expect(apiClient.sendRunMessage).toHaveBeenCalledWith(50, "How long do notes take?");
    expect(apiClient.chatEdit).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Edit and resend" }));
    fireEvent.change(screen.getByLabelText("Edit your message"), { target: { value: "What does TheraDoc cost?" } });
    fireEvent.click(screen.getByRole("button", { name: "Resend" }));
    await waitFor(() => expect(apiClient.editRunMessage).toHaveBeenCalledWith(50, 7, "What does TheraDoc cost?"));
    expect(await screen.findByText("49 € per month [2].")).toBeInTheDocument();

    apiClient.deleteRunMessage.mockResolvedValue({ ...RUN, messages: [] });
    fireEvent.click(screen.getByRole("button", { name: "Undo message" }));
    await waitFor(() => expect(apiClient.deleteRunMessage).toHaveBeenCalledWith(50, 7));
    expect(screen.queryByText("What does TheraDoc cost?")).toBeNull();
  });

  it("welcome chat supports undoing the last step", async () => {
    apiClient.listProjects.mockResolvedValue([project(2, "TheraNote")]);
    apiClient.getIntake.mockResolvedValue({
      ...ideaView,
      step: "role",
      can_undo: true,
      transcript: [
        { role: "assistant", text: "What are you building?" },
        { role: "user", text: "TheraNote in France" },
        { role: "assistant", text: "And you're the…" },
      ],
      question: { text: "And you're the…", chips: ["Founder/CEO"], skippable: true },
    });
    apiClient.undoIntake.mockResolvedValue({ ...ideaView, can_undo: false });
    await logInAs();
    fireEvent.click(await screen.findByRole("button", { name: "Undo message" }));
    await waitFor(() => expect(apiClient.undoIntake).toHaveBeenCalledWith(2, 1));
    expect(await screen.findByText(/What are you building\?/)).toBeInTheDocument();
  });

  it("Overview shows the critique and saves a suggestion to the Knowledge Hub only on click", async () => {
    apiClient.listProjects.mockResolvedValue([project(2, "TheraNote")]);
    apiClient.getIntake.mockResolvedValue({ ...ideaView, status: "complete", step: "done", question: null });
    apiClient.listRuns.mockResolvedValue([{ id: 50, status: "completed" }]);
    apiClient.rememberInsight.mockResolvedValue({ saved: true, id: 3 });
    await logInAs();
    fireEvent.click(within(await findSidebar()).getByRole("button", { name: "Overview" }));
    expect(await screen.findByText("Therapists lose hours to notes; pricing is unproven.")).toBeInTheDocument();
    expect(screen.getByText("Which therapists will you interview first?")).toBeInTheDocument();
    expect(screen.getByText("Therapists may not trust AI with session data.")).toBeInTheDocument();
    expect(apiClient.rememberInsight).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Save to Knowledge Hub/ }));
    await waitFor(() => expect(apiClient.rememberInsight).toHaveBeenCalledWith(50, "TheraDoc charges 49 euros per month"));
    expect(await screen.findByText("Saved")).toBeInTheDocument();
  });


  it("Review: approve all verified in one click, edit keeps the original, drop, challenge; the report stays locked until done", async () => {
    const nav = await openWithRun();
    fireEvent.click(within(nav).getByRole("button", { name: "Report" }));
    expect(await screen.findByText("Locked until reviewed")).toBeInTheDocument();
    expect(screen.getByText("Review the 5 remaining findings first.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Go to review (5)" }));

    const afterBulk = {
      ...RUN,
      findings: RUN.findings.map((f) => (f.verified === "verified" ? { ...f, decision: "kept" } : f)),
      decisions: { pending: 2, kept: 3, edited: 0, dropped: 0 },
      pending_review: 2,
    };
    apiClient.reviewRun.mockResolvedValue(afterBulk);
    fireEvent.click(await screen.findByRole("button", { name: "Approve all verified (3)" }));
    await waitFor(() => expect(apiClient.reviewRun).toHaveBeenCalledWith(50, "approve_verified"));
    expect(await screen.findByText(/2/, { selector: "span.font-semibold" })).toBeInTheDocument();

    // Edit the unverified market finding: the original stays visible.
    const edited = {
      ...afterBulk,
      findings: afterBulk.findings.map((f) => (f.id === 2 ? { ...f, decision: "edited", edited_text: "Many therapists find note-taking tedious." } : f)),
      decisions: { pending: 1, kept: 3, edited: 1, dropped: 0 },
      pending_review: 1,
    };
    apiClient.patchFinding.mockResolvedValueOnce(edited);
    fireEvent.click(screen.getByRole("button", { name: "Edit: Therapists dislike paperwork." }));
    fireEvent.change(screen.getByLabelText("Edit finding"), { target: { value: "Many therapists find note-taking tedious." } });
    fireEvent.click(screen.getByRole("button", { name: "Save and keep" }));
    await waitFor(() => expect(apiClient.patchFinding).toHaveBeenCalledWith(2, { edited_text: "Many therapists find note-taking tedious." }));
    fireEvent.click(screen.getByRole("tab", { name: "All" }));
    expect(await screen.findByText("Original: “Therapists dislike paperwork.”")).toBeInTheDocument();

    // Challenge the source-only risk, then drop it.
    apiClient.challengeFinding.mockResolvedValue({ finding_id: 5, challenge: { verdict: "contradicts", reason: "HDS applies only to hosting.", sources: [{ title: "HDS FAQ", url: "https://hds.example" }] } });
    fireEvent.click(screen.getByRole("button", { name: "Challenge: Health data must be hosted with HDS." }));
    expect(await screen.findByText("Contradicts")).toBeInTheDocument();
    expect(screen.getByText(/HDS applies only to hosting/)).toBeInTheDocument();
    apiClient.patchFinding.mockResolvedValueOnce({
      ...edited,
      findings: edited.findings.map((f) => (f.id === 5 ? { ...f, decision: "dropped" } : f)),
      decisions: { pending: 0, kept: 3, edited: 1, dropped: 1 },
      pending_review: 0,
      review_state: "reviewed",
    });
    fireEvent.click(screen.getByRole("button", { name: "Drop: Health data must be hosted with HDS." }));
    await waitFor(() => expect(apiClient.patchFinding).toHaveBeenCalledWith(5, { decision: "dropped" }));
    expect(await screen.findByRole("button", { name: /Review complete/ })).toBeInTheDocument();
  });

  it("Report: edit the text, approve, send to a connected tool only after approval, export PDF", async () => {
    const reviewed = { ...RUN, pending_review: 0, review_state: "reviewed", decisions: { pending: 0, kept: 4, edited: 0, dropped: 1 } };
    apiClient.getReport.mockResolvedValue(REPORT);
    const nav = await openWithRun(reviewed);
    expect(within(nav).queryByLabelText("Locked until reviewed")).toBeNull();
    fireEvent.click(within(nav).getByRole("button", { name: "Report" }));
    expect(await screen.findByText("Prepared for Ada Lovelace, TheraNote")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Send to Slack/ })).toBeNull();
    expect(screen.getByText("Approve the report to send it to Slack.")).toBeInTheDocument();

    apiClient.patchReport.mockResolvedValueOnce({ ...REPORT, markdown: REPORT.markdown + "\n\nNext step: 10 interviews.", edited: true });
    fireEvent.click(screen.getByRole("button", { name: /Edit text/ }));
    const area = screen.getByLabelText("Report text (Markdown)");
    fireEvent.change(area, { target: { value: REPORT.markdown + "\n\nNext step: 10 interviews." } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(apiClient.patchReport).toHaveBeenCalledWith(50, { markdown: REPORT.markdown + "\n\nNext step: 10 interviews." }));
    expect(await screen.findByText("Next step: 10 interviews.")).toBeInTheDocument();
    expect(screen.getByText("Edited draft")).toBeInTheDocument();

    apiClient.patchReport.mockResolvedValueOnce({ ...REPORT, edited: true, report_approved_at: NOW, review_state: "approved" });
    fireEvent.click(screen.getByRole("button", { name: /Approve report/ }));
    await waitFor(() => expect(apiClient.patchReport).toHaveBeenCalledWith(50, { approve: true }));
    apiClient.deliverReport.mockResolvedValue({ delivered: true });
    fireEvent.click(await screen.findByRole("button", { name: /Send to Slack/ }));
    await waitFor(() => expect(apiClient.deliverReport).toHaveBeenCalledWith(50, "slack"));
    expect(await screen.findByText("Sent to Slack.")).toBeInTheDocument();

    apiClient.downloadReport.mockResolvedValue("theranote.pdf");
    fireEvent.click(screen.getByRole("button", { name: "PDF" }));
    await waitFor(() => expect(apiClient.downloadReport).toHaveBeenCalledWith(50, "pdf"));
  });

  it("History: rename, compare two analyses, delete with undo", async () => {
    const rows = [
      { ...RUN, id: 51, title: "Analysis #2", created_at: "2026-12-17T12:00:00Z", review_state: "not_started" },
      { ...RUN, id: 50, title: "Analysis #1", created_at: "2026-12-16T12:00:00Z", review_state: "exported" },
    ];
    const nav = await openWithRun();
    apiClient.listRuns.mockResolvedValue(rows);
    fireEvent.click(within(nav).getByRole("button", { name: "History" }));
    expect(await screen.findByRole("button", { name: "Rename Analysis #2" })).toBeInTheDocument();
    expect(screen.getByText(/Report exported/)).toBeInTheDocument();

    apiClient.patchRun.mockResolvedValue({});
    fireEvent.click(screen.getByRole("button", { name: "Rename Analysis #1" }));
    fireEvent.change(screen.getByLabelText("Analysis title"), { target: { value: "Before pivot" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(apiClient.patchRun).toHaveBeenCalledWith(50, { title: "Before pivot" }));

    apiClient.compareRuns.mockResolvedValue({
      a: { id: 50, title: "Analysis #1" }, b: { id: 51, title: "Analysis #2" },
      totals: { new: 1, removed: 1, changed: 1, same: 2 },
      sections: {
        market: { new: [{ id: 9, text: "Clinics now budget for AI scribes." }], removed: [{ id: 2, text: "Therapists dislike paperwork." }],
          changed: [{ before: { id: 1, text: "Ten hours a week." }, after: { id: 8, text: "Eight hours a week." } }], same: 0 },
        competitors: { new: [], removed: [], changed: [], same: 1 }, customers: { new: [], removed: [], changed: [], same: 1 },
        opportunities: { new: [], removed: [], changed: [], same: 0 }, risks: { new: [], removed: [], changed: [], same: 0 },
      },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Analysis #2 to compare" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Analysis #1 to compare" }));
    fireEvent.click(screen.getByRole("button", { name: /Compare the two selected/ }));
    await waitFor(() => expect(apiClient.compareRuns).toHaveBeenCalledWith(2, 50, 51)); // oldest first
    expect(await screen.findByText("Clinics now budget for AI scribes.")).toBeInTheDocument();
    expect(screen.getByText("Eight hours a week.")).toBeInTheDocument();
    expect(screen.getByText(/1 new · 1 removed · 1 changed · 2 unchanged/)).toBeInTheDocument();

    apiClient.deleteRun.mockResolvedValue({});
    apiClient.restoreRun.mockResolvedValue({});
    fireEvent.click(screen.getByRole("button", { name: "Delete Analysis #2" }));
    await waitFor(() => expect(apiClient.deleteRun).toHaveBeenCalledWith(51));
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(apiClient.restoreRun).toHaveBeenCalledWith(51));
  });

  it("Account → Data: export everything and delete the account with password + DELETE", async () => {
    const nav = await openWithRun();
    void nav;
    fireEvent.click(screen.getByRole("button", { name: "Account" }));
    apiClient.exportAccountData.mockResolvedValue("signaldesk-export.json");
    fireEvent.click(await screen.findByRole("button", { name: /Export all my data/ }));
    await waitFor(() => expect(apiClient.exportAccountData).toHaveBeenCalled());
    expect(await screen.findByText(/Connector secrets are never included/)).toBeInTheDocument();

    apiClient.deleteAccount.mockResolvedValue({ deleted: true });
    fireEvent.click(screen.getByRole("button", { name: /Delete my account…/ }));
    const submit = screen.getByRole("button", { name: "Delete my account" });
    fireEvent.change(screen.getByLabelText("Your password"), { target: { value: "StrongPass123!" } });
    expect(submit).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Type DELETE to confirm"), { target: { value: "DELETE" } });
    fireEvent.click(submit);
    await waitFor(() => expect(apiClient.deleteAccount).toHaveBeenCalledWith("StrongPass123!", "DELETE"));
  });

  it("Account → Telegram bot: generate link and disconnect", async () => {
    await openWithRun();
    fireEvent.click(screen.getByRole("button", { name: "Account" }));
    apiClient.createTelegramLink.mockResolvedValue({
      token: "tok123",
      bot_username: "habibiDesk_bot",
      deep_link: "https://t.me/habibiDesk_bot?start=tok123",
      expires_in: 900,
    });
    fireEvent.click(await screen.findByRole("button", { name: /Connect Telegram/ }));
    await waitFor(() => expect(apiClient.createTelegramLink).toHaveBeenCalled());
    expect(await screen.findByRole("link", { name: /Open @habibiDesk_bot/ })).toHaveAttribute(
      "href",
      "https://t.me/habibiDesk_bot?start=tok123",
    );

    apiClient.getTelegramStatus.mockResolvedValueOnce({
      configured: true,
      linked: true,
      bot_username: "habibiDesk_bot",
      chat_id_masked: "...8123",
    });
    fireEvent.click(screen.getByRole("button", { name: /Check status/ }));
    expect(await screen.findByText(/Connected to @habibiDesk_bot/)).toBeInTheDocument();

    apiClient.unlinkTelegram.mockResolvedValue({ linked: false });
    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    await waitFor(() => expect(apiClient.unlinkTelegram).toHaveBeenCalled());
  });

  it("Customer Insights: Clay-style filter sidebar, table preview, similarity ranking and enrich actions", async () => {
    const insightsRun = {
      ...RUN,
      findings: [
        ...RUN.findings,
        {
          id: 41,
          section: "customers",
          claim: "Billing sync breaks every Friday.",
          quote: "",
          source_ref: 1,
          confidence: "low",
          verified: "unverified",
          decision: "pending",
          edited_text: null,
          detail: { segment: "administrators" },
        },
      ],
    };
    const nav = await openWithRun(insightsRun);
    fireEvent.click(within(nav).getByRole("button", { name: "Customer Insights" }));

    expect(await screen.findByRole("complementary", { name: "Customer insight filters" })).toBeInTheDocument();
    expect(screen.getByText("2 of 2 customer insights")).toBeInTheDocument();
    expect(screen.getByText("Billing sync breaks every Friday.")).toBeInTheDocument();

    // Hide setup: the preview keeps its content and expands into that column.
    const layout = screen.getByRole("table").closest("[data-show-setup]");
    expect(layout).toHaveAttribute("data-show-setup", "true");
    fireEvent.click(screen.getByRole("button", { name: "Hide setup" }));
    expect(screen.queryByRole("complementary", { name: "Customer insight filters" })).toBeNull();
    expect(layout).toHaveAttribute("data-show-setup", "false");
    expect(screen.getByText("2 of 2 customer insights")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show setup" }));
    expect(screen.getByRole("complementary", { name: "Customer insight filters" })).toBeInTheDocument();

    // Hide enrich: the selected-insight panel disappears and can be reopened.
    expect(screen.getByRole("complementary", { name: "Enrich and inspect insights" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Hide enrich" }));
    expect(screen.queryByRole("complementary", { name: "Enrich and inspect insights" })).toBeNull();
    expect(layout).toHaveAttribute("data-show-enrich", "false");
    expect(screen.getByText("2 of 2 customer insights")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show enrich" }));
    expect(screen.getByRole("complementary", { name: "Enrich and inspect insights" })).toBeInTheDocument();

    // Filter by Verified quotes suggested filter -> hides the unverified row
    fireEvent.click(screen.getByRole("button", { name: "Verified quotes" }));
    expect(screen.getByText("1 of 2 customer insights")).toBeInTheDocument();
    expect(screen.queryByText("Billing sync breaks every Friday.")).toBeNull();

    // Clear filter and test table search
    fireEvent.click(screen.getByRole("button", { name: /Clear \(1\)/ }));
    fireEvent.change(screen.getByLabelText("Search customer insights"), { target: { value: "Friday" } });
    expect(screen.getByText("1 of 2 customer insights")).toBeInTheDocument();
    expect(within(screen.getByRole("table")).getByText("Billing sync breaks every Friday.")).toBeInTheDocument();
  });

  it("editing What I know when an analysis exists triggers a fresh analysis for an updated Overview", async () => {
    apiClient.getProfile.mockResolvedValue([
      field("idea", "The idea", "portal for students", { version: 1, source: "said" }),
    ]);
    apiClient.updateProfile.mockResolvedValue([
      field("idea", "The idea", "ai agent builder", { version: 2, source: "edited" }),
    ]);
    apiClient.startRun.mockResolvedValueOnce({ id: 51, status: "queued" });
    const nav = await openWithRun();
    fireEvent.click(within(nav).getByRole("button", { name: "What I know" }));

    fireEvent.click(await screen.findByRole("button", { name: "Change The idea" }));
    const input = screen.getByLabelText("The idea");
    fireEvent.change(input, { target: { value: "ai agent builder" } });
    fireEvent.click(screen.getByRole("button", { name: "Save The idea" }));
    await waitFor(() => expect(apiClient.updateProfile).toHaveBeenCalledWith(2, { idea: "ai agent builder" }));
    await waitFor(() => expect(apiClient.startRun).toHaveBeenCalledWith(2, { planPause: false }));
  });

  it("SummaryCard includes a Project name input even when no startup_name was set", async () => {
    const summaryView = {
      status: "in_progress",
      step: "summary",
      transcript: [{ role: "assistant", text: "Here's what I've got.", step: "summary", kind: "question" }],
      progress: { current: 5, total: 5 },
      typed_answers: 1,
      errors: [],
      question: { text: "Here's what I've got.", chips: ["Looks good →"], skippable: false, kind: "summary" },
      profile: [
        field("startup_name", "Startup name", null),
        field("idea", "The idea", "a portal for founders", { source: "said" }),
      ],
    };
    const namedView = {
      ...summaryView,
      profile: [
        field("startup_name", "Startup name", "FounderAgent", { source: "edited" }),
        field("idea", "The idea", "a portal for founders", { source: "said" }),
      ],
    };
    apiClient.listProjects.mockResolvedValue([project(2, "Untitled project", { intake_completed_at: null })]);
    apiClient.getIntake.mockResolvedValueOnce(summaryView).mockResolvedValueOnce(namedView);
    apiClient.updateProfile.mockResolvedValue(namedView.profile);

    await logInAs();
    const nameInput = await screen.findByLabelText("Project name");
    expect(nameInput).toHaveValue("");
    fireEvent.change(nameInput, { target: { value: "FounderAgent" } });
    fireEvent.click(screen.getByRole("button", { name: "Save name" }));
    await waitFor(() => expect(apiClient.updateProfile).toHaveBeenCalledWith(2, { startup_name: "FounderAgent" }));
    await waitFor(() => expect(apiClient.getIntake).toHaveBeenCalledTimes(2));
  });

});
