import React, { useEffect, useState } from "react";
import { ExternalLink, Loader2, Upload } from "lucide-react";
import { exportToIntegration, extractErrorMessage, fetchIntegrationStatus } from "../api/client";

/**
 * "Export to Notion / Google Sheets" for approved work only.
 * Renders nothing when neither integration is configured.
 */
export function ExportButtons({ title, content = "", rows = null }) {
  const [targets, setTargets] = useState([]);
  const [busy, setBusy] = useState("");
  const [result, setResult] = useState(null); // { tone, text, url }

  useEffect(() => {
    let active = true;
    Promise.resolve()
      .then(() => fetchIntegrationStatus())
      .then((items) => {
        if (!active || !Array.isArray(items)) return;
        setTargets(items.filter((i) => ["notion", "sheets"].includes(i.id) && i.enabled).map((i) => i.id));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  if (!targets.length) return null;

  const run = async (target) => {
    setBusy(target);
    setResult(null);
    try {
      const res = await exportToIntegration({ target, title, content, ...(rows ? { rows } : {}) });
      setResult({ tone: "ok", text: target === "notion" ? "Exported to Notion." : `Added ${res.rows} row(s) to Google Sheets.`, url: res.url });
    } catch (err) {
      setResult({ tone: "error", text: extractErrorMessage(err, "Export failed.") });
    } finally {
      setBusy("");
    }
  };

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {targets.map((t) => (
        <button key={t} type="button" disabled={Boolean(busy)} onClick={() => run(t)} className="btn btn-secondary btn-sm">
          {busy === t ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Upload aria-hidden="true" />}
          {t === "notion" ? "Export to Notion" : "Export to Sheets"}
        </button>
      ))}
      {result && (
        <span role="status" className={`text-sm ${result.tone === "error" ? "text-danger" : "text-fg-muted"}`}>
          {result.tone === "error" ? "Error: " : ""}
          {result.text}{" "}
          {result.url && (
            <a href={result.url} target="_blank" rel="noopener noreferrer" className="link inline-flex items-center gap-1">
              Open <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          )}
        </span>
      )}
    </span>
  );
}
