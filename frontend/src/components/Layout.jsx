import React, { useState } from "react";
import {
  Bell,
  Bot,
  Bookmark,
  Building2,
  ChevronLeft,
  ChevronRight,
  FileText,
  Home,
  LifeBuoy,
  Lightbulb,
  LogOut,
  Menu,
  MessageSquareQuote,
  Radar,
  Search,
  Settings as SettingsIcon,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Trophy,
  X,
} from "lucide-react";
import { loadRuns } from "../lib/researchStore";

const NAV_GROUPS = [
  {
    label: "MAIN MENU",
    items: [
      { id: "dashboard", label: "Dashboard", icon: Home },
      { id: "agent", label: "AI Research Agent", icon: Bot },
      { id: "market", label: "Market Research", icon: Radar },
      { id: "competitors", label: "Competitor Analysis", icon: Trophy },
      { id: "customers", label: "Customer Insights", icon: MessageSquareQuote },
      { id: "opportunities", label: "Opportunity Discovery", icon: Lightbulb },
    ],
  },
  {
    label: "WORKSPACE",
    items: [
      { id: "reviews", label: "Human Review Center", icon: ShieldCheck },
      { id: "reports", label: "Reports & History", icon: FileText },
      { id: "saved", label: "Saved Research", icon: Bookmark },
    ],
  },
  {
    label: "PREFERENCES",
    items: [
      { id: "profile", label: "My Startup Profile", icon: Building2 },
      { id: "settings", label: "Settings", icon: SettingsIcon },
    ],
  },
  {
    label: "SUPPORT",
    items: [{ id: "help", label: "Help & Support", icon: LifeBuoy }],
  },
];

