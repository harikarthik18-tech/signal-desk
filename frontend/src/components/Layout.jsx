import React, { useState } from "react";
import {
  Bell,
  ChartColumn,
  FileText,
  Home,
  LogOut,
  Menu,
  MessageSquare,
  Search,
  Sparkles,
  Star,
  TrendingUp,
  Trophy,
  X,
} from "lucide-react";

const NAV_ITEMS = [
  { id: "dashboard", label: "Dashboard", icon: Home },
  { id: "studio", label: "AI Studio", icon: Sparkles },
  { id: "competitors", label: "Competitors", icon: Trophy },
  { id: "reviews", label: "Review Queue", icon: Star },
  { id: "reports", label: "Reports", icon: ChartColumn },
  { id: "chat", label: "Research Chat", icon: MessageSquare },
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

  const displayName = user?.full_name || user?.email || "User";
  const avatarInitial = displayName.charAt(0).toUpperCase();

  const navContent = (
    <div className="flex h-full flex-col justify-between">
      <div>
        <div className="flex flex-col items-center border-b border-[#ecdcc8] px-5 pb-5 pt-6 text-center">
          <TrendingUp className="h-9 w-9 text-[#67132b]" strokeWidth={2.6} />
          <div className="font-display-serif mt-2 text-xl font-bold leading-tight text-[#5c1126]">
            SignalDesk AI
          </div>
          <div className="text-xs font-medium text-[#6b5844]">Competitor Intelligence</div>
        </div>

        <nav aria-label="Primary Navigation" className="space-y-1.5 p-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                className={`flex w-full items-center justify-between rounded-full px-4 py-2.5 text-sm font-semibold transition ${
                  isActive
                    ? "bg-[#67132b] text-white shadow-md shadow-[#67132b]/25"
                    : "text-[#3d2c1c] hover:bg-[#f3e2d3] hover:text-[#67132b]"
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="h-4.5 w-4.5" />
                  {item.label}
                </span>
                {item.id === "reviews" && pendingReviewsCount > 0 && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                      isActive ? "bg-white text-[#67132b]" : "bg-[#67132b] text-white"
                    }`}
                  >
                    {pendingReviewsCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Upgrade card */}
        <div className="mx-4 mt-4 rounded-2xl border border-[#ecdcc8] bg-[#fdf3e7] p-4 text-center">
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
      </div>

      <div className="border-t border-[#ecdcc8] p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#67132b] text-sm font-bold text-white">
            {avatarInitial}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-bold text-[#241a12]">
              {user?.full_name || user?.email}
            </div>
            <div className="flex items-center gap-1.5 text-xs text-[#6b5844]">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              Online
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-full border border-[#ddc9ae] bg-white/70 px-3 py-2 text-xs font-semibold text-[#67132b] transition hover:border-[#67132b]"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-[#f7f0e6] text-[#241a12] md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden border-r border-[#ecdcc8] bg-[#fdf8f0]/95 shadow-[1px_0_0_0_rgba(103,19,43,0.04)] md:fixed md:inset-y-0 md:flex md:w-64 md:flex-col">
        {navContent}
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
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-50 flex w-64 flex-col border-r border-[#ecdcc8] bg-[#fdf8f0]">
            {navContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <main className="flex min-h-0 flex-1 flex-col md:pl-64">
        {/* Top utility bar: search, alerts, avatar */}
        <div className="flex w-full shrink-0 items-center gap-3 px-4 pt-5 sm:px-6 lg:px-8">
          <div className="relative min-w-0 flex-1 sm:max-w-xl">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4.5 w-4.5 -translate-y-1/2 text-[#67132b]" />
            <input
              type="search"
              aria-label="Search competitors, URLs, or keywords"
              placeholder="Search competitors, URLs, or keywords..."
              className="w-full rounded-full border border-[#ddc9ae] bg-white/80 py-2.5 pl-11 pr-4 text-sm text-[#241a12] shadow-sm placeholder-[#9b8a76] focus:border-[#67132b] focus:outline-none"
              onKeyDown={(e) => {
                if (e.key === "Enter") handleSelect("chat");
              }}
            />
          </div>
          <button
            type="button"
            aria-label="View pending reviews"
            onClick={() => handleSelect("reviews")}
            className="relative shrink-0 rounded-full border border-[#ddc9ae] bg-white/80 p-2.5 text-[#67132b] transition hover:border-[#67132b]"
          >
            <Bell className="h-5 w-5" />
            {pendingReviewsCount > 0 && (
              <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-red-500" />
            )}
          </button>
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
