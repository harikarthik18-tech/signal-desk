import React, { useCallback, useEffect, useState } from "react";
import { fetchDashboard } from "./api/client";
import { Layout } from "./components/Layout";
import { LoadingState } from "./components/StateViews";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { countPendingDrafts } from "./components/AgentDraftReview";
import { AiStudioPage } from "./pages/AiStudioPage";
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
  const [activeTab, setActiveTab] = useState("dashboard");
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
