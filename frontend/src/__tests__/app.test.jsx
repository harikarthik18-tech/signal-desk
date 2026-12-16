import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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
});
