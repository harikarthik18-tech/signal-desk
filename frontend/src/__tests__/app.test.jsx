import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import * as apiClient from "../api/client";

vi.mock("../api/client", async () => {
  const actual = await vi.importActual("../api/client");
  return {
    ...actual,
    loginUser: vi.fn(),
    registerUser: vi.fn(),
    fetchCurrentUser: vi.fn(),
    fetchDashboard: vi.fn(),
    listCompetitors: vi.fn(),
    createCompetitor: vi.fn(),
    addTrackedPage: vi.fn(),
    scanNowAll: vi.fn(),
    listReviews: vi.fn(),
    decideReview: vi.fn(),
    listDeadLetterJobs: vi.fn().mockResolvedValue([]),
    requeueDeadLetterJob: vi.fn(),
    fetchPriceHistory: vi.fn().mockResolvedValue({ series: [] }),
    fetchDigestPreview: vi.fn().mockResolvedValue({ high_importance: [] }),
    sendDigestNow: vi.fn(),
    updateAlertPreferences: vi.fn(),
    fetchAgentActivities: vi.fn().mockResolvedValue([]),
    runAgentActivity: vi.fn().mockRejectedValue(new Error("backend not connected yet")),
    listAgentRuns: vi.fn().mockResolvedValue([]),
    listReports: vi.fn(),
    generateReport: vi.fn(),
    askResearchChat: vi.fn(),
    onboardStartup: vi.fn(),
    sendAssistantMessage: vi.fn(),
    listConversations: vi.fn().mockResolvedValue([]),
    getConversation: vi.fn(),
    deleteConversation: vi.fn(),
    listMemories: vi.fn().mockResolvedValue([]),
    addMemory: vi.fn(),
    updateMemory: vi.fn(),
    deleteMemory: vi.fn(),
    fetchIntegrationStatus: vi.fn().mockResolvedValue([]),
    linkTelegram: vi.fn(),
    unlinkTelegram: vi.fn(),
    testTelegram: vi.fn(),
    transcribeMeeting: vi.fn(),
    summarizeMeeting: vi.fn(),
    searchCustomerConversations: vi.fn(),
    exportToIntegration: vi.fn(),
    fetchUpcomingMeetings: vi.fn(),
    prepareMeetingBrief: vi.fn(),
    draftOutreachEmail: vi.fn(),
    fetchGuardrailStatus: vi.fn().mockResolvedValue({
      enabled: true,
      mode: "redact",
      redact_ai_outputs: true,
      supported_entities: [{ id: "email", label: "Email address", enabled: true }],
    }),
    scanPiiText: vi.fn(),
    fetchKnowledgeSummary: vi.fn().mockResolvedValue({
      conversations: 0,
      messages: 0,
      memories: 0,
      by_kind: {},
      embedding_provider: "none",
    }),
  };
});

