import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Eye, EyeOff, Send } from "lucide-react";
import {
  connectConnector,
  disconnectConnector,
  extractErrorMessage,
  listConnectors,
  updateConnector,
} from "../api/client";
import { ConnectorForm } from "../components/ConnectorForm";
import { ErrorBanner, LoadingState } from "../components/StateViews";
import { PageHeader } from "../components/ui";
import { useProjects } from "../context/ProjectContext";

function ConnectorCard({ connector, projectId, readOnly, onChanged }) {
  const [mode, setMode] = useState(null); // null | "connect" | "edit"
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const connected = connector.status === "connected";
  const settings = Object.entries(connector.settings || {});

  return (
    <li className="card flex flex-col p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-fg">{connector.name}</h2>
          <p className="mt-0.5 text-xs text-fg-muted">{connector.description}</p>
        </div>
        {connected ? (
          <span className="badge badge-success">
            <CheckCircle2 aria-hidden="true" /> Connected
          </span>
        ) : (
          <span className="badge badge-outline">{connector.purpose === "deliver" ? "Delivers" : "Learns from"}</span>
        )}
      </div>

      <dl className="mt-3 space-y-1 text-xs">
        <div className="flex gap-1.5">
          <dt className="sr-only">Reads</dt>
          <Eye className="h-3.5 w-3.5 shrink-0 text-fg-subtle" aria-hidden="true" />
          <dd className="text-fg-muted">{connector.reads}</dd>
        </div>
        <div className="flex gap-1.5">
          <dt className="sr-only">Never</dt>
          <EyeOff className="h-3.5 w-3.5 shrink-0 text-fg-subtle" aria-hidden="true" />
          <dd className="text-fg-muted">{connector.never}</dd>
        </div>
        {connector.purpose === "deliver" && (
          <div className="flex gap-1.5">
            <dt className="sr-only">When</dt>
            <Send className="h-3.5 w-3.5 shrink-0 text-fg-subtle" aria-hidden="true" />
            <dd className="text-fg-muted">Only after you approve a report.</dd>
          </div>
        )}
      </dl>

      {connected && mode === null && (settings.length > 0 || connector.credential_hint) && (
        <ul className="mt-3 space-y-0.5 text-xs">
          {settings.map(([k, v]) => (
            <li key={k} className="truncate text-fg">
              <span className="text-fg-subtle">{connector.fields.find((f) => f.key === k)?.label || k}: </span>
              {v}
            </li>
          ))}
          {connector.credential_hint && (
            <li className="text-fg">
              <span className="text-fg-subtle">Secret: </span>
              {connector.credential_hint}
            </li>
          )}
        </ul>
      )}

      {mode && (
        <div className="mt-3 border-t border-line pt-3">
          <ConnectorForm
            connector={connector}
            editing={mode === "edit"}
            onCancel={() => setMode(null)}
            onSubmit={async (values) => {
              const next =
                mode === "edit"
                  ? await updateConnector(projectId, connector.type, values)
                  : await connectConnector(projectId, connector.type, values);
              setMode(null);
              onChanged(next);
            }}
          />
        </div>
      )}

      {error && <p role="alert" className="mt-2 text-xs text-danger">{error}</p>}

      {!readOnly && mode === null && (
        <div className="mt-auto flex flex-wrap gap-2 pt-3">
          {connected ? (
            <>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setMode("edit")}>
                Edit
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm text-danger"
                onClick={async () => {
                  if (!confirm) {
                    setConfirm(true);
                    return;
                  }
                  try {
                    onChanged(await disconnectConnector(projectId, connector.type));
                    setConfirm(false);
                  } catch (err) {
                    setError(extractErrorMessage(err, "Could not disconnect."));
                  }
                }}
              >
                {confirm ? "Click again to disconnect" : "Disconnect"}
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setMode("connect")}>
              Connect
            </button>
          )}
        </div>
      )}
    </li>
  );
}

export function ConnectorsPage() {
  const { currentProject, readOnly } = useProjects();
  const projectId = currentProject?.id;
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!projectId) return;
    setError("");
    try {
      setRows(await listConnectors(projectId));
    } catch (err) {
      setError(extractErrorMessage(err, "Could not load connectors."));
    }
  }, [projectId]);

  useEffect(() => {
    setRows(null);
    load();
  }, [load]);

  if (!rows && !error) return <LoadingState message="Loading connectors..." />;

  const replace = (next) => setRows((all) => all.map((c) => (c.type === next.type ? next : c)));
  const learn = (rows || []).filter((c) => c.purpose === "learn");
  const deliver = (rows || []).filter((c) => c.purpose === "deliver");

  const grid = (items) => (
    <ul className="grid gap-3 sm:grid-cols-2">
      {items.map((c) => (
        <ConnectorCard key={c.type} connector={c} projectId={projectId} readOnly={readOnly} onChanged={replace} />
      ))}
    </ul>
  );

  return (
    <div className="mx-auto w-full max-w-[820px] space-y-6">
      <PageHeader
        title="Connectors"
        description="All optional. Learning tools are read-only; delivery tools only send reports you approved. Secrets are encrypted and never shown again."
      />
      <ErrorBanner message={error} onRetry={load} />
      {rows && (
        <>
          <section className="space-y-3">
            <h2 className="section-title">Learn from</h2>
            {grid(learn)}
          </section>
          <section className="space-y-3">
            <h2 className="section-title">Deliver approved reports to</h2>
            {grid(deliver)}
          </section>
        </>
      )}
    </div>
  );
}
