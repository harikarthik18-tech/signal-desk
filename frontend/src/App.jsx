import React, { useCallback, useEffect, useState } from "react";
import { fetchDashboard } from "./api/client";
import { Layout } from "./components/Layout";
import { LoadingState } from "./components/StateViews";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { countPendingDrafts } from "./components/AgentDraftReview";
import { AiStudioPage } from "./pages/AiStudioPage";
import { AssistantPage } from "./pages/AssistantPage";
import { KnowledgeHubPage } from "./pages/KnowledgeHubPage";
import { IntegrationsPage } from "./pages/IntegrationsPage";
import { MeetingNotesPage } from "./pages/MeetingNotesPage";
import { CompetitorsPage } from "./pages/CompetitorsPage";
import { CustomerInsightsPage } from "./pages/CustomerInsightsPage";
import { HelpPage } from "./pages/HelpPage";
import { OpportunityDiscoveryPage } from "./pages/OpportunityDiscoveryPage";
import { ResearchAgentPage } from "./pages/ResearchAgentPage";
import { SavedResearchPage } from "./pages/SavedResearchPage";
import { SettingsPage } from "./pages/SettingsPage";
import { StartupProfilePage } from "./pages/StartupProfilePage";
import { DashboardPage } from "./pages/DashboardPage";
import { LandingPage } from "./pages/LandingPage";
import { LoginPage } from "./pages/LoginPage";
import { ReportsPage } from "./pages/ReportsPage";
import { ResearchChatPage } from "./pages/ResearchChatPage";
import { ReviewQueuePage } from "./pages/ReviewQueuePage";

export function AuthenticatedShell() {
  const { user, initializing, logout } = useAuth();
  const [activeTab, setActiveTab] = useState("assistant");
  const [conversationId, setConversationId] = useState(null);
  const openConversation = useCallback((id) => {
    setConversationId(id);
    setActiveTab("assistant");
  }, []);
  // Pages sent from the browser extension arrive as ?save=<url>&title=<title>.
  const [incomingMessage] = useState(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const url = params.get("save");
      if (!url) return "";
      const title = params.get("title") || "";
      const selection = params.get("text") || "";
      window.history.replaceState(null, "", window.location.pathname);
      return [
        `Look at this page${title ? ` ("${title}")` : ""}: ${url}`,
        selection ? `\nThe part I care about: "${selection.slice(0, 1000)}"` : "",
        "\nWhat matters here for my startup, and should I track it as a competitor?",
      ].join("");
    } catch {
      return "";
    }
  });
  const [pendingCount, setPendingCount] = useState(0);
  // Landing page first for logged-out visitors; auth opens on demand.
  const [authView, setAuthView] = useState(null); // null | "login" | "register"

  const refreshPendingCount = useCallback(async () => {
    if (!user) return;
    try {
      const dash = await fetchDashboard();
      setPendingCount((dash?.counts?.pending_reviews_count || 0) + countPendingDrafts());
    } catch {
      setPendingCount(countPendingDrafts());
      // Non-blocking badge refresh
    }
  }, [user]);

  useEffect(() => {
    refreshPendingCount();
  }, [refreshPendingCount, activeTab]);

  if (initializing) {
    return (
      <div className="mx-auto flex min-h-screen w-full max-w-3xl items-center p-6">
        <div className="w-full">
          <LoadingState message="Restoring your session..." />
        </div>
      </div>
    );
  }

  if (!user) {
    if (!authView) {
      return (
        <LandingPage
          onLogin={() => setAuthView("login")}
          onGetStarted={() => setAuthView("register")}
        />
      );
    }
    return <LoginPage initialMode={authView} onBack={() => setAuthView(null)} />;
  }

  return (
    <Layout
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      pendingReviewsCount={pendingCount}
      user={user}
      onLogout={logout}
    >
      {activeTab === "assistant" && (
        <AssistantPage
          conversationId={conversationId}
          initialMessage={incomingMessage}
          onConversationChange={setConversationId}
          onNavigate={setActiveTab}
        />
      )}
      {activeTab === "knowledge" && <KnowledgeHubPage onOpenConversation={openConversation} />}
      {activeTab === "meetings" && <MeetingNotesPage onOpenConversation={openConversation} onNavigate={setActiveTab} />}
      {activeTab === "integrations" && <IntegrationsPage />}
      {activeTab === "dashboard" && <DashboardPage onNavigate={setActiveTab} />}
      {activeTab === "agent" && <ResearchAgentPage onNavigate={setActiveTab} />}
      {activeTab === "market" && <AiStudioPage initialActivity="market" onNavigate={setActiveTab} />}
      {activeTab === "customers" && <CustomerInsightsPage />}
      {activeTab === "opportunities" && <OpportunityDiscoveryPage />}
      {activeTab === "competitors" && <CompetitorsPage />}
      {activeTab === "reviews" && (
        <ReviewQueuePage onReviewed={refreshPendingCount} />
      )}
      {activeTab === "reports" && <ReportsPage />}
      {activeTab === "saved" && <SavedResearchPage onNavigate={setActiveTab} />}
      {activeTab === "profile" && <StartupProfilePage />}
      {activeTab === "settings" && <SettingsPage />}
      {activeTab === "help" && <HelpPage />}
      {activeTab === "chat" && <ResearchChatPage />}
    </Layout>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AuthenticatedShell />
    </AuthProvider>
  );
}