export function Layout({
  activeTab,
  onSelectTab,
  pendingReviewsCount = 0,
  user,
  onLogout,
  children,
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [showNotif, setShowNotif] = useState(false);
  const [draftCount, setDraftCount] = useState(0);

  const handleSelect = (id) => {
    onSelectTab(id);
    setMobileOpen(false);
    setShowNotif(false);
  };

  const displayName = user?.full_name || user?.email || "User";
  const avatarInitial = displayName.charAt(0).toUpperCase();

  const openNotifications = () => {
    setDraftCount(loadRuns().filter((r) => r.status === "draft").length);
    setShowNotif((v) => !v);
  };

  const renderNav = (isCollapsed, showToggle) => (
    <div className="flex h-full flex-col justify-between overflow-y-auto">
      <div>
        <div
          className={`border-b border-[#ecdcc8] pb-5 pt-6 ${
            isCollapsed ? "flex flex-col items-center px-2" : "px-5"
          }`}
        >
          <div className={`flex items-center ${isCollapsed ? "flex-col gap-2" : "justify-between"}`}>
            <div className={`flex items-center gap-2.5 ${isCollapsed ? "flex-col" : ""}`}>
              <TrendingUp className="h-9 w-9 shrink-0 text-[#67132b]" strokeWidth={2.6} />
              {!isCollapsed && (
                <div className="text-left">
                  <div className="font-display-serif text-xl font-bold leading-tight text-[#5c1126]">
                    SignalDesk AI
                  </div>
                  <div className="text-xs font-medium text-[#6b5844]">Startup Intelligence</div>
                </div>
              )}
            </div>
            {showToggle && (
              <button
                type="button"
                aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
                onClick={() => setCollapsed((v) => !v)}
                className="rounded-full border border-[#ddc9ae] bg-white/80 p-1.5 text-[#67132b] transition hover:border-[#67132b]"
              >
                {isCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
              </button>
            )}
          </div>
        </div>

        <nav aria-label="Primary Navigation" className={isCollapsed ? "space-y-1.5 p-2" : "p-4"}>
          {NAV_GROUPS.map((group) => (
            <div key={group.label}>
              {!isCollapsed && (
                <div className="px-3 pb-1.5 pt-4 text-[10px] font-bold tracking-[0.18em] text-[#9b8a76] first:pt-1">
                  {group.label}
                </div>
              )}
              <div className="space-y-1.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={isCollapsed ? item.label : undefined}
                      aria-label={item.label}
                      onClick={() => handleSelect(item.id)}
                      className={`relative flex w-full items-center text-sm font-semibold transition ${
                        isCollapsed
                          ? "justify-center rounded-2xl px-0 py-3"
                          : "justify-between rounded-full px-4 py-2.5"
                      } ${
                        isActive
                          ? "bg-[#67132b] text-white shadow-md shadow-[#67132b]/25"
                          : "text-[#3d2c1c] hover:bg-[#f3e2d3] hover:text-[#67132b]"
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <Icon className="h-4.5 w-4.5 shrink-0" />
                        {!isCollapsed && item.label}
                      </span>
                      {item.id === "reviews" && pendingReviewsCount > 0 && (
                        <span
                          className={`absolute right-2 top-2 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold ${
                            isActive ? "bg-white text-[#67132b]" : "bg-[#67132b] text-white"
                          } ${isCollapsed ? "" : "static ml-2"}`}
                        >
                          {pendingReviewsCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          {/* Logout (SUPPORT group action) */}
          <button
            type="button"
            title={isCollapsed ? "Logout" : undefined}
            aria-label="Logout"
            onClick={onLogout}
            className={`mt-4 flex w-full items-center text-sm font-semibold text-[#3d2c1c] transition hover:bg-[#f3e2d3] hover:text-[#67132b] ${
              isCollapsed ? "justify-center rounded-2xl px-0 py-3" : "rounded-full px-4 py-2.5"
            }`}
          >
            <span className="flex items-center gap-3">
              <LogOut className="h-4.5 w-4.5 shrink-0" />
              {!isCollapsed && "Logout"}
            </span>
          </button>
        </nav>

        {/* Upgrade card */}
        {!isCollapsed && (
          <div className="mx-4 mt-2 rounded-2xl border border-[#ecdcc8] bg-[#fdf3e7] p-4 text-center">
            <Sparkles className="mx-auto h-5 w-5 text-[#67132b]" />
            <p className="mt-2 text-sm font-semibold leading-snug text-[#3d2c1c]">
              Upgrade to
              <br />
              Pro Plan
            </p>
            <button
              type="button"
              onClick={() => handleSelect("reports")}
              className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#67132b] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#7d1a36]"
            >
              <FileText className="h-3.5 w-3.5" />
              View Plans →
            </button>
          </div>
        )}
      </div>

      <div className="border-t border-[#ecdcc8] p-4">
        <div className={`flex items-center gap-3 ${isCollapsed ? "flex-col" : ""}`}>
          <div className="relative shrink-0">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#67132b] text-sm font-bold text-white">
              {avatarInitial}
            </div>
            <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-[#fdf8f0] bg-emerald-500" />
          </div>
          {!isCollapsed && (
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-bold text-[#241a12]">
                {user?.full_name || user?.email}
              </div>
              <div className="flex items-center gap-1.5 text-xs text-[#6b5844]">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                Online
              </div>
            </div>
          )}
        </div>
        {!isCollapsed && (
          <button
            type="button"
            onClick={onLogout}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-full border border-[#ddc9ae] bg-white/70 px-3 py-2 text-xs font-semibold text-[#67132b] transition hover:border-[#67132b]"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-[#f7f0e6] text-[#241a12] md:flex-row">
      {/* Desktop Sidebar (collapsible) */}
      <aside
        className={`hidden border-r border-[#ecdcc8] bg-[#fdf8f0]/95 shadow-[1px_0_0_0_rgba(103,19,43,0.04)] transition-all duration-300 md:fixed md:inset-y-0 md:flex md:flex-col ${
          collapsed ? "md:w-20" : "md:w-64"
        }`}
      >
        {renderNav(collapsed, true)}
      </aside>

      {/* Mobile Header */}
      <header className="sticky top-0 z-30 flex shrink-0 items-center justify-between border-b border-[#ecdcc8] bg-[#fdf8f0]/95 px-4 py-3 backdrop-blur md:hidden">
        <div className="flex items-center gap-2">
          <TrendingUp className="h-6 w-6 text-[#67132b]" />
          <span className="font-display-serif text-lg font-bold text-[#5c1126]">
            SignalDesk AI
          </span>
        </div>
        <button
          type="button"
          aria-label="Toggle navigation menu"
          onClick={() => setMobileOpen((prev) => !prev)}
          className="rounded-lg border border-[#ddc9ae] p-2 text-[#67132b]"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </header>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-50 flex w-64 flex-col border-r border-[#ecdcc8] bg-[#fdf8f0]">
            {renderNav(false, false)}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <main
        className={`flex min-h-0 flex-1 flex-col transition-[padding] duration-300 ${
          collapsed ? "md:pl-20" : "md:pl-64"
        }`}
      >
        {/* Top utility bar: search, notifications, avatar */}
        <div className="flex w-full shrink-0 items-center gap-3 px-4 pt-5 sm:px-6 lg:px-8">
          <div className="relative min-w-0 flex-1 sm:max-w-xl">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4.5 w-4.5 -translate-y-1/2 text-[#67132b]" />
            <input
              type="search"
              aria-label="Search competitors, URLs, or keywords"
              placeholder="Search competitors, URLs, or keywords..."
              className="w-full rounded-full border border-[#ddc9ae] bg-white/80 py-2.5 pl-11 pr-4 text-sm text-[#241a12] shadow-sm placeholder-[#9b8a76] focus:border-[#67132b] focus:outline-none"
              onKeyDown={(e) => {
                if (e.key === "Enter") handleSelect("agent");
              }}
            />
          </div>

          <div className="relative shrink-0">
            <button
              type="button"
              aria-label="Notifications"
              aria-expanded={showNotif}
              onClick={openNotifications}
              className="relative rounded-full border border-[#ddc9ae] bg-white/80 p-2.5 text-[#67132b] transition hover:border-[#67132b]"
            >
              <Bell className="h-5 w-5" />
              {(pendingReviewsCount > 0 || draftCount > 0) && (
                <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-red-500" />
              )}
            </button>
            {showNotif && (
              <div className="absolute right-0 top-full z-40 mt-2 w-72 rounded-2xl border border-[#ecdcc8] bg-white p-2 shadow-xl">
                <p className="px-3 pb-1.5 pt-2 text-xs font-bold uppercase tracking-wide text-[#9b8a76]">
                  Notifications
                </p>
                <button
                  type="button"
                  onClick={() => handleSelect("reviews")}
                  className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-[#3d2c1c] hover:bg-[#fdf3e7]"
                >
                  Human review required
                  <span className="rounded-full bg-[#67132b] px-2 py-0.5 text-xs font-bold text-white">
                    {pendingReviewsCount}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSelect("agent")}
                  className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-[#3d2c1c] hover:bg-[#fdf3e7]"
                >
                  Agent drafts awaiting approval
                  <span className="rounded-full bg-[#67132b] px-2 py-0.5 text-xs font-bold text-white">
                    {draftCount}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSelect("reports")}
                  className="flex w-full rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-[#3d2c1c] hover:bg-[#fdf3e7]"
                >
                  Reports generated — view in Reports &amp; History
                </button>
              </div>
            )}
          </div>

          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#67132b] text-sm font-bold text-white shadow-md shadow-[#67132b]/25"
            aria-label={displayName}
            title={displayName}
          >
            {avatarInitial}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </div>
      </main>
    </div>
  );
}
