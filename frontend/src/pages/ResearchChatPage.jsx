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
        <h1 className="text-xl font-bold font-display-serif text-[#5c1126] sm:text-2xl">Research Chat</h1>
        <p className="text-sm text-[#6b5844]">
          Ask questions across your own tracked competitor snapshots and insights with source citations.
        </p>
      </div>

      <ErrorBanner message={error} />

      <div className="rounded-xl border border-[#ecdcc8] bg-white/85 p-4 sm:p-5">
        {messages.length === 0 ? (
          <div className="py-8 text-center">
            <MessageSquare className="mx-auto h-9 w-9 text-[#8a6f52]" />
            <h2 className="mt-3 text-base font-semibold text-[#3d2c1c]">
              Ask your competitor knowledge base
            </h2>
            <p className="mt-1 text-xs text-[#6b5844]">
              Answers are grounded strictly in your stored data and link directly to sources.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {STARTER_QUESTIONS.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => submitQuestion(sample)}
                  className="rounded-lg border border-[#ddc9ae] bg-[#fdfaf3] px-3 py-1.5 text-xs text-[#4a3b2c] hover:border-[#67132b]/50 hover:text-[#241a12]"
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
                    ? "ml-auto max-w-2xl bg-[#67132b] text-white ring-1 ring-[#67132b]/30"
                    : "bg-white text-[#3d2c1c] ring-1 ring-[#ecdcc8]"
                }`}
              >
                <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-[#6b5844]">
                  {msg.role === "user" ? "You" : "SignalDesk Research"}
                </div>
                <div className="whitespace-pre-wrap leading-relaxed">{msg.text}</div>

                {msg.role === "assistant" && msg.sources && msg.sources.length > 0 && (
                  <div className="mt-4 space-y-2 border-t border-[#ecdcc8] pt-3">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6b5844]">
                      Sources
                    </div>
                    {msg.sources.map((src, sIdx) => (
                      <div
                        key={src.id}
                        className="rounded-lg border border-[#ecdcc8] bg-white/85 p-2.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded bg-[#8e1f3f]/20 px-1.5 py-0.5 font-semibold text-[#67132b]">
                            [{sIdx + 1}]
                          </span>
                          <span className="font-semibold text-[#241a12]">
                            {src.competitor_name}
                          </span>
                          <span className="rounded bg-[#f3e2d3] px-1.5 py-0.5 text-[10px] uppercase text-[#4a3b2c]">
                            {src.source_type}
                          </span>
                          <span className="ml-auto text-[11px] text-[#8a6f52]">
                            {new Date(src.date).toLocaleDateString()}
                          </span>
                        </div>
                        <p className="mt-1 text-[#4a3b2c]">{src.snippet}</p>
                        <a
                          href={src.source_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-1 inline-flex items-center gap-1 text-[#67132b] hover:text-[#67132b]"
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
              <div className="flex items-center gap-2 text-xs text-[#6b5844]">
                <Loader2 className="h-4 w-4 animate-spin text-[#67132b]" />
                Searching your competitor intelligence data...
              </div>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 flex gap-2 border-t border-[#ecdcc8] pt-4">
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask about pricing, features, or product updates..."
            className="flex-1 rounded-lg border border-[#ddc9ae] bg-[#fdfaf3] px-3 py-2 text-sm text-[#241a12] placeholder-[#9b8a76] focus:border-[#67132b] focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || question.trim().length < 2}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#67132b] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7d1a36] disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            Ask
          </button>
        </form>
      </div>
    </div>
  );
}
