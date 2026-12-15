import React from "react";
import { AlertTriangle, Inbox, Loader2, RefreshCw } from "lucide-react";

export function LoadingState({ message = "Loading..." }) {
  return (
    <div
      role="status"
      className="flex flex-1 flex-col items-center justify-center rounded-xl border border-beige bg-secondary-bg p-8 text-center sm:p-10"
    >
      <Loader2 className="h-7 w-7 animate-spin text-primary" />
      <p className="mt-3 text-sm font-medium text-text/80">{message}</p>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
  compact = false,
  className = "",
}) {
  return (
    <div
      className={`flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-beige bg-primary-bg/70 text-center ${
        compact ? "p-5 sm:p-6" : "p-6 sm:p-8"
      } ${className}`}
    >
      <Inbox className={`${compact ? "h-7 w-7" : "h-8 w-8"} text-primary/70`} />
      <h3 className="mt-2.5 text-sm font-semibold text-text sm:text-base">
        {title}
      </h3>
      {description && (
        <p className="mt-1 max-w-md text-xs text-text/70 sm:text-sm">
          {description}
        </p>
      )}
      {action && <div className="mt-3.5">{action}</div>}
    </div>
  );
}

export function ErrorBanner({ message, onRetry }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="flex shrink-0 flex-col gap-3 rounded-xl border border-primary/45 bg-primary/10 p-4 text-sm text-dark sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <span className="break-words font-medium">{message}</span>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg border border-primary/40 bg-secondary-bg px-3 py-1.5 text-xs font-semibold text-primary transition hover:bg-light-sand sm:self-auto"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Retry
        </button>
      )}
    </div>
  );
}