describe("SignalDesk AI Phase 5 UI", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.clearAllMocks();
  });

  it("supports login, dashboard rendering, adding a competitor, and approving a finding", async () => {
    apiClient.loginUser.mockResolvedValue({
      access_token: "test-jwt",
      token_type: "bearer",
      user: { id: 1, email: "founder@example.com", full_name: "Ada" },
    });

    apiClient.fetchDashboard.mockResolvedValue({
      counts: {
        competitors_count: 1,
        tracked_pages_count: 1,
        changes_count: 1,
        pending_reviews_count: 1,
        approved_count: 0,
        warnings_count: 1,
      },
      recent_changes: [
        {
          change_id: 10,
          insight_id: 20,
          competitor_name: "Acme Cloud",
          source_url: "https://acme.example/pricing",
          summary: "Pro tier rose from $29 to $49.",
          category: "pricing",
          importance: "high",
          analysis_status: "analyzed",
          is_verified: true,
          decision: "pending",
          detected_at: "2026-12-14T10:00:00Z",
        },
      ],
      warnings: [
        {
          page_id: 5,
          competitor_id: 1,
          competitor_name: "Acme Cloud",
          url: "https://acme.example/docs",
          last_status: "warning",
          last_warning: "Fetch failed (HTTP 503); kept last good snapshot.",
          last_checked_at: "2026-12-14T10:00:00Z",
        },
      ],
      activity: [
        { date: "2026-12-13", changes: 0, snapshots: 1 },
        { date: "2026-12-14", changes: 1, snapshots: 2 },
      ],
    });

    apiClient.listCompetitors.mockResolvedValue([]);
    apiClient.createCompetitor.mockResolvedValue({
      id: 1,
      name: "Acme Cloud",
      domain: "acme.example",
      tracked_pages: [],
    });

    apiClient.listReviews.mockResolvedValue([
      {
        review_id: 1,
        insight_id: 20,
        change_id: 10,
        competitor_id: 1,
        competitor_name: "Acme Cloud",
        tracked_page_id: 4,
        source_url: "https://acme.example/pricing",
        page_type: "pricing",
        before_text: "Pro $29/mo",
        after_text: "Pro $49/mo",
        diff_text: "- Pro $29/mo\n+ Pro $49/mo",
        summary: "Pro tier rose from $29 to $49.",
        category: "pricing",
        importance: "high",
        evidence_quote: "Pro $49/mo",
        is_verified: true,
        analysis_status: "analyzed",
        model_used: "qwen3:4b",
        decision: "pending",
        edited_summary: null,
        original_ai_text: "Pro tier rose from $29 to $49.",
        reviewer_id: null,
        reviewer_name: null,
        notes: null,
        reviewed_at: null,
        detected_at: "2026-12-14T10:00:00Z",
      },
    ]);
    apiClient.decideReview.mockResolvedValue({
      insight_id: 20,
      decision: "approved",
    });

    render(<App />);

    // Landing page first, then the login screen via "Log In"
    fireEvent.click(screen.getAllByRole("button", { name: "Log In" })[0]);
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "founder@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "SecretPass123!" },
    });
    const signInButtons = screen.getAllByRole("button", { name: "Log In" });
    fireEvent.click(signInButtons[signInButtons.length - 1]);

    // Conversation is the home screen; open the Dashboard from the sidebar.
    fireEvent.click((await screen.findAllByRole("button", { name: "Dashboard" }))[0]);

    // Dashboard renders changes and warnings
    await waitFor(() => {
      expect(screen.getByText("Pro tier rose from $29 to $49.")).toBeInTheDocument();
    });
    expect(
      screen.getByText("Fetch failed (HTTP 503); kept last good snapshot.")
    ).toBeInTheDocument();

    // Navigate to Competitors and add one
    fireEvent.click(screen.getAllByRole("button", { name: "Competitor Analysis" })[0]);
    await waitFor(() => {
      expect(screen.getByText("No competitors tracked yet")).toBeInTheDocument();
    });
    fireEvent.change(
      screen.getByPlaceholderText("Competitor name (e.g. Acme Cloud)"),
      { target: { value: "Acme Cloud" } }
    );
    fireEvent.click(screen.getByRole("button", { name: "Add Competitor" }));
    await waitFor(() => {
      expect(apiClient.createCompetitor).toHaveBeenCalledWith({
        name: "Acme Cloud",
        domain: undefined,
        description: undefined,
      });
    });

    // Navigate to Human Review Center and approve finding
    fireEvent.click(screen.getAllByRole("button", { name: /Human Review Center/i })[0]);
    await waitFor(() => {
      expect(screen.getByText("Pro $29/mo")).toBeInTheDocument();
      expect(screen.getAllByText("Pro $49/mo").length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText("“Pro $49/mo”")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => {
      expect(apiClient.decideReview).toHaveBeenCalledWith(20, {
        decision: "approved",
      });
    });

    // Test Edit & Reject flow
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const editArea = screen.getByDisplayValue("Pro tier rose from $29 to $49.");
    fireEvent.change(editArea, {
      target: { value: "Pro tier rose 69% from $29 to $49." },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save & Approve/i }));
    await waitFor(() => {
      expect(apiClient.decideReview).toHaveBeenCalledWith(20, {
        decision: "edited",
        edited_summary: "Pro tier rose 69% from $29 to $49.",
        notes: undefined,
      });
    });
  });

  it("AI Studio runs Ideation locally when backend is not connected", async () => {
    const { AiStudioPage } = await import("../pages/AiStudioPage");
    render(<AiStudioPage />);

    fireEvent.click(screen.getByRole("button", { name: /Ideation/i }));
    fireEvent.change(screen.getByLabelText(/Problem/), {
      target: { value: "Freelancers waste hours chasing late invoice payments" },
    });
    fireEvent.change(screen.getByLabelText(/Target customer/), {
      target: { value: "Solo freelancers" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Generate draft/i }));

    await waitFor(() => {
      expect(screen.getByText(/IDEATION BRIEF — for Solo freelancers/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/IDEA 1/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Approve/i }));
    await waitFor(() => {
      expect(screen.getByText("approved")).toBeInTheDocument();
    });
  });

  it("AI Studio lead generation builds a table and CSV-ready leads", async () => {
    const { AiStudioPage } = await import("../pages/AiStudioPage");
    render(<AiStudioPage />);

    fireEvent.click(screen.getByRole("button", { name: /Lead Generation/i }));
    fireEvent.change(screen.getByLabelText(/Ideal customer profile/), {
      target: { value: "Shopify stores doing $10k-$100k/mo" },
    });
    fireEvent.change(screen.getByLabelText(/Companies to qualify/), {
      target: { value: "Acme Store, https://acme.example, sells skincare online" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Generate draft/i }));

    await waitFor(() => {
      expect(screen.getByText("Acme Store")).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: /Export CSV/i })).toBeInTheDocument();
  });

  it("shows the landing page first and Get Started opens create-account", async () => {
    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /SignalDesk/i })).toBeInTheDocument();
    });
    expect(screen.getByText("Turn competitor moves into clear signals.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Features" })).toHaveAttribute("href", "#features");
    expect(screen.getByRole("link", { name: "Pricing" })).toHaveAttribute("href", "#pricing");

    fireEvent.click(screen.getAllByRole("button", { name: /Get Started/i })[0]);
    expect(screen.getByRole("button", { name: "Sign Up" })).toBeInTheDocument();
    expect(screen.getByLabelText("Full name")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Continue with Google/i })).toBeInTheDocument();
  });

  it("renders error banner when dashboard fails to load", async () => {
    localStorage.setItem("signaldesk_token", "valid-token");
    apiClient.fetchCurrentUser.mockResolvedValue({
      id: 1,
      email: "founder@example.com",
      full_name: "Ada",
    });
    apiClient.fetchDashboard.mockRejectedValue(new Error("Backend unreachable"));

    render(<App />);
    fireEvent.click((await screen.findAllByRole("button", { name: "Dashboard" }))[0]);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("Backend unreachable");
    });
  });

  it("renders Reports and Research Chat screens with source links", async () => {
    localStorage.setItem("signaldesk_token", "valid-token");
    apiClient.fetchCurrentUser.mockResolvedValue({
      id: 1,
      email: "founder@example.com",
      full_name: "Ada",
    });
    apiClient.fetchDashboard.mockResolvedValue({
      counts: {
        competitors_count: 1,
        tracked_pages_count: 1,
        changes_count: 1,
        pending_reviews_count: 0,
        approved_count: 1,
        warnings_count: 0,
      },
      recent_changes: [],
      warnings: [],
      activity: [],
    });
    apiClient.listCompetitors.mockResolvedValue([
      { id: 1, name: "Acme Cloud", tracked_pages: [] },
    ]);
    apiClient.listReports.mockResolvedValue([]);
    apiClient.generateReport.mockResolvedValue({
      id: 9,
      title: "Weekly Brief",
      status: "generated",
      finding_count: 1,
      created_at: "2026-12-14T12:00:00Z",
    });
    apiClient.askResearchChat.mockResolvedValue({
      answer: "Acme Cloud raised Pro to $49/mo [1].",
      found: true,
      search_backend: "postgresql_fts",
      sources: [
        {
          id: "insight-1",
          source_type: "insight",
          competitor_name: "Acme Cloud",
          source_url: "https://acme.example/pricing",
          title: "Acme Cloud (pricing)",
          snippet: "Pro $49/mo",
          date: "2026-12-14T10:00:00Z",
          score: 0.9,
        },
      ],
    });

    render(<App />);

    // Open Reports
    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: "Reports & History" }).length).toBeGreaterThan(0);
    });
    fireEvent.click(screen.getAllByRole("button", { name: "Reports & History" })[0]);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Generate PDF" })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "Generate PDF" }));
    await waitFor(() => {
      expect(apiClient.generateReport).toHaveBeenCalled();
    });

    // Open Research Chat via the AI Research Agent page
    fireEvent.click(screen.getAllByRole("button", { name: "AI Research Agent" })[0]);
    fireEvent.click(screen.getByRole("button", { name: /Open Research Chat/i }));
    fireEvent.change(
      screen.getByPlaceholderText("Ask about pricing, features, or product updates..."),
      { target: { value: "What changed in Acme pricing?" } }
    );
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));

    await waitFor(() => {
      expect(screen.getByText("Acme Cloud raised Pro to $49/mo [1].")).toBeInTheDocument();
      expect(screen.getByText("https://acme.example/pricing")).toBeInTheDocument();
    });
  });

  it("sidebar contains every spec menu item and collapses", async () => {
    const { Layout } = await import("../components/Layout");
    const onSelectTab = vi.fn();
    render(
      <Layout
        activeTab="dashboard"
        onSelectTab={onSelectTab}
        pendingReviewsCount={0}
        user={{ full_name: "Ada", email: "ada@example.com" }}
        onLogout={vi.fn()}
      >
        <div>content</div>
      </Layout>
    );

    for (const label of [
      "Ask SignalDesk",
      "Knowledge Hub",
      "Meeting Notes",
      "Integrations",
      "Dashboard",
      "AI Research Agent",
      "Market Research",
      "Competitor Analysis",
      "Customer Insights",
      "Opportunity Discovery",
      "Human Review Center",
      "Reports & History",
      "Saved Research",
      "My Startup Profile",
      "Settings",
      "Help & Support",
      "Logout",
    ]) {
      expect(screen.getAllByRole("button", { name: label }).length).toBeGreaterThan(0);
    }

    fireEvent.click(screen.getByRole("button", { name: "AI Research Agent" }));
    expect(onSelectTab).toHaveBeenCalledWith("agent");

    fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    expect(screen.getByRole("button", { name: "Expand sidebar" })).toBeInTheDocument();
  });

  it("renders all countries in the Target location dropdown on Startup Profile", async () => {
    const { StartupProfilePage } = await import("../pages/StartupProfilePage");
    render(<StartupProfilePage />);

    const select = screen.getByLabelText("Target location");
    expect(select.tagName).toBe("SELECT");
    expect(screen.getByRole("option", { name: "Global / Worldwide" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "India" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "United States" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Zimbabwe" })).toBeInTheDocument();
    expect(select.querySelectorAll("option").length).toBeGreaterThan(240);

    fireEvent.change(select, { target: { value: "India" } });
    expect(select.value).toBe("India");
  });

  it("drafts a profile from quick setup and tracks the competitors the founder keeps", async () => {
    apiClient.onboardStartup.mockResolvedValue({
      profile: {
        startupName: "InvoiceKit",
        description: "Invoicing for freelancers.",
        industry: "Fintech",
        stage: "Idea",
        targetAudience: "Freelance designers",
        targetLocation: "India",
        product: "Invoicing app",
        goals: "",
        website: "invoicekit.example",
      },
      competitors: [
        { name: "FreshBooks", website: "https://freshbooks.com", reason: "Same niche" },
        { name: "NotReal", website: "", reason: "Guess" },
      ],
      sources: [],
      used_website: true,
    });
    apiClient.createCompetitor.mockResolvedValue({ id: 7, name: "FreshBooks" });
    apiClient.addTrackedPage.mockResolvedValue({ id: 1 });

    const { StartupProfilePage } = await import("../pages/StartupProfilePage");
    render(<StartupProfilePage />);

    fireEvent.change(screen.getByLabelText(/Your website, or what your startup does/), {
      target: { value: "invoicekit.example" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Draft my profile/i }));

    await waitFor(() => {
      expect(screen.getByLabelText("Startup name")).toHaveValue("InvoiceKit");
    });
    expect(apiClient.onboardStartup).toHaveBeenCalledWith({
      website: "invoicekit.example",
      description: "",
      customer: "",
      competitors: "",
    });

    // The founder rejects one suggestion before saving.
    fireEvent.click(screen.getByRole("checkbox", { name: /NotReal/ }));
    fireEvent.click(screen.getByRole("button", { name: /Save profile & track 1 competitor/i }));

    await waitFor(() => {
      expect(apiClient.addTrackedPage).toHaveBeenCalledWith(7, {
        url: "https://freshbooks.com",
        page_type: "general",
      });
    });
    expect(apiClient.createCompetitor).toHaveBeenCalledTimes(1);
    expect(apiClient.createCompetitor).toHaveBeenCalledWith({ name: "FreshBooks", domain: "freshbooks.com" });
    const stored = JSON.parse(localStorage.getItem("signaldesk_startup_profile"));
    expect(stored.startupName).toBe("InvoiceKit");
    expect(stored.competitors).toEqual(["FreshBooks"]);
  });

  it("fills AI Studio forms from the saved profile so a run needs no typing", async () => {
    localStorage.setItem(
      "signaldesk_startup_profile",
      JSON.stringify({
        description: "Invoicing for freelancers.",
        industry: "Fintech",
        targetLocation: "India",
        targetAudience: "Freelance designers",
        product: "Invoicing app",
        competitors: ["FreshBooks"],
      })
    );
    const { AiStudioPage } = await import("../pages/AiStudioPage");
    render(<AiStudioPage initialActivity="market" />);

    expect(screen.getByText(/Everything this needs is already in your profile/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Competitors/)).toHaveValue("FreshBooks");
    const generate = screen.getByRole("button", { name: /Generate draft/i });
    expect(generate).toBeEnabled();
    fireEvent.click(generate);
    await waitFor(() => {
      expect(screen.getByText(/MARKET RESEARCH — Fintech — India/)).toBeInTheDocument();
    });
  });

  it("lists research drafts in the Human Review Center and records the decision", async () => {
    apiClient.listReviews.mockResolvedValue([]);
    localStorage.setItem(
      "signaldesk_agent_runs",
      JSON.stringify([
        {
          id: "r1",
          activity: "research",
          inputs: { topic: "Invoicing tools in India" },
          output: "RESEARCH FINDINGS — Invoicing tools in India",
          status: "draft",
          createdAt: new Date().toISOString(),
          aiSeconds: 4,
          reviewedAt: null,
          reviewSeconds: null,
        },
      ])
    );
    const onReviewed = vi.fn();
    const { ReviewQueuePage } = await import("../pages/ReviewQueuePage");
    render(<ReviewQueuePage onReviewed={onReviewed} />);

    expect(screen.getByRole("heading", { name: "Invoicing tools in India" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Approve draft/i }));

    const stored = JSON.parse(localStorage.getItem("signaldesk_agent_runs"));
    expect(stored[0].status).toBe("approved");
    expect(stored[0].reviewedAt).toBeTruthy();
    expect(onReviewed).toHaveBeenCalled();
    expect(screen.getByText(/No drafts waiting/)).toBeInTheDocument();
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

  it("Integrations page shows status and links Telegram", async () => {
    apiClient.fetchIntegrationStatus.mockResolvedValue([
      { id: "telegram", name: "Telegram approvals", enabled: true, connected: false, env: ["TELEGRAM_BOT_TOKEN"] },
      { id: "reddit", name: "Reddit", enabled: false, env: ["REDDIT_CLIENT_ID", "REDDIT_CLIENT_SECRET"] },
    ]);
    apiClient.linkTelegram.mockResolvedValue({ code: "1-abc", bot_username: "sd_bot", link: "https://t.me/sd_bot?start=1-abc" });
    const { IntegrationsPage } = await import("../pages/IntegrationsPage");
    render(<IntegrationsPage />);
    await waitFor(() => expect(screen.getByText("Telegram approvals")).toBeInTheDocument());
    expect(screen.getByText("REDDIT_CLIENT_SECRET")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Connect Telegram/ }));
    await waitFor(() => expect(screen.getByRole("link", { name: /@sd_bot/ })).toHaveAttribute("href", "https://t.me/sd_bot?start=1-abc"));
  });

  it("Meeting Notes summarises a transcript and saves only the facts the founder keeps", async () => {
    apiClient.summarizeMeeting.mockResolvedValue({
      conversation_id: 8,
      title: "Call with Priya",
      markdown: "## Call with Priya\n### Action items\n- Send pricing",
      action_items: [],
      proposed_memories: [
        { kind: "decision", content: "Offer a 14-day trial." },
        { kind: "customer", content: "Studios hate chasing invoices." },
      ],
    });
    apiClient.addMemory.mockResolvedValue({});
    const { MeetingNotesPage } = await import("../pages/MeetingNotesPage");
    render(<MeetingNotesPage />);
    fireEvent.click(screen.getByRole("tab", { name: "Paste transcript" }));
    fireEvent.change(screen.getByLabelText("Transcript or rough notes"), {
      target: { value: "Priya: I spend hours chasing payments every month." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create notes" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Action items" })).toBeInTheDocument());

    fireEvent.click(screen.getByRole("checkbox", { name: /Studios hate chasing invoices/ }));
    fireEvent.click(screen.getByRole("button", { name: /Save selected/ }));
    await waitFor(() => expect(screen.getByText("Saved to Knowledge Hub")).toBeInTheDocument());
    expect(apiClient.addMemory).toHaveBeenCalledTimes(1);
    expect(apiClient.addMemory).toHaveBeenCalledWith({ content: "Offer a 14-day trial.", kind: "decision" });

    fireEvent.click(screen.getByRole("button", { name: /Send to Review Center/ }));
    expect(JSON.parse(localStorage.getItem("signaldesk_agent_runs"))[0]).toMatchObject({ activity: "discovery", status: "draft" });
  });

  it("Customer discovery shows pain themes with source links", async () => {
    apiClient.searchCustomerConversations.mockResolvedValue({
      items: [{ source: "reddit", title: "r/freelance: late clients", snippet: "Always late", url: "https://www.reddit.com/r/freelance/1", score: 3 }],
      sources: ["hackernews", "reddit"],
      errors: {},
      analysis: {
        summary: "Freelancers lose hours chasing payments.",
        pain_points: [{ theme: "Late payments", how_often: "1 post", evidence: [{ quote: "Always late", url: "https://www.reddit.com/r/freelance/1" }] }],
      },
    });
    const { CustomerDiscovery } = await import("../components/CustomerDiscovery");
    render(<CustomerDiscovery />);
    fireEvent.change(screen.getByLabelText("What problem or customer?"), { target: { value: "late invoices" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() => expect(screen.getByText("Freelancers lose hours chasing payments.")).toBeInTheDocument());
    expect(screen.getByText(/Late payments/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /source/ })).toHaveAttribute("href", "https://www.reddit.com/r/freelance/1");
  });

  it("Draft email opens a Gmail draft for the founder to send", async () => {
    const fakeWin = { location: { href: "" }, close: vi.fn() };
    const openSpy = vi.spyOn(window, "open").mockReturnValue(fakeWin);
    apiClient.draftOutreachEmail.mockResolvedValue({ subject: "Hello Acme", body: "Short note", to: "" });
    localStorage.setItem(
      "signaldesk_agent_runs",
      JSON.stringify([{ id: "1", activity: "leads", inputs: {}, output: "Leads", status: "draft", createdAt: new Date().toISOString(),
        leads: [{ id: "l1", company: "Acme Store", website: "https://acme.example", why_it_fits: "Sells online" }] }])
    );
    const { AiStudioPage } = await import("../pages/AiStudioPage");
    render(<AiStudioPage initialActivity="leads" />);
    fireEvent.click(screen.getByRole("button", { name: /Draft email/ }));
    await waitFor(() => expect(fakeWin.location.href).toContain("https://mail.google.com/mail/?"));
    expect(fakeWin.location.href).toContain("su=Hello+Acme");
    expect(apiClient.draftOutreachEmail).toHaveBeenCalledWith({ company: "Acme Store", website: "https://acme.example", why: "Sells online" });
    openSpy.mockRestore();
  });

  it("shows live PII warning in Assistant and redacts PII in Customer Insights and Settings scanner", async () => {
    const { AssistantPage } = await import("../pages/AssistantPage");
    render(<AssistantPage />);
    fireEvent.change(screen.getByLabelText("Message SignalDesk"), {
      target: { value: "Email alice@acme.com about pricing" },
    });
    expect(screen.getByText(/PII Guardrail: detected 1 Email address/i)).toBeInTheDocument();
    cleanup();

    const { CustomerInsightsPage } = await import("../pages/CustomerInsightsPage");
    render(<CustomerInsightsPage />);
    fireEvent.change(screen.getByLabelText(/Customer feedback/i), {
      target: { value: "Contact bob@client.io — love the product but wish exports were faster" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Analyze feedback/i }));
    await waitFor(() => {
      expect(screen.getByText(/PII Guardrail:/i)).toBeInTheDocument();
      expect(screen.getAllByText(/\[REDACTED_EMAIL\]/).length).toBeGreaterThan(0);
    });
    cleanup();

    apiClient.scanPiiText.mockResolvedValue({
      has_pii: true,
      mode: "redact",
      sanitized_text: "Call [REDACTED_PHONE]",
      summary: { detected: true, action: "redacted", entity_counts: { phone: 1 } },
      findings: [{ entity_type: "phone", label: "Phone number", preview: "***-2671" }],
    });
    const { AuthProvider } = await import("../context/AuthContext");
    const { SettingsPage } = await import("../pages/SettingsPage");
    render(
      <AuthProvider>
        <SettingsPage />
      </AuthProvider>
    );
    await waitFor(() => expect(screen.getByText("PII Detection & Guardrails")).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText("Test PII scanner"), {
      target: { value: "Call +1 (415) 555-2671" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Scan text/i }));
    await waitFor(() => expect(screen.getByText("Call [REDACTED_PHONE]")).toBeInTheDocument());
  });
});
