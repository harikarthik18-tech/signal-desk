import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Brain,
  Check,
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  Copy,
  FileText,
  History,
  LayoutDashboard,
  LifeBuoy,
  Lightbulb,
  Loader2,
  Lock,
  LogOut,
  Menu,
  MessageCircle,
  MessageSquareQuote,
  Pencil,
  Plug,
  Plus,
  Radar,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Swords,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { extractErrorMessage } from "../api/client";
import { useProjects } from "../context/ProjectContext";
import { sectionDotClass } from "./RunProgress";

/**
 * Sidebar map. Result views (Current analysis) are read-only and fill in
 * automatically from the pipeline; the only place to type is Chat.
 */
export const NAV_GROUPS = [
  {
    label: "Current analysis",
    items: [
      { id: "chat", label: "Chat", icon: MessageCircle },
      { id: "overview", label: "Overview", icon: LayoutDashboard },
      { id: "market", label: "Market", icon: Radar },
      { id: "competitors", label: "Competitors", icon: Swords },
      { id: "customers", label: "Customer Insights", icon: MessageSquareQuote },
      { id: "opportunities", label: "Opportunities", icon: Lightbulb },
      { id: "risks", label: "Risks", icon: AlertTriangle },
    ],
  },
  {
    label: "Decide",
    items: [
      { id: "reviews", label: "Review", icon: ShieldCheck },
      { id: "report", label: "Report", icon: FileText },
    ],
  },
  {
    label: "Project",
    items: [
      { id: "history", label: "History", icon: History },
      { id: "know", label: "What I know", icon: Sparkles },
      { id: "knowledge", label: "Knowledge Hub", icon: Brain },
      { id: "connectors", label: "Connectors", icon: Plug },
    ],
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

function ProjectAvatar({ name, size = "h-6 w-6" }) {
  return (
    <span
      aria-hidden="true"
      className={`flex ${size} shrink-0 items-center justify-center rounded-md border border-line-strong bg-subtle text-xs font-semibold text-fg`}
    >
      {(name || "?").trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}

/** Inline text edit: click → type → Enter saves, Escape cancels. */
function InlineRename({ initial, onSave, onCancel }) {
  const [value, setValue] = useState(initial);
  const ref = useRef(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const commit = () => {
    const next = value.trim();
    if (next && next !== initial) onSave(next);
    else onCancel();
  };
  return (
    <input
      ref={ref}
      aria-label="Project name"
      value={value}
      maxLength={120}
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
        if (e.key === "Escape") onCancel();
      }}
      className="input input-sm"
    />
  );
}

function ProjectSwitcher({ collapsed, onToast, onNavigate }) {
  const {
    projects,
    currentProject,
    readOnly,
    selectProject,
    addProject,
    renameProject,
    setArchived,
    removeProject,
    duplicate,
    restore,
    listDeleted,
  } = useProjects();
  const [open, setOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleted, setDeleted] = useState(null); // null = not loaded
  const [error, setError] = useState("");
  const ref = useRef(null);

  useEffect(() => {
    if (!open) {
      setConfirmDelete(false);
      setDeleted(null);
      setError("");
      return undefined;
    }
    const onClick = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const guard = async (fn) => {
    setError("");
    try {
      await fn();
    } catch (err) {
      setError(extractErrorMessage(err, "That didn't work. Please try again."));
    }
  };

  const active = projects.filter((p) => p.status !== "archived");
  const archived = projects.filter((p) => p.status === "archived");
  const name = currentProject?.name || "No project";

  if (renaming && currentProject && !collapsed) {
    return (
      <div className="px-2 pt-3">
        <InlineRename
          initial={currentProject.name}
          onCancel={() => setRenaming(false)}
          onSave={(next) =>
            guard(async () => {
              await renameProject(currentProject.id, next);
              setRenaming(false);
            })
          }
        />
      </div>
    );
  }

  const row = (p) => (
    <li key={p.id}>
      <button
        type="button"
        role="menuitemradio"
        aria-checked={p.id === currentProject?.id}
        onClick={() => {
          selectProject(p.id);
          setOpen(false);
        }}
        className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-fg hover:bg-subtle"
      >
        <ProjectAvatar name={p.name} size="h-5 w-5" />
        <span className="flex-1 truncate">{p.name}</span>
        {p.id === currentProject?.id && <Check className="h-4 w-4 text-fg-muted" aria-hidden="true" />}
      </button>
    </li>
  );

  return (
    <div ref={ref} className={`relative ${collapsed ? "px-2 pt-3" : "px-2 pt-3"}`}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Current project: ${name}. Switch project`}
        title={collapsed ? name : undefined}
        onClick={() => setOpen((v) => !v)}
        className={`flex w-full cursor-pointer items-center gap-2 rounded-md border border-line bg-surface text-sm hover:bg-subtle ${
          collapsed ? "justify-center p-1.5" : "px-2 py-1.5"
        }`}
      >
        <ProjectAvatar name={name} />
        {!collapsed && (
          <>
            <span className="flex-1 truncate text-left font-medium text-fg">{name}</span>
            <ChevronDown className="h-4 w-4 text-fg-subtle" aria-hidden="true" />
          </>
        )}
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Projects"
          className={`absolute z-50 mt-1 w-64 overflow-hidden rounded-lg border border-line bg-surface shadow-lg ${
            collapsed ? "left-full top-0 ml-2" : "left-2 right-2 w-auto"
          }`}
        >
          {error && <p role="alert" className="border-b border-line px-3 py-2 text-xs text-danger">{error}</p>}
          <div className="max-h-72 overflow-y-auto p-1">
            <p className="px-2 pb-1 pt-1.5 text-xs font-medium text-fg-subtle">Projects</p>
            <ul>{active.map(row)}</ul>
            {archived.length > 0 && (
              <>
                <p className="px-2 pb-1 pt-2 text-xs font-medium text-fg-subtle">Archived</p>
                <ul>{archived.map(row)}</ul>
              </>
            )}
          </div>

          {!readOnly && (
            <div className="border-t border-line p-1">
              <button
                type="button"
                role="menuitem"
                onClick={() =>
                  guard(async () => {
                    await addProject();
                    setOpen(false);
                    onNavigate("chat");
                  })
                }
                className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-fg hover:bg-subtle"
              >
                <Plus className="h-4 w-4" aria-hidden="true" /> New project
              </button>
              {currentProject && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpen(false);
                      setRenaming(true);
                    }}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-fg hover:bg-subtle"
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" /> Rename
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() =>
                      guard(async () => {
                        await duplicate(currentProject.id);
                        setOpen(false);
                      })
                    }
                    className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-fg hover:bg-subtle"
                  >
                    <Copy className="h-4 w-4" aria-hidden="true" /> Duplicate (same team, new idea)
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() =>
                      guard(async () => {
                        await setArchived(currentProject.id, currentProject.status !== "archived");
                        setOpen(false);
                      })
                    }
                    className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-fg hover:bg-subtle"
                  >
                    {currentProject.status === "archived" ? (
                      <>
                        <ArchiveRestore className="h-4 w-4" aria-hidden="true" /> Unarchive
                      </>
                    ) : (
                      <>
                        <Archive className="h-4 w-4" aria-hidden="true" /> Archive
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      if (!confirmDelete) {
                        setConfirmDelete(true);
                        return;
                      }
                      const target = currentProject;
                      guard(async () => {
                        await removeProject(target.id);
                        setOpen(false);
                        onToast({
                          text: `“${target.name}” deleted. You can restore it for 30 days.`,
                          actionLabel: "Undo",
                          action: () => restore(target.id),
                        });
                      });
                    }}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-danger hover:bg-danger-bg"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                    {confirmDelete ? "Click again to delete" : "Delete"}
                  </button>
                </>
              )}
              <button
                type="button"
                role="menuitem"
                aria-expanded={deleted !== null}
                onClick={() =>
                  deleted !== null
                    ? setDeleted(null)
                    : guard(async () => setDeleted(await listDeleted()))
                }
                className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-fg-muted hover:bg-subtle"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" /> Recently deleted
              </button>
              {deleted !== null && (
                <ul className="pb-1 pl-8 pr-1">
                  {deleted.length === 0 && <li className="py-1 text-xs text-fg-subtle">Nothing to restore.</li>}
                  {deleted.map((p) => (
                    <li key={p.id} className="flex items-center gap-2 py-0.5 text-sm">
                      <span className="flex-1 truncate text-fg-muted">{p.name}</span>
                      <button
                        type="button"
                        onClick={() =>
                          guard(async () => {
                            await restore(p.id);
                            setOpen(false);
                          })
                        }
                        className="btn btn-ghost btn-sm"
                      >
                        Restore
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function NavButton({ item, active, collapsed, badge, onSelect }) {
  const Icon = item.icon;
  const showBadge = badge !== undefined && badge !== null && badge !== 0 && badge !== "";
  const dotColor = sectionDotClass(item.id);
  return (
    <button
      type="button"
      title={collapsed ? item.label : undefined}
      aria-label={item.label}
      aria-current={active ? "page" : undefined}
      onClick={() => onSelect(item.id)}
      className={`relative flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-md text-sm transition-colors ${
        collapsed ? "justify-center px-0" : "px-2.5"
      } ${active ? "bg-subtle font-medium text-fg" : "text-fg-muted hover:bg-subtle hover:text-fg"}`}
    >
      {active && <span aria-hidden="true" className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-fg" />}
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      {!collapsed && <span className="flex-1 truncate text-left">{item.label}</span>}
      {showBadge &&
        (collapsed ? (
          <span
            aria-hidden="true"
            className={`absolute right-1.5 top-1 h-1.5 w-1.5 rounded-full ${badge === "!" ? "bg-warning" : dotColor}`}
          />
        ) : badge === "locked" ? (
          <Lock className="h-3.5 w-3.5 text-fg-subtle" aria-label="Locked until reviewed" />
        ) : badge === "running" ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-fg-subtle" aria-label="Working" />
        ) : badge === "!" ? (
          <AlertTriangle className="h-3.5 w-3.5 text-warning" aria-label="Needs attention" />
        ) : (
          <span
            aria-label="New notification"
            className={`h-2 w-2 shrink-0 rounded-full ${dotColor}`}
          />
        ))}
    </button>
  );
}

export function Layout({ activeTab, onSelectTab, badges = {}, user, onLogout, onNewAnalysis, children }) {
  const { readOnly } = useProjects();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [toast, setToast] = useState(null);

  const handleSelect = (id) => {
    onSelectTab(id);
    setMobileOpen(false);
  };

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), 10000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && setMobileOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const displayName = user?.full_name || user?.email || "User";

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

      <ProjectSwitcher collapsed={isCollapsed} onToast={setToast} onNavigate={handleSelect} />

      {!readOnly && (
        <div className="px-2 pt-2">
          <button
            type="button"
            onClick={() => {
              onNewAnalysis?.();
              setMobileOpen(false);
            }}
            title={isCollapsed ? "Run new analysis" : undefined}
            aria-label="Run new analysis"
            className={`btn btn-primary btn-sm w-full ${isCollapsed ? "btn-icon" : ""}`}
          >
            <Plus aria-hidden="true" />
            {!isCollapsed && "Run new analysis"}
          </button>
        </div>
      )}

      <nav aria-label="Primary Navigation" className="flex-1 overflow-y-auto px-2 py-3">
        {NAV_GROUPS.map((group, gi) => (
          <div key={group.label} className={gi > 0 ? "mt-4" : ""}>
            {isCollapsed ? (
              gi > 0 && <div className="mx-2 mb-3 border-t border-line" aria-hidden="true" />
            ) : (
              <div className="px-2.5 pb-1 text-xs font-medium text-fg-subtle">{group.label}</div>
            )}
            <ul className="space-y-0.5">
              {group.items.map((item) => (
                <li key={item.id}>
                  <NavButton
                    item={item}
                    active={activeTab === item.id}
                    collapsed={isCollapsed}
                    badge={badges[item.id]}
                    onSelect={handleSelect}
                  />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <div className={`shrink-0 space-y-0.5 border-t border-line p-2`}>
        <NavButton
          item={{ id: "help", label: "Help", icon: LifeBuoy }}
          active={activeTab === "help"}
          collapsed={isCollapsed}
          onSelect={handleSelect}
        />
        <div className={`flex items-center gap-1 ${isCollapsed ? "flex-col" : ""}`}>
          <button
            type="button"
            onClick={() => handleSelect("account")}
            aria-current={activeTab === "account" ? "page" : undefined}
            aria-label="Account"
            title={isCollapsed ? displayName : undefined}
            className={`flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-md py-1 text-left hover:bg-subtle ${
              isCollapsed ? "justify-center px-0" : "px-1.5"
            } ${activeTab === "account" ? "bg-subtle" : ""}`}
          >
            <span
              aria-hidden="true"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line-strong bg-subtle text-xs font-medium text-fg"
            >
              {user ? displayName.charAt(0).toUpperCase() : <UserRound className="h-4 w-4" />}
            </span>
            {!isCollapsed && (
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-fg">{displayName}</span>
                <span className="block truncate text-xs text-fg-subtle">{readOnly ? "Demo (read-only)" : "Account"}</span>
              </span>
            )}
          </button>
          <button type="button" onClick={onLogout} aria-label="Logout" title="Log out" className="btn btn-ghost btn-sm btn-icon">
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
        {readOnly && (
          <div role="status" className="shrink-0 border-b border-warning-line bg-warning-bg px-4 py-2 text-sm text-warning sm:px-6 lg:px-8">
            You're viewing the read-only demo. Create a free account to analyse your own startup.
          </div>
        )}
        {toast && (
          <div role="status" className="flex shrink-0 items-center gap-3 border-b border-line bg-subtle px-4 py-2 text-sm text-fg sm:px-6 lg:px-8">
            <span className="flex-1">{toast.text}</span>
            {toast.action && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={async () => {
                  try {
                    await toast.action();
                  } finally {
                    setToast(null);
                  }
                }}
              >
                {toast.actionLabel}
              </button>
            )}
            <button type="button" aria-label="Dismiss" className="btn btn-ghost btn-sm btn-icon" onClick={() => setToast(null)}>
              <X />
            </button>
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</div>
      </main>
    </div>
  );
}
