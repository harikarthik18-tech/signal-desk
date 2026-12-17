import React, { useCallback, useEffect, useState } from "react";
import { Layout } from "./components/Layout";
import { ErrorBanner, LoadingState } from "./components/StateViews";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { ProjectProvider, useProjects } from "./context/ProjectContext";
import { ACTIVE, RunProvider, SECTIONS, useRun } from "./context/RunContext";
import { OverviewPage, SectionPage } from "./pages/ResultPages";
import { HistoryPage } from "./pages/HistoryPage";
import { ReportPage } from "./pages/ReportPage";
import { ReviewPage } from "./pages/ReviewPage";
import { AccountPage } from "./pages/AccountPage";
import { ArrowLeft } from "lucide-react";
import { AssistantPage } from "./pages/AssistantPage";
import { ChatPage } from "./pages/ChatPage";
import { ConnectorsPage } from "./pages/ConnectorsPage";
import { WhatIKnowPage } from "./pages/WhatIKnowPage";
import { HelpPage } from "./pages/HelpPage";
import { KnowledgeHubPage } from "./pages/KnowledgeHubPage";
import { LandingPage } from "./pages/LandingPage";
import { LoginPage } from "./pages/LoginPage";
import { PlaceholderView, VIEW_COPY } from "./pages/PlaceholderView";

/** Sidebar badges: spinner while a section is being worked on, then its finding count. */
function runBadges(run) {
  const badges = { report: "locked" };
  if (!run) return badges;
  if (["reviewed", "approved", "exported"].includes(run.review_state)) delete badges.report;
  const active = ACTIVE.includes(run.status);
  for (const s of SECTIONS) {
    const st = run.sections?.[s]?.status;
    if (active && (!st || ["queued", "running", "analyzed"].includes(st))) badges[s] = "running";
    else if (st === "unavailable" || st === "failed") badges[s] = "!";
    else badges[s] = run.counts?.[s] || 0;
  }
  if (active) badges.chat = "running";
  if (run.pending_review) badges.reviews = run.pending_review;
  return badges;
}

function Workspace() {
  const { user, logout } = useAuth();
  const { currentProject, loading, error } = useProjects();
  const runCtx = useRun();
  const wasActive = React.useRef(false);
  const [activeTab, setActiveTab] = useState("chat");
  const [conversationId, setConversationId] = useState(null);
  const [chatKey, setChatKey] = useState(0);

  const openConversation = useCallback((id) => {
    setConversationId(id);
    setActiveTab("chat");
  }, []);

  const backToChat = useCallback(() => {
    setConversationId(null);
    setChatKey((k) => k + 1);
    setActiveTab("chat");
  }, []);

  // "+ Run new analysis" starts the pipeline and shows its progress in Chat.
  const startNew = useCallback(() => {
    backToChat();
    if (!runCtx.active) runCtx.start().catch(() => {});
  }, [backToChat, runCtx]);

  // The checkpoint opens on its own when an analysis finishes while you watch it in Chat.
  useEffect(() => {
    const status = runCtx.run?.status;
    const active = ACTIVE.includes(status);
    if (wasActive.current && !active && ["completed", "partial"].includes(status) && runCtx.run?.pending_review > 0) {
      setActiveTab((tab) => (tab === "chat" ? "reviews" : tab));
    }
    wasActive.current = active;
  }, [runCtx.run?.status, runCtx.run?.pending_review]);

  // Switching project returns to that project's chat (ChatPage is keyed by project).
  useEffect(() => {
    if (!currentProject?.id) return;
    setConversationId(null);
    setActiveTab("chat");
  }, [currentProject?.id]);

  return (
    <Layout
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      badges={runBadges(runCtx.run)}
      user={user}
      onLogout={logout}
      onNewAnalysis={startNew}
    >
      {loading ? (
        <LoadingState message="Loading your projects..." />
      ) : error ? (
        <ErrorBanner message={error} onRetry={() => window.location.reload()} />
      ) : (
        <>
          {activeTab === "chat" &&
            (conversationId ? (
              // A past conversation opened from the Knowledge Hub.
              <div className="space-y-3">
                <button type="button" className="btn btn-ghost btn-sm" onClick={backToChat}>
                  <ArrowLeft aria-hidden="true" /> Back to project chat
                </button>
                <AssistantPage
                  key={conversationId}
                  conversationId={conversationId}
                  onConversationChange={setConversationId}
                  onNavigate={setActiveTab}
                />
              </div>
            ) : (
              <ChatPage key={`${currentProject?.id}-${chatKey}`} onNavigate={setActiveTab} />
            ))}
          {activeTab === "know" && <WhatIKnowPage onNavigate={setActiveTab} />}
          {activeTab === "connectors" && <ConnectorsPage />}
          {activeTab === "knowledge" && <KnowledgeHubPage onOpenConversation={openConversation} />}
          {activeTab === "account" && <AccountPage />}
          {activeTab === "help" && <HelpPage />}
          {activeTab === "overview" && <OverviewPage onNavigate={setActiveTab} onStart={startNew} />}
          {SECTIONS.includes(activeTab) && <SectionPage key={activeTab} section={activeTab} onStart={startNew} />}
          {activeTab === "reviews" && <ReviewPage onNavigate={setActiveTab} onStart={startNew} />}
          {activeTab === "report" && <ReportPage onNavigate={setActiveTab} />}
          {activeTab === "history" && <HistoryPage onNavigate={setActiveTab} />}
          {VIEW_COPY[activeTab] && !SECTIONS.includes(activeTab) && !["overview", "reviews", "report", "history"].includes(activeTab) && (
            <PlaceholderView view={activeTab} onStart={startNew} />
          )}
        </>
      )}
    </Layout>
  );
}

export function AuthenticatedShell() {
  const { user, initializing, enterDemo } = useAuth();
  // Landing page first for logged-out visitors; auth opens on demand.
  const [authView, setAuthView] = useState(null); // null | "login" | "register"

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
          onDemo={() => enterDemo().catch(() => setAuthView("login"))}
        />
      );
    }
    return <LoginPage initialMode={authView} onBack={() => setAuthView(null)} />;
  }

  return (
    <ProjectProvider>
      <RunProvider>
        <Workspace />
      </RunProvider>
    </ProjectProvider>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AuthenticatedShell />
    </AuthProvider>
  );
}
