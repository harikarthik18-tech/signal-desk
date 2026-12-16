import React, { useEffect, useRef, useState } from "react";
import {
  Bell,
  Bookmark,
  Bot,
  Brain,
  Building2,
  ChevronsLeft,
  ChevronsRight,
  FileText,
  LayoutDashboard,
  LifeBuoy,
  Lightbulb,
  LogOut,
  Menu,
  MessageCircle,
  Mic,
  Plug,
  MessageSquareQuote,
  Radar,
  Search,
  Settings as SettingsIcon,
  ShieldCheck,
  Swords,
  X,
} from "lucide-react";
import { loadRuns } from "../lib/researchStore";

const NAV_GROUPS = [
  {
    label: "Main",
    items: [
      { id: "assistant", label: "Ask SignalDesk", icon: MessageCircle },
      { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
      { id: "agent", label: "AI Research Agent", icon: Bot },
      { id: "market", label: "Market Research", icon: Radar },
      { id: "competitors", label: "Competitor Analysis", icon: Swords },
      { id: "customers", label: "Customer Insights", icon: MessageSquareQuote },
      { id: "opportunities", label: "Opportunity Discovery", icon: Lightbulb },
      { id: "meetings", label: "Meeting Notes", icon: Mic },
    ],
  },
  {
    label: "Workspace",
    items: [
      { id: "reviews", label: "Human Review Center", icon: ShieldCheck },
      { id: "knowledge", label: "Knowledge Hub", icon: Brain },
      { id: "reports", label: "Reports & History", icon: FileText },
      { id: "saved", label: "Saved Research", icon: Bookmark },
    ],
  },
  {
    label: "Preferences",
    items: [
      { id: "profile", label: "My Startup Profile", icon: Building2 },
      { id: "integrations", label: "Integrations", icon: Plug },
      { id: "settings", label: "Settings", icon: SettingsIcon },
    ],
  },
  {
    label: "Support",
    items: [{ id: "help", label: "Help & Support", icon: LifeBuoy }],
  },
];

function Wordmark({ compact = false }) {
  return (
    <span className="flex items-center gap-2">
      <span
        aria-hidden="true"
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-sm bg-accent text-xs font-semibold text-on-accent"
      >
        S
      </span>
      {!compact && <span className="text-base font-semibold tracking-tight text-fg">SignalDesk</span>}
    </span>
  );
}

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
  const notifRef = useRef(null);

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

  // Close menus with Escape; close the notifications menu on outside click.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") {
        setShowNotif(false);
        setMobileOpen(false);
      }
    };
    const onClick = (e) => {
      if (notifRef.current && !notifRef.current.contains(e.target)) setShowNotif(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, []);

  const renderNav = (isCollapsed, showToggle) => (
    <div className="flex h-full flex-col">
      <div
        className={`flex h-14 shrink-0 items-center border-b border-line ${
          isCollapsed ? "justify-center px-2" : "justify-between px-4"
        }`}
      >
        {!isCollapsed && <Wordmark />}
        {showToggle && (
          <button
            type="button"
            aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            onClick={() => setCollapsed((v) => !v)}
            className="btn btn-ghost btn-sm btn-icon"
          >
            {isCollapsed ? <ChevronsRight /> : <ChevronsLeft />}
          </button>
        )}
      </div>

      <nav aria-label="Primary Navigation" className="flex-1 overflow-y-auto px-2 py-3">
        {NAV_GROUPS.map((group, gi) => (
          <div key={group.label} className={gi > 0 ? "mt-4" : ""}>
            {isCollapsed ? (
              gi > 0 && <div className="mx-2 mb-3 border-t border-line" aria-hidden="true" />
            ) : (
              <div className="px-2.5 pb-1 text-xs font-medium text-fg-subtle">{group.label}</div>
            )}
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                const showCount = item.id === "reviews" && pendingReviewsCount > 0;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      title={isCollapsed ? item.label : undefined}
                      aria-label={item.label}
                      aria-current={isActive ? "page" : undefined}
                      onClick={() => handleSelect(item.id)}
                      className={`relative flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-md text-sm transition-colors ${
                        isCollapsed ? "justify-center px-0" : "px-2.5"
                      } ${
                        isActive
                          ? "bg-subtle font-medium text-fg"
                          : "text-fg-muted hover:bg-subtle hover:text-fg"
                      }`}
                    >
                      {isActive && (
                        <span
                          aria-hidden="true"
                          className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-fg"
                        />
                      )}
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      {!isCollapsed && <span className="flex-1 truncate text-left">{item.label}</span>}
                      {showCount &&
                        (isCollapsed ? (
                          <span
                            aria-hidden="true"
                            className="absolute right-1.5 top-1 h-1.5 w-1.5 rounded-full bg-fg"
                          />
                        ) : (
                          <span className="count">{pendingReviewsCount}</span>
                        ))}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className={`shrink-0 border-t border-line p-2 ${isCollapsed ? "space-y-1" : ""}`}>
        <div className={`flex items-center gap-2.5 ${isCollapsed ? "flex-col" : "px-1.5 py-1"}`}>
          <span
            aria-hidden="true"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line-strong bg-subtle text-xs font-medium text-fg"
          >
            {avatarInitial}
          </span>
          {!isCollapsed && (
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium text-fg">{displayName}</div>
              {user?.full_name && user?.email && (
                <div className="truncate text-xs text-fg-subtle">{user.email}</div>
              )}
            </div>
          )}
          <button
            type="button"
            onClick={onLogout}
            aria-label="Logout"
            title="Log out"
            className="btn btn-ghost btn-sm btn-icon"
          >
            <LogOut />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-canvas text-fg md:flex-row">
      {/* Desktop sidebar (collapsible) */}
      <aside
        className={`hidden border-r border-line bg-surface md:fixed md:inset-y-0 md:flex md:flex-col ${
          collapsed ? "md:w-16" : "md:w-60"
        }`}
      >
        {renderNav(collapsed, true)}
      </aside>

      {/* Mobile header */}
      <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between border-b border-line bg-surface px-4 md:hidden">
        <Wordmark />
        <button
          type="button"
          aria-label="Toggle navigation menu"
          aria-expanded={mobileOpen}
          onClick={() => setMobileOpen((prev) => !prev)}
          className="btn btn-secondary btn-icon"
        >
          {mobileOpen ? <X /> : <Menu />}
        </button>
      </header>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div className="fixed inset-0 bg-fg/40" onClick={() => setMobileOpen(false)} aria-hidden="true" />
          <aside className="relative z-50 flex w-64 max-w-[85vw] flex-col border-r border-line bg-surface">
            {renderNav(false, false)}
          </aside>
        </div>
      )}

      {/* Main content */}
      <main className={`flex min-h-0 flex-1 flex-col ${collapsed ? "md:pl-16" : "md:pl-60"}`}>
        {/* Top bar: search, notifications */}
        <div className="flex h-14 w-full shrink-0 items-center gap-3 border-b border-line bg-surface px-4 sm:px-6 lg:px-8">
          <div className="relative min-w-0 flex-1 sm:max-w-md">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-subtle"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Search competitors, URLs, or keywords"
              placeholder="Search competitors, URLs, or keywords"
              className="input pl-9"
              onKeyDown={(e) => {
                if (e.key === "Enter") handleSelect("agent");
              }}
            />
          </div>

          <div className="relative ml-auto shrink-0" ref={notifRef}>
            <button
              type="button"
              aria-label="Notifications"
              aria-haspopup="menu"
              aria-expanded={showNotif}
              onClick={openNotifications}
              className="btn btn-ghost btn-icon relative"
            >
              <Bell />
              {(pendingReviewsCount > 0 || draftCount > 0) && (
                <span aria-hidden="true" className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-fg" />
              )}
            </button>
            {showNotif && (
              <div
                role="menu"
                aria-label="Notifications"
                className="absolute right-0 top-full z-40 mt-2 w-72 overflow-hidden rounded-lg border border-line bg-surface shadow-lg"
              >
                <p className="border-b border-line px-3 py-2 text-xs font-medium text-fg-subtle">Notifications</p>
                <div className="p-1">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleSelect("reviews")}
                    className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-md px-2.5 py-2 text-left text-sm text-fg hover:bg-subtle"
                  >
                    Human review required
                    <span className="count">{pendingReviewsCount}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleSelect("reviews")}
                    className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-md px-2.5 py-2 text-left text-sm text-fg hover:bg-subtle"
                  >
                    Agent drafts awaiting approval
                    <span className="count">{draftCount}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleSelect("reports")}
                    className="flex w-full cursor-pointer rounded-md px-2.5 py-2 text-left text-sm text-fg hover:bg-subtle"
                  >
                    Generated reports — open Reports &amp; History
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</div>
      </main>
    </div>
  );
}
