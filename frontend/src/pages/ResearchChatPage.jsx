import React, { useState } from "react";
import { ExternalLink, Loader2, MessageSquare, Send } from "lucide-react";
import { askResearchChat, extractErrorMessage } from "../api/client";
import { ErrorBanner } from "../components/StateViews";
import { PageHeader, PiiGuardNotice } from "../components/ui";
import { Markdown } from "../components/Markdown";

const STARTER_QUESTIONS = [
  "What pricing changes happened recently?",
  "Which competitor added enterprise SSO?",
  "Summarize recent product updates with sources.",
];

export function ResearchChatPage() {
  const [messages, setMessages] = useState([]);
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const submitQuestion = async (rawQuestion) => {
    const trimmed = rawQuestion.trim();
    if (!trimmed || loading) return;

    setError("");
    setQuestion("");
    setMessages((prev) => [...prev, { role: "user", text: trimmed }]);
    setLoading(true);

    try {
      const res = await askResearchChat(trimmed);
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: res.answer,
          found: res.found,
          sources: res.sources || [],
          searchBackend: res.search_backend,
          piiGuardrail: res.pii_guardrail || null,
        },
      ]);
    } catch (err) {
      setError(extractErrorMessage(err, "Research Chat failed."));
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    submitQuestion(question);
  };

  return (
    <div className="page">
      <PageHeader
        title="Research Chat"
        description="Ask questions across your own tracked competitor snapshots and insights, with source citations."
      />

      <ErrorBanner message={error} />

      <section className="card flex flex-col overflow-hidden">
        <div className="card-body flex-1" aria-live="polite">
          {messages.length === 0 ? (
            <div className="py-8 text-center">
              <MessageSquare className="mx-auto h-6 w-6 text-fg-subtle" aria-hidden="true" />
              <h2 className="mt-3 text-base font-semibold text-fg">Ask your competitor knowledge base</h2>
              <p className="mt-1 text-sm text-fg-muted">
                Answers come only from your stored data and link to their sources.
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-2">
                {STARTER_QUESTIONS.map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => submitQuestion(sample)}
                    className="btn btn-secondary btn-sm"
                  >
                    {sample}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              {messages.map((msg, idx) =>
                msg.role === "user" ? (
                  <div key={idx} className="flex justify-end">
                    <div className="max-w-2xl rounded-lg bg-accent px-4 py-2.5 text-base text-on-accent">
                      <span className="sr-only">You: </span>
                      <span className="whitespace-pre-wrap">{msg.text}</span>
                    </div>
                  </div>
                ) : (
                  <div key={idx} className="max-w-3xl space-y-2">
                    <div className="eyebrow mb-1">SignalDesk Research</div>
                    {msg.piiGuardrail?.detected && <PiiGuardNotice guard={msg.piiGuardrail} />}
                    <Markdown className="markdown-plain">{msg.text}</Markdown>

                    {msg.sources && msg.sources.length > 0 && (
                      <div className="mt-4">
                        <div className="eyebrow mb-2">Sources</div>
                        <ol className="divide-y divide-line rounded-md border border-line">
                          {msg.sources.map((src, sIdx) => (
                            <li key={src.id} className="p-3 text-sm">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-xs text-fg-muted">[{sIdx + 1}]</span>
                                <span className="font-medium text-fg">{src.competitor_name}</span>
                                <span className="badge">{src.source_type}</span>
                                <span className="ml-auto text-xs text-fg-subtle">
                                  {new Date(src.date).toLocaleDateString()}
                                </span>
                              </div>
                              <p className="mt-1 text-fg-muted">{src.snippet}</p>
                              <a
                                href={src.source_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="mt-1 inline-flex max-w-full items-center gap-1 font-mono text-xs text-fg hover:underline"
                              >
                                <span className="truncate">{src.source_url}</span>
                                <ExternalLink className="h-3 w-3 shrink-0 text-fg-subtle" aria-hidden="true" />
                              </a>
                            </li>
                          ))}
                        </ol>
                      </div>
                    )}
                  </div>
                )
              )}
              {loading && (
                <div role="status" className="flex items-center gap-2 text-sm text-fg-muted">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Searching your competitor intelligence data...
                </div>
              )}
            </div>
          )}
        </div>

        <form onSubmit={handleSubmit} className="flex gap-2 border-t border-line bg-canvas px-4 py-3 sm:px-6">
          <label htmlFor="chat-question" className="sr-only">
            Question
          </label>
          <input
            id="chat-question"
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask about pricing, features, or product updates..."
            className="input flex-1"
          />
          <button type="submit" disabled={loading || question.trim().length < 2} className="btn btn-primary">
            <Send aria-hidden="true" />
            Ask
          </button>
        </form>
      </section>
    </div>
  );
}
