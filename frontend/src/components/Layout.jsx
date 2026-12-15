import React, { useEffect, useState } from "react";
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
  { id: "reports", label: "Reports", icon: FileText },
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

  useEffect(() => {
    if (!mobileOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        setMobileOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [mobileOpen]);

  const handleSelect = (id) => {
    onSelectTab(id);
    setMobileOpen(false);
  };

  const userInitial = (user?.full_name || user?.email || "U")
    .trim()
    .charAt(0)
    .toUpperCase();

  const iconRail = (
    <div className="flex h-full flex-col items-center justify-between py-3.5">
      {/* Top Brand Logo + Icon-Only Directory Links */}
      <div className="flex w-full flex-col items-center gap-3">
        <button
          type="button"
          onClick={() => handleSelect("dashboard")}
          title="SignalDesk AI"
          aria-label="SignalDesk AI"
          className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-secondary-bg shadow-md transition hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-light-sand"
        >
          <Radar className="h-5 w-5" />
        </button>

        <div className="h-px w-8 bg-beige/25" />

        <nav
          aria-label="Primary Navigation"
          className="flex w-full flex-col items-center gap-1.5 px-2"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            const showBadge = item.id === "reviews" && pendingReviewsCount > 0;
            return (
              <button
                key={item.id}
                type="button"
                aria-label={item.label}
                title={
                  showBadge
                    ? `${item.label} (${pendingReviewsCount} pending)`
                    : item.label
                }
                onClick={() => handleSelect(item.id)}
                className={`group relative flex h-11 w-11 items-center justify-center rounded-xl transition focus-visible:outline-2 focus-visible:outline-light-sand ${
                  isActive
                    ? "bg-primary text-secondary-bg ring-1 ring-beige/40"
                    : "text-beige hover:bg-secondary-bg/10 hover:text-secondary-bg"
                }`}
              >
                <Icon className="h-5 w-5" />
                {showBadge && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-secondary-bg px-1 text-[10px] font-bold text-primary ring-2 ring-dark">
                    {pendingReviewsCount}
                  </span>
                )}
                {/* Hover tooltip */}
                <span className="pointer-events-none absolute left-14 z-50 whitespace-nowrap rounded-md border border-beige/30 bg-dark px-2.5 py-1 text-xs font-medium text-secondary-bg opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
                  {item.label}
                </span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom User Initial + Sign Out Icon */}
      <div className="flex w-full flex-col items-center gap-2 border-t border-beige/20 pt-3">
        <div
          title={user?.full_name ? `${user.full_name} (${user.email})` : user?.email}
          className="flex h-9 w-9 items-center justify-center rounded-full border border-beige/35 bg-primary/85 text-xs font-bold text-secondary-bg"
        >
          {userInitial}
        </div>
        <button
          type="button"
          aria-label="Sign out"
          title="Sign out"
          onClick={onLogout}
          className="group relative flex h-10 w-10 items-center justify-center rounded-xl border border-beige/25 bg-dark text-beige transition hover:border-beige/50 hover:bg-secondary-bg/10 hover:text-secondary-bg focus-visible:outline-2 focus-visible:outline-light-sand"
        >
          <LogOut className="h-4 w-4" />
          <span className="pointer-events-none absolute left-14 z-50 whitespace-nowrap rounded-md border border-beige/30 bg-dark px-2.5 py-1 text-xs font-medium text-secondary-bg opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
            Sign out
          </span>
        </button>
      </div>
    </div>
  );

  const mobileNavContent = (
    <div className="flex h-full flex-col justify-between bg-dark text-secondary-bg">
      <div>
        <div className="flex items-center gap-2.5 border-b border-beige/20 px-4 py-3.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-secondary-bg">
            <Radar className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-secondary-bg">
              SignalDesk AI
            </div>
            <div className="text-[11px] text-beige">Competitor Intel</div>
          </div>
        </div>
        <nav aria-label="Mobile Navigation" className="space-y-1 p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition ${
                  isActive
                    ? "bg-primary text-secondary-bg ring-1 ring-beige/40"
                    : "text-beige hover:bg-secondary-bg/10 hover:text-secondary-bg"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4" />
                  {item.label}
                </span>
                {item.id === "reviews" && pendingReviewsCount > 0 && (
                  <span className="rounded-full bg-secondary-bg px-2 py-0.5 text-xs font-semibold text-primary">
                    {pendingReviewsCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>
      <div className="border-t border-beige/20 p-4">
        <div className="truncate text-xs font-medium text-secondary-bg">
          {user?.full_name || user?.email}
        </div>
        {user?.full_name && (
          <div className="truncate text-xs text-beige">{user.email}</div>
        )}
        <button
          type="button"
          onClick={onLogout}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-beige/30 bg-dark px-3 py-2 text-xs font-medium text-beige transition hover:bg-secondary-bg/10 hover:text-secondary-bg"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen overflow-x-hidden bg-primary-bg text-text md:flex">
      {/* Desktop Icon-Only Sidebar Rail */}
      <aside className="hidden md:fixed md:inset-y-0 md:z-30 md:flex md:w-16 md:flex-col md:border-r md:border-beige/25 md:bg-dark">
        {iconRail}
      </aside>

      {/* Mobile Header */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-beige/25 bg-dark px-4 py-2.5 text-secondary-bg md:hidden">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-primary text-secondary-bg">
            <Radar className="h-4 w-4" />
          </div>
          <span className="text-sm font-bold text-secondary-bg">SignalDesk AI</span>
        </div>
        <button
          type="button"
          aria-label="Toggle navigation menu"
          aria-expanded={mobileOpen}
          onClick={() => setMobileOpen((prev) => !prev)}
          className="rounded-lg border border-beige/30 p-1.5 text-beige hover:bg-secondary-bg/10 hover:text-secondary-bg"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </header>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div
            className="fixed inset-0 bg-dark/60"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-50 flex w-64 max-w-[80vw] flex-col border-r border-beige/25 bg-dark">
            {mobileNavContent}
          </aside>
        </div>
      )}

      {/* Main Content — fills remaining width & height cleanly */}
      <main className="flex min-h-screen min-w-0 flex-1 flex-col md:pl-16">
        <div className="mx-auto flex w-full max-w-[1720px] flex-1 flex-col px-4 py-4 sm:px-6 sm:py-5 lg:px-7">
          {children}
        </div>
      </main>
    </div>
  );
}
