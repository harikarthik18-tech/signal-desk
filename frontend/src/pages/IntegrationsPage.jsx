import React, { useCallback, useEffect, useState } from "react";
import { CalendarDays, Check, ExternalLink, Loader2, Minus, Send } from "lucide-react";
import {
  extractErrorMessage,
  fetchIntegrationStatus,
  fetchUpcomingMeetings,
  linkTelegram,
  prepareMeetingBrief,
  testTelegram,
  unlinkTelegram,
} from "../api/client";
import { Markdown } from "../components/Markdown";
import { ErrorBanner, LoadingState } from "../components/StateViews";
import { CardHeader, Notice, PageHeader } from "../components/ui";

const GROUPS = [
  { title: "Decide from anywhere", ids: ["telegram", "slack"] },
  { title: "Capture and research", ids: ["whisper", "jina", "hackernews", "reddit", "producthunt"] },
  { title: "Send work where you use it", ids: ["notion", "sheets", "gmail", "calendar"] },
  { title: "Quality and monitoring", ids: ["pii_guard", "langfuse", "sentry"] },
];

const WHAT_IT_DOES = {
  telegram: "New findings arrive on your phone with Approve and Reject buttons.",
  slack: "Posts new findings to a Slack channel with a link to review them.",
  whisper: "Turns meeting and customer-call recordings into notes and action items.",
  jina: "Reads JavaScript-heavy websites cleanly during quick setup.",
  hackernews: "Finds real discussions about your customers' problems.",
  reddit: "Finds real posts where people describe the problem you solve.",
  producthunt: "Shows new launches in your market.",
  notion: "Exports approved briefs and meeting notes to a Notion database.",
  sheets: "Exports approved leads and reports to a Google Sheet.",
  gmail: "Writes outreach emails to leads as Gmail drafts you review and send.",
  calendar: "Prepares a brief before each upcoming meeting.",
  langfuse: "Records every AI call: speed, model and output, for measuring quality.",
  sentry: "Reports app errors before a user runs into them.",
  pii_guard: "Detects and masks sensitive personal data (emails, phones, cards, SSNs, API keys) before AI processing.",
};

function StatusPill({ enabled }) {
  return enabled ? (
    <span className="badge badge-success">
      <Check className="h-3 w-3" aria-hidden="true" /> On
    </span>
  ) : (
    <span className="badge">
      <Minus className="h-3 w-3" aria-hidden="true" /> Not set up
    </span>
  );
}

