import React, { useState } from "react";
import {
  Activity,
  Building2,
  CheckSquare,
  FileText,
  LogOut,
  Menu,
  MessageSquare,
  Radar,
  X,
} from "lucide-react";

const NAV_ITEMS = [
  { id: "dashboard", label: "Dashboard", icon: Activity },
  { id: "competitors", label: "Competitors", icon: Building2 },
  { id: "reviews", label: "Review Queue", icon: CheckSquare },
];

const COMING_SOON_ITEMS = [
  { id: "reports", label: "Reports (Phase 6)", icon: FileText },
  { id: "chat", label: "Research Chat (Phase 6)", icon: MessageSquare },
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

  const handleSelect = (id) => {
    onSelectTab(id);
    setMobileOpen(false);
  };

  const navContent = (
    <div className="flex h-full flex-col justify-between">
      <div>
        <div className="flex items-center gap-2.5 border-b border-slate-800 px-5 py-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 text-white">
            <Radar className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-white">
              SignalDesk AI
            </div>
            <div className="text-xs text-slate-400">Competitor Intel</div>
          </div>
        </div>

        <nav aria-label="Primary Navigation" className="space-y-1 p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                  isActive
                    ? "bg-indigo-600/20 text-indigo-300 ring-1 ring-indigo-500/40"
                    : "text-slate-300 hover:bg-slate-800/80 hover:text-white"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4" />
                  {item.label}
                </span>
                {item.id === "reviews" && pendingReviewsCount > 0 && (
                  <span className="rounded-full bg-indigo-500 px-2 py-0.5 text-xs font-semibold text-white">
                    {pendingReviewsCount}
                  </span>
                )}
              </button>
            );
          })}

          <div className="pt-4">
            <div className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Upcoming
            </div>
            {COMING_SOON_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.id}
                  className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs text-slate-500"
                >
                  <Icon className="h-4 w-4" />
                  <span>{item.label}</span>
                </div>
              );
            })}
          </div>
        </nav>
      </div>

      <div className="border-t border-slate-800 p-4">
        <div className="truncate text-xs font-medium text-slate-200">
          {user?.full_name || user?.email}
        </div>
        {user?.full_name && (
          <div className="truncate text-xs text-slate-400">{user.email}</div>
        )}
        <button
          type="button"
          onClick={onLogout}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 md:flex">
      {/* Desktop Sidebar */}
      <aside className="hidden md:fixed md:inset-y-0 md:flex md:w-64 md:flex-col md:border-r md:border-slate-800 md:bg-slate-900/90">
        {navContent}
      </aside>

      {/* Mobile Header */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-800 bg-slate-900/95 px-4 py-3 backdrop-blur md:hidden">
        <div className="flex items-center gap-2">
          <Radar className="h-5 w-5 text-indigo-400" />
          <span className="text-sm font-bold text-white">SignalDesk AI</span>
        </div>
        <button
          type="button"
          aria-label="Toggle navigation menu"
          onClick={() => setMobileOpen((prev) => !prev)}
          className="rounded-lg border border-slate-700 p-2 text-slate-300 hover:bg-slate-800"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </header>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-50 flex w-64 flex-col border-r border-slate-800 bg-slate-900">
            {navContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 md:pl-64">
        <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </div>
      </main>
    </div>
  );
}
