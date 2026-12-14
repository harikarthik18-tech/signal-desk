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
    <div className="flex flex-col space-y-5">
      <div>
        <h1 className="text-xl font-bold text-white sm:text-2xl">Research Chat</h1>
        <p className="text-sm text-slate-400">
          Ask questions across your own tracked competitor snapshots and insights with source citations.
        </p>
      </div>

      <ErrorBanner message={error} />

      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5">
        {messages.length === 0 ? (
          <div className="py-8 text-center">
            <MessageSquare className="mx-auto h-9 w-9 text-slate-500" />
            <h2 className="mt-3 text-base font-semibold text-slate-200">
              Ask your competitor knowledge base
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Answers are grounded strictly in your stored data and link directly to sources.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {STARTER_QUESTIONS.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => submitQuestion(sample)}
                  className="rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-1.5 text-xs text-slate-300 hover:border-indigo-500/50 hover:text-white"
                >
                  {sample}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {messages.map((msg, idx) => (
              <div
                key={idx}
                className={`rounded-xl p-4 text-sm ${
                  msg.role === "user"
                    ? "ml-auto max-w-2xl bg-indigo-600/20 text-indigo-100 ring-1 ring-indigo-500/30"
                    : "bg-slate-950/80 text-slate-200 ring-1 ring-slate-800"
                }`}
              >
                <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  {msg.role === "user" ? "You" : "SignalDesk Research"}
                </div>
                <div className="whitespace-pre-wrap leading-relaxed">{msg.text}</div>

                {msg.role === "assistant" && msg.sources && msg.sources.length > 0 && (
                  <div className="mt-4 space-y-2 border-t border-slate-800 pt-3">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Sources
                    </div>
                    {msg.sources.map((src, sIdx) => (
                      <div
                        key={src.id}
                        className="rounded-lg border border-slate-800 bg-slate-900/70 p-2.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 font-semibold text-indigo-300">
                            [{sIdx + 1}]
                          </span>
                          <span className="font-semibold text-white">
                            {src.competitor_name}
                          </span>
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] uppercase text-slate-300">
                            {src.source_type}
                          </span>
                          <span className="ml-auto text-[11px] text-slate-500">
                            {new Date(src.date).toLocaleDateString()}
                          </span>
                        </div>
                        <p className="mt-1 text-slate-300">{src.snippet}</p>
                        <a
                          href={src.source_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-1 inline-flex items-center gap-1 text-indigo-400 hover:text-indigo-300"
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
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
                Searching your competitor intelligence data...
              </div>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 flex gap-2 border-t border-slate-800 pt-4">
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask about pricing, features, or product updates..."
            className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || question.trim().length < 2}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            Ask
          </button>
        </form>
      </div>
    </div>
  );
}
