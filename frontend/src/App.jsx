import React, { useCallback, useEffect, useState } from "react";
import { fetchDashboard } from "./api/client";
import { Layout } from "./components/Layout";
import { LoadingState } from "./components/StateViews";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { CompetitorsPage } from "./pages/CompetitorsPage";
import { DashboardPage } from "./pages/DashboardPage";
import { LoginPage } from "./pages/LoginPage";
import { ReportsPage } from "./pages/ReportsPage";
import { ResearchChatPage } from "./pages/ResearchChatPage";
import { ReviewQueuePage } from "./pages/ReviewQueuePage";

export function AuthenticatedShell() {
  const { user, initializing, logout } = useAuth();
  const [activeTab, setActiveTab] = useState("dashboard");
  const [pendingCount, setPendingCount] = useState(0);

  const refreshPendingCount = useCallback(async () => {
    if (!user) return;
    try {
      const dash = await fetchDashboard();
      setPendingCount(dash?.counts?.pending_reviews_count || 0);
    } catch {
      // Non-blocking badge refresh
    }
  }, [user]);

  useEffect(() => {
    refreshPendingCount();
  }, [refreshPendingCount, activeTab]);

  if (initializing) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-primary-bg p-6">
        <LoadingState message="Restoring your session..." />
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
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
      {activeTab === "competitors" && <CompetitorsPage />}
      {activeTab === "reviews" && (
        <ReviewQueuePage onReviewed={refreshPendingCount} />
      )}
      {activeTab === "reports" && <ReportsPage />}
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
