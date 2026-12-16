import React from "react";
import { AlertTriangle, Inbox, RefreshCw } from "lucide-react";

/** Skeleton placeholder shown while a page loads (instead of a spinner). */
export function LoadingState({ message = "Loading..." }) {
  return (
    <div role="status" aria-busy="true" className="space-y-6">
      <span className="sr-only">{message}</span>
      <div className="space-y-2">
        <div className="skeleton h-7 w-48 max-w-full" aria-hidden="true" />
        <div className="skeleton h-4 w-80 max-w-full" aria-hidden="true" />
      </div>
      <div className="card grid grid-cols-2 gap-px overflow-hidden bg-line lg:grid-cols-4" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="space-y-2 bg-surface p-4">
            <div className="skeleton h-3 w-20" />
            <div className="skeleton h-6 w-12" />
          </div>
        ))}
      </div>
      <div className="card p-6" aria-hidden="true">
        <div className="skeleton h-4 w-40" />
        <div className="skeleton mt-6 h-48 w-full" />
      </div>
    </div>
  );
}

export function EmptyState({ title, description, action, icon: Icon = Inbox }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
      <Icon className="h-6 w-6 text-fg-subtle" aria-hidden="true" />
      <h3 className="mt-3 text-base font-semibold text-fg">{title}</h3>
      {description && <p className="mt-1 max-w-md text-sm text-fg-muted">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorBanner({ message, onRetry }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="notice notice-danger flex-col sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          <span className="font-medium">Error: </span>
          {message}
        </span>
      </div>
      {onRetry && (
        <button type="button" onClick={onRetry} className="btn btn-secondary btn-sm self-start sm:self-auto">
          <RefreshCw aria-hidden="true" />
          Retry
        </button>
      )}
    </div>
  );
}