export function IntegrationsPage() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tg, setTg] = useState(null); // link info
  const [tgBusy, setTgBusy] = useState(false);
  const [tgNotice, setTgNotice] = useState("");
  const [events, setEvents] = useState(null);
  const [briefs, setBriefs] = useState({});
  const [briefBusy, setBriefBusy] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setItems(await fetchIntegrationStatus(true));
    } catch (err) {
      setError(extractErrorMessage(err, "Could not load integrations."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const byId = Object.fromEntries(items.map((i) => [i.id, i]));

  const connectTelegram = async () => {
    setTgBusy(true);
    setTgNotice("");
    try {
      setTg(await linkTelegram());
    } catch (err) {
      setTgNotice(extractErrorMessage(err, "Could not create a Telegram link."));
    } finally {
      setTgBusy(false);
    }
  };

  const loadEvents = async () => {
    setError("");
    try {
      setEvents(await fetchUpcomingMeetings());
    } catch (err) {
      setError(extractErrorMessage(err, "Could not read your calendar."));
    }
  };

  const brief = async (ev) => {
    setBriefBusy(ev.id);
    try {
      const res = await prepareMeetingBrief({
        title: ev.title,
        start: ev.start || "",
        description: ev.description || "",
        attendees: ev.attendees || [],
      });
      setBriefs((b) => ({ ...b, [ev.id]: res.markdown }));
    } catch (err) {
      setError(extractErrorMessage(err, "Could not prepare the brief."));
    } finally {
      setBriefBusy("");
    }
  };

  return (
    <div className="page">
      <PageHeader
        title="Integrations"
        description="Connect the tools you already use. Each one turns on when its key is added to the server's .env file; setup steps are in docs/integrations.md."
      />

      <ErrorBanner message={error} onRetry={load} />

      {loading && items.length === 0 ? (
        <LoadingState message="Checking integrations..." />
      ) : (
        GROUPS.map((group) => (
          <section key={group.title} className="space-y-3">
            <h2 className="section-title">{group.title}</h2>
            <ul className="card divide-y divide-line">
              {group.ids
                .filter((id) => byId[id])
                .map((id) => {
                  const it = byId[id];
                  return (
                    <li key={id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start">
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-2 text-base font-medium text-fg">
                          {it.name} <StatusPill enabled={it.enabled} />
                          {id === "telegram" && it.connected && <span className="badge badge-solid">Linked to you</span>}
                        </p>
                        <p className="mt-0.5 text-sm text-fg-muted">{WHAT_IT_DOES[id]}</p>
                        {it.detail && <p className="mt-1 font-mono text-xs text-fg-subtle">{it.detail}</p>}
                        {!it.enabled && it.env?.length > 0 && (
                          <p className="mt-1 text-xs text-fg-subtle">
                            Needs: {it.env.map((e) => <code key={e} className="mr-1.5 rounded bg-subtle px-1 py-0.5 font-mono">{e}</code>)}
                          </p>
                        )}
                      </div>

                      {id === "telegram" && it.enabled && (
                        <div className="flex shrink-0 flex-wrap gap-2">
                          {it.connected ? (
                            <>
                              <button type="button" className="btn btn-secondary btn-sm" onClick={async () => {
                                try { await testTelegram(); setTgNotice("Test message sent."); } catch (err) { setTgNotice(extractErrorMessage(err, "Test failed.")); }
                              }}>
                                <Send aria-hidden="true" /> Send test
                              </button>
                              <button type="button" className="btn btn-ghost btn-sm" onClick={async () => { await unlinkTelegram(); load(); }}>
                                Disconnect
                              </button>
                            </>
                          ) : (
                            <button type="button" disabled={tgBusy} onClick={connectTelegram} className="btn btn-primary btn-sm">
                              {tgBusy && <Loader2 className="animate-spin" aria-hidden="true" />} Connect Telegram
                            </button>
                          )}
                        </div>
                      )}

                      {id === "calendar" && it.enabled && (
                        <button type="button" onClick={loadEvents} className="btn btn-secondary btn-sm shrink-0">
                          <CalendarDays aria-hidden="true" /> Upcoming meetings
                        </button>
                      )}
                    </li>
                  );
                })}
            </ul>

            {group.ids.includes("telegram") && (tg || tgNotice) && (
              <Notice tone={tgNotice && !tg ? "warning" : "success"}>
                {tg ? (
                  <>
                    Open{" "}
                    <a href={tg.link} target="_blank" rel="noopener noreferrer" className="link inline-flex items-center gap-1">
                      @{tg.bot_username} <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>{" "}
                    and press Start (or send <code className="font-mono">/start {tg.code}</code>). Then refresh this page.
                    {tgNotice ? ` ${tgNotice}` : ""}
                  </>
                ) : (
                  tgNotice
                )}
              </Notice>
            )}

            {group.ids.includes("calendar") && events && (
              <section className="card">
                <CardHeader title="Upcoming meetings" description="Next 7 days. Briefs use only what SignalDesk knows about you." />
                {events.length === 0 ? (
                  <p className="card-body text-sm text-fg-muted">No meetings in the next 7 days.</p>
                ) : (
                  <ul className="divide-y divide-line">
                    {events.map((ev) => (
                      <li key={ev.id} className="space-y-3 p-4">
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <p className="font-medium text-fg">{ev.title}</p>
                            <p className="text-sm text-fg-muted">{ev.start ? new Date(ev.start).toLocaleString() : ""}</p>
                          </div>
                          <button type="button" disabled={briefBusy === ev.id} onClick={() => brief(ev)} className="btn btn-secondary btn-sm">
                            {briefBusy === ev.id && <Loader2 className="animate-spin" aria-hidden="true" />} Prepare brief
                          </button>
                        </div>
                        {briefs[ev.id] && <Markdown>{briefs[ev.id]}</Markdown>}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
          </section>
        ))
      )}

      <section className="card">
        <CardHeader title="Use SignalDesk outside the app" />
        <div className="card-body space-y-2 text-sm text-fg-muted">
          <p><span className="font-medium text-fg">Browser extension:</span> load the <code className="font-mono">extension/</code> folder in Chrome (Extensions → Developer mode → Load unpacked). Any page can then be sent to Ask SignalDesk.</p>
          <p><span className="font-medium text-fg">MCP server:</span> <code className="font-mono">mcp/signaldesk_mcp.py</code> lets Claude and other AI assistants ask SignalDesk, read pending findings and search your Knowledge Hub.</p>
        </div>
      </section>
    </div>
  );
}
