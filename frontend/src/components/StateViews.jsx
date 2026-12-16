import React from "react";
import { AlertTriangle, Inbox, RefreshCw } from "lucide-react";

function SkeletonBlock({ className = "" }) {
  return <div className={`animate-pulse rounded-xl bg-[#e9dcc8] ${className}`} aria-hidden="true" />;
}

/** Skeleton placeholder shown while a page loads (instead of a spinner). */
export function LoadingState({ message = "Loading..." }) {
  return (
    <div role="status" aria-busy="true" className="space-y-5">
      <span className="sr-only">{message}</span>
      <SkeletonBlock className="h-9 w-56 max-w-full" />
      <SkeletonBlock className="h-4 w-80 max-w-full" />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="rounded-2xl border border-[#ecdcc8] bg-white/85 p-4 shadow-sm"
          >
            <div className="flex items-center gap-3">
              <SkeletonBlock className="h-10 w-10 shrink-0 rounded-full" />
              <div className="flex-1 space-y-2">
                <SkeletonBlock className="h-3 w-20" />
                <SkeletonBlock className="h-6 w-10" />
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="rounded-2xl border border-[#ecdcc8] bg-white/85 p-5 shadow-sm">
        <SkeletonBlock className="h-5 w-48" />
        <SkeletonBlock className="mt-5 h-56 w-full" />
      </div>
      <div className="space-y-3">
        {[0, 1, 2].map((i) => (
          <SkeletonBlock key={i} className="h-16 w-full" />
        ))}
      </div>
    </div>
  );
}

export function EmptyState({ title, description, action }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#ddc9ae] bg-[#fdf8f0] p-10 text-center">
      <Inbox className="h-9 w-9 text-[#c9a98c]" />
      <h3 className="mt-3 text-base font-bold text-[#3d2c1c]">{title}</h3>
      {description && (
        <p className="mt-1 max-w-md text-sm text-[#6b5844]">{description}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorBanner({ message, onRetry }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="flex flex-col gap-3 rounded-2xl border border-rose-300 bg-rose-50 p-4 text-sm font-medium text-rose-800 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
        <span>{message}</span>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1.5 self-start rounded-full border border-rose-300 bg-white px-3.5 py-1.5 text-xs font-bold text-rose-700 transition hover:bg-rose-100 sm:self-auto"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Retry
        </button>
      )}
    </div>
  );
}
