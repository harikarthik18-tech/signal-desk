import React, { useState } from "react";
import { ExternalLink, Loader2, MessageSquare, Send } from "lucide-react";
import { askResearchChat, extractErrorMessage } from "../api/client";
import { ErrorBanner } from "../components/StateViews";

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
    <div className="flex min-w-0 flex-1 flex-col gap-4 sm:gap-5">
      <div className="shrink-0">
        <h1 className="text-xl font-bold tracking-tight text-dark sm:text-2xl">
          Research Chat
        </h1>
        <p className="text-xs text-text/75 sm:text-sm">
          Ask questions across your own tracked competitor snapshots and insights with source citations.
        </p>
      </div>

      <ErrorBanner message={error} />

      <div className="flex min-h-0 flex-1 flex-col justify-between rounded-xl border border-beige bg-secondary-bg p-4 sm:p-5">
        {messages.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center py-8 text-center">
            <MessageSquare className="mx-auto h-9 w-9 text-primary/75" />
            <h2 className="mt-3 text-base font-semibold text-dark">
              Ask your competitor knowledge base
            </h2>
            <p className="mt-1 text-xs text-text/70">
              Answers are grounded strictly in your stored data and link directly to sources.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {STARTER_QUESTIONS.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => submitQuestion(sample)}
                  className="rounded-lg border border-beige bg-primary-bg px-3 py-1.5 text-xs font-medium text-text transition hover:border-primary/50 hover:bg-light-sand hover:text-dark"
                >
                  {sample}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex-1 space-y-4 overflow-y-auto pr-1">
            {messages.map((msg, idx) => (
              <div
                key={idx}
                className={`rounded-xl p-4 text-sm ${
                  msg.role === "user"
                    ? "ml-auto max-w-2xl bg-primary text-secondary-bg"
                    : "border border-beige bg-primary-bg text-text"
                }`}
              >
                <div
                  className={`mb-1 text-[11px] font-semibold uppercase tracking-wider ${
                    msg.role === "user" ? "text-secondary-bg/75" : "text-primary"
                  }`}
                >
                  {msg.role === "user" ? "You" : "SignalDesk Research"}
                </div>
                <div className="whitespace-pre-wrap leading-relaxed">{msg.text}</div>

                {msg.role === "assistant" && msg.sources && msg.sources.length > 0 && (
                  <div className="mt-4 space-y-2 border-t border-beige pt-3">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-text/70">
                      Sources
                    </div>
                    {msg.sources.map((src, sIdx) => (
                      <div
                        key={src.id}
                        className="rounded-lg border border-beige bg-secondary-bg p-2.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded bg-primary px-1.5 py-0.5 font-semibold text-secondary-bg">
                            [{sIdx + 1}]
                          </span>
                          <span className="font-semibold text-dark">
                            {src.competitor_name}
                          </span>
                          <span className="rounded border border-beige bg-light-sand px-1.5 py-0.5 text-[10px] uppercase text-dark">
                            {src.source_type}
                          </span>
                          <span className="ml-auto text-[11px] text-text/65">
                            {new Date(src.date).toLocaleDateString()}
                          </span>
                        </div>
                        <p className="mt-1 text-text/85">{src.snippet}</p>
                        <a
                          href={src.source_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-1 inline-flex max-w-full min-w-0 items-center gap-1 text-primary hover:text-dark"
                        >
                          <span className="truncate">{src.source_url}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {loading && (
              <div className="flex items-center gap-2 text-xs text-text/75">
                <Loader2 className="h-4 w-4 animate-spin text-primary" />
                Searching your competitor intelligence data...
              </div>
            )}
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          className="mt-4 flex shrink-0 gap-2 border-t border-beige pt-4"
        >
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask about pricing, features, or product updates..."
            className="min-w-0 flex-1 rounded-lg border border-beige bg-primary-bg px-3 py-2 text-sm text-text placeholder-text/50 focus:border-primary focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || question.trim().length < 2}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-secondary-bg transition hover:bg-primary/90 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            Ask
          </button>
        </form>
      </div>
    </div>
  );
}
