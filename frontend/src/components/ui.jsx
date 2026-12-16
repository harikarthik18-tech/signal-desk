import React from "react";
import { AlertTriangle, Check, CheckCircle2, Circle, Clock, Info, Pencil, X } from "lucide-react";

/** Consistent page heading: title, optional description, optional actions. */
export function PageHeader({ title, description, actions }) {
  return (
    <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="page-title">{title}</h1>
        {description && <p className="page-desc">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** Card section header with a title, optional description and actions. */
export function CardHeader({ title, description, actions, as: Heading = "h2" }) {
  return (
    <div className="card-header">
      <div className="min-w-0">
        <Heading className="section-title">{title}</Heading>
        {description && <p className="section-desc">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

const STATUS_MAP = {
  // review decisions / draft states
  pending: { tone: "warning", icon: Clock, label: "Pending" },
  draft: { tone: "warning", icon: Clock, label: "Draft" },
  approved: { tone: "success", icon: Check, label: "Approved" },
  edited: { tone: "neutral", icon: Pencil, label: "Edited" },
  rejected: { tone: "danger", icon: X, label: "Rejected" },
  // opportunity states
  saved: { tone: "neutral", icon: Circle, label: "Saved" },
  investigating: { tone: "warning", icon: Clock, label: "Investigating" },
  // page fetch states
  ok: { tone: "success", icon: CheckCircle2, label: "OK" },
};

/**
 * Status badge. Colour is only used for status, and is always paired with an
 * icon and a text label so it never relies on colour alone.
 */
export function StatusBadge({ status, label, tone, icon }) {
  const key = String(status || "").toLowerCase();
  const preset = STATUS_MAP[key] || {};
  const resolvedTone = tone || preset.tone || "neutral";
  const Icon = icon === null ? null : icon || preset.icon || null;
  const text = label || preset.label || (key ? key.charAt(0).toUpperCase() + key.slice(1) : "Unknown");
  const toneClass =
    resolvedTone === "success"
      ? "badge-success"
      : resolvedTone === "warning"
        ? "badge-warning"
        : resolvedTone === "danger"
          ? "badge-danger"
          : "";
  return (
    <span className={`badge capitalize ${toneClass}`}>
      {Icon && <Icon aria-hidden="true" />}
      {text}
    </span>
  );
}

/** Inline notice for success / warning / neutral messages. */
export function Notice({ tone = "neutral", children, role = "status" }) {
  const Icon =
    tone === "success" ? CheckCircle2 : tone === "warning" ? AlertTriangle : tone === "danger" ? AlertTriangle : Info;
  const toneClass =
    tone === "success"
      ? "notice-success"
      : tone === "warning"
        ? "notice-warning"
        : tone === "danger"
          ? "notice-danger"
          : "";
  return (
    <div role={role} className={`notice ${toneClass}`}>
      <Icon aria-hidden="true" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
