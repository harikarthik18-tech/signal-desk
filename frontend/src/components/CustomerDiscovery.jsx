import React, { useState } from "react";
import { ExternalLink, Loader2, Search } from "lucide-react";
import { extractErrorMessage, searchCustomerConversations } from "../api/client";
import { loadProfile } from "../lib/researchStore";
import { CardHeader, Notice } from "./ui";

const SOURCE_LABEL = { hackernews: "Hacker News", reddit: "Reddit", producthunt: "Product Hunt" };

function defaultQuery() {
  const p = loadProfile();
  return [p.targetAudience, p.industry || p.product].filter(Boolean).join(" ").slice(0, 120);
}

/** Real customer conversations from Hacker News / Reddit / Product Hunt, with sources. */
export function CustomerDiscovery() {
  const [query, setQuery] = useState(defaultQuery);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [data, setData] = useState(null);

  const run = async (e) => {
    e.preventDefault();
    if (!query.trim()) return;
    setBusy(true);
    setError("");
    try {
      const p = loadProfile();
      setData(await searchCustomerConversations(query.trim(), p.industry || ""));
    } catch (err) {
      setError(extractErrorMessage(err, "Search failed."));
    } finally {
      setBusy(false);
    }
  };

  const themes = data?.analysis?.pain_points || [];

  return (
    <section className="card">
      <CardHeader
        title="Find real customer conversations"
        description="Searches Hacker News, Reddit and Product Hunt for people describing the problem, then groups their pain points with quotes and links."
      />
      <form onSubmit={run} className="card-body flex flex-col gap-2 sm:flex-row">
        <label htmlFor="discovery-query" className="sr-only">What problem or customer?</label>
        <input
          id="discovery-query"
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="e.g. freelancers chasing late invoices"
          className="input flex-1"
        />
        <button type="submit" disabled={busy || !query.trim()} className="btn btn-primary">
          {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Search aria-hidden="true" />}
          Search
        </button>
      </form>

      {error && <div className="px-4 pb-4"><Notice tone="danger" role="alert">{error}</Notice></div>}

      {data && (
        <div className="space-y-5 border-t border-line p-4">
          {Object.keys(data.errors || {}).length > 0 && (
            <Notice tone="warning">
              Unavailable right now: {Object.keys(data.errors).map((s) => SOURCE_LABEL[s] || s).join(", ")}.
            </Notice>
          )}
          {data.items.length === 0 ? (
            <p className="text-sm text-fg-muted">
              No conversations found{data.sources.length ? ` on ${data.sources.map((s) => SOURCE_LABEL[s]).join(", ")}` : ""}. Try broader words.
            </p>
          ) : (
            <>
              {data.analysis?.summary && <p className="text-base text-fg">{data.analysis.summary}</p>}
              {themes.length > 0 && (
                <ol className="space-y-4">
                  {themes.map((t, i) => (
                    <li key={i}>
                      <p className="font-medium text-fg">
                        {i + 1}. {t.theme} {t.how_often && <span className="text-sm font-normal text-fg-subtle">· {t.how_often}</span>}
                      </p>
                      <ul className="mt-1.5 space-y-1.5">
                        {(t.evidence || []).map((ev, j) => (
                          <li key={j} className="quote text-sm">
                            “{ev.quote}”{" "}
                            {ev.url && (
                              <a href={ev.url} target="_blank" rel="noopener noreferrer" className="link inline-flex items-center gap-0.5 not-italic">
                                source <ExternalLink className="h-3 w-3" aria-hidden="true" />
                              </a>
                            )}
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ol>
              )}
              <details>
                <summary className="cursor-pointer text-sm text-fg-muted hover:text-fg">All {data.items.length} posts</summary>
                <ul className="mt-2 divide-y divide-line rounded-md border border-line">
                  {data.items.map((it) => (
                    <li key={it.url} className="p-3 text-sm">
                      <a href={it.url} target="_blank" rel="noopener noreferrer" className="link font-medium">{it.title}</a>
                      <span className="ml-2 text-xs text-fg-subtle">{SOURCE_LABEL[it.source]} · {it.score} points</span>
                      {it.snippet && <p className="mt-0.5 line-clamp-2 text-fg-muted">{it.snippet}</p>}
                    </li>
                  ))}
                </ul>
              </details>
            </>
          )}
        </div>
      )}
    </section>
  );
}
