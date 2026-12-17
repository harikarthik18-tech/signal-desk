import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  BookmarkPlus,
  Brain,
  Check,
  Copy,
  Loader2,
  MessageSquarePlus,
  Undo2,
} from "lucide-react";
import {
  deleteMemory,
  extractErrorMessage,
  getConversation,
  listConversations,
  sendAssistantMessage,
} from "../api/client";
import { Markdown } from "../components/Markdown";
import { Notice, PiiGuardNotice } from "../components/ui";
import { formatGuardCounts, scanClientPii } from "../lib/piiGuard";
import {
  applyLearnedProfile,
  estimatedMinutesFor,
  hasProfile,
  isLearningEnabled,
  loadProfile,
  loadRuns,
  saveProfile,
  saveRuns,
  setLearningEnabled,
} from "../lib/researchStore";

const PROFILE_LABELS = {
  startupName: "startup name",
  description: "description",
  industry: "industry",
  stage: "stage",
  targetAudience: "customer",
  targetLocation: "location",
  website: "website",
  product: "product",
  goals: "goals",
};

function dayLabel(iso) {
  const d = iso ? new Date(iso) : new Date();
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function relativeTime(iso) {
  if (!iso) return "";
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/** Learning switch shared by the chat and the Knowledge Hub. */
export function LearningSwitch({ enabled, onChange, compact = false }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      onClick={() => onChange(!enabled)}
      className="inline-flex cursor-pointer items-center gap-2 rounded-md text-sm text-fg-muted hover:text-fg"
    >
      <span
        aria-hidden="true"
        className={`relative inline-flex h-4 w-7 shrink-0 rounded-full border transition-colors ${
          enabled ? "border-fg bg-fg" : "border-line-strong bg-subtle"
        }`}
      >
        <span
          className={`absolute top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full transition-all ${
            enabled ? "left-3.5 bg-on-accent" : "left-0.5 bg-fg-subtle"
          }`}
        />
      </span>
      {compact ? (enabled ? "Learning on" : "Learning paused") : "Learn from my chats"}
    </button>
  );
}

export function AssistantPage({ conversationId = null, initialMessage = "", onConversationChange, onNavigate }) {
  const [conversations, setConversations] = useState([]);
  const [activeId, setActiveId] = useState(conversationId);
  const [messages, setMessages] = useState([]);
  const [loadingThread, setLoadingThread] = useState(false);
  const [input, setInput] = useState(initialMessage || "");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [learning, setLearning] = useState(() => isLearningEnabled());
  // Per assistant-message UI state: undone memories, profile undo, sent-to-review, copied.
  const [ui, setUi] = useState({});
  const [profileReady, setProfileReady] = useState(() => hasProfile());
  const endRef = useRef(null);
  // Set when a conversation was just created by sending, so its thread is not re-fetched.
  const skipLoadRef = useRef(null);
  const inputRef = useRef(null);

  const patchUi = (msgId, patch) => setUi((prev) => ({ ...prev, [msgId]: { ...prev[msgId], ...patch } }));

  const refreshConversations = useCallback(async () => {
    try {
      const rows = await listConversations();
      setConversations(Array.isArray(rows) ? rows : []);
    } catch {
      /* list is optional; chat still works */
    }
  }, []);

  useEffect(() => {
    refreshConversations();
  }, [refreshConversations]);

  useEffect(() => {
    setActiveId(conversationId);
  }, [conversationId]);

  useEffect(() => {
    if (!activeId) {
      setMessages([]);
      return;
    }
    if (skipLoadRef.current === activeId) {
      skipLoadRef.current = null;
      return;
    }
    let cancelled = false;
    setLoadingThread(true);
    setError("");
    Promise.resolve()
      .then(() => getConversation(activeId))
      .then((conv) => {
        if (!cancelled) setMessages(Array.isArray(conv?.messages) ? conv.messages : []);
      })
      .catch((err) => {
        if (!cancelled) setError(extractErrorMessage(err, "Could not open this conversation."));
      })
      .finally(() => {
        if (!cancelled) setLoadingThread(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeId]);

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: "end" });
  }, [messages, sending]);

  const selectConversation = (id) => {
    setActiveId(id);
    onConversationChange?.(id);
  };

  const startNewChat = () => {
    selectConversation(null);
    setInput("");
    setError("");
    inputRef.current?.focus();
  };

  const toggleLearning = (value) => {
    setLearning(value);
    setLearningEnabled(value);
  };

  const send = async (text) => {
    const content = String(text ?? input).trim();
    if (!content || sending) return;
    setSending(true);
    setError("");
    setInput("");
    const tempId = `temp-${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      { id: tempId, role: "user", content, meta: {}, created_at: new Date().toISOString() },
    ]);
    try {
      const res = await sendAssistantMessage({
        content,
        conversation_id: activeId || undefined,
        profile: loadProfile(),
        learn: learning,
      });
      const assistantMsg = res.assistant_message;
      setMessages((prev) => [...prev.filter((m) => m.id !== tempId), res.user_message, assistantMsg]);

      const updates = res.profile_updates || {};
      const comps = res.competitors || [];
      if (learning && (Object.keys(updates).length || comps.length)) {
        const previous = applyLearnedProfile(updates, comps);
        patchUi(assistantMsg.id, { previousProfile: previous });
        setProfileReady(hasProfile());
      }
      if (!activeId || res.conversation?.created) {
        skipLoadRef.current = res.conversation.id;
        setActiveId(res.conversation.id);
        onConversationChange?.(res.conversation.id);
      }
      refreshConversations();
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      setInput(content);
      setError(extractErrorMessage(err, "The assistant could not reply. Your message is back in the box."));
    } finally {
      setSending(false);
      inputRef.current?.focus();
    }
  };

  const undoMemory = async (msgId, memoryId) => {
    try {
      await deleteMemory(memoryId);
      const undone = { ...(ui[msgId]?.undone || {}), [memoryId]: true };
      patchUi(msgId, { undone });
    } catch (err) {
      setError(extractErrorMessage(err, "Could not remove that memory."));
    }
  };

  const undoProfile = (msgId) => {
    const previous = ui[msgId]?.previousProfile;
    if (!previous) return;
    saveProfile(previous);
    patchUi(msgId, { previousProfile: null, profileUndone: true });
    setProfileReady(hasProfile());
  };

  const sendToReview = (msg, question) => {
    const intent = msg.meta?.intent && msg.meta.intent !== "chat" ? msg.meta.intent : "research";
    const run = {
      id: `chat-${msg.id}`,
      activity: intent,
      inputs: { topic: question || "Conversation draft" },
      output: msg.content,
      leads: null,
      status: "draft",
      createdAt: new Date().toISOString(),
      aiSeconds: 0,
      estimatedMinutes: estimatedMinutesFor(intent),
      reviewedAt: null,
      reviewSeconds: null,
      source: "conversation",
    };
    const runs = loadRuns().filter((r) => r.id !== run.id);
    saveRuns([run, ...runs]);
    patchUi(msg.id, { sentToReview: true });
  };

  const copyMessage = async (msg) => {
    try {
      await navigator.clipboard?.writeText(msg.content);
      patchUi(msg.id, { copied: true });
      setTimeout(() => patchUi(msg.id, { copied: false }), 1500);
    } catch {
      /* clipboard unavailable */
    }
  };

  const starters = useMemo(
    () => [
      ...(profileReady ? [] : [{ label: "Tell it about your startup", fill: "My startup is " }]),
      { label: "Who are my main competitors?", send: true },
      { label: "Find 10 leads that fit my ideal customer", send: true },
      { label: "Draft a go-to-market plan for my launch", send: true },
      { label: "What will investors ask me?", send: true },
    ],
    [profileReady]
  );

  const lastAssistantId = [...messages].reverse().find((m) => m.role === "assistant")?.id;
  const livePii = useMemo(() => scanClientPii(input), [input]);

  // Insert date dividers between days.
  const rows = [];
  let lastDay = null;
  messages.forEach((m, i) => {
    const day = dayLabel(m.created_at);
    if (day !== lastDay) {
      rows.push({ type: "day", key: `day-${day}-${i}`, label: day });
      lastDay = day;
    }
    rows.push({ type: "msg", key: m.id, msg: m, prev: messages[i - 1] });
  });

  return (
    <div className="mx-auto flex h-[calc(100dvh-7rem)] w-full max-w-6xl gap-6 lg:h-[calc(100dvh-8rem)]">
      {/* Conversation history */}
      <aside aria-label="Conversations" className="hidden w-64 shrink-0 flex-col lg:flex">
        <button type="button" onClick={startNewChat} className="btn btn-secondary btn-block">
          <MessageSquarePlus aria-hidden="true" /> New chat
        </button>
        <p className="mt-5 mb-2 px-2 text-xs font-medium text-fg-subtle">Recent</p>
        <nav className="min-h-0 flex-1 space-y-0.5 overflow-y-auto">
          {conversations.length === 0 && <p className="px-2 text-sm text-fg-muted">No conversations yet.</p>}
          {conversations.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => selectConversation(c.id)}
              aria-current={c.id === activeId ? "page" : undefined}
              className={`block w-full cursor-pointer rounded-md px-2 py-1.5 text-left transition-colors ${
                c.id === activeId ? "bg-subtle text-fg" : "text-fg-muted hover:bg-subtle hover:text-fg"
              }`}
            >
              <span className="block truncate text-sm font-medium">{c.title}</span>
              <span className="block text-xs text-fg-subtle">{relativeTime(c.updated_at)}</span>
            </button>
          ))}
        </nav>
        <button type="button" onClick={() => onNavigate?.("knowledge")} className="btn btn-ghost btn-sm mt-3 justify-start">
          <Brain aria-hidden="true" /> Open Knowledge Hub
        </button>
      </aside>

      {/* Thread */}
      <section aria-label="Conversation" className="flex min-w-0 flex-1 flex-col rounded-lg border border-line bg-surface">
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
          <h1 className="truncate text-base font-semibold">
            {conversations.find((c) => c.id === activeId)?.title || "Ask SignalDesk"}
          </h1>
          <div className="flex items-center gap-2">
            <button type="button" onClick={startNewChat} className="btn btn-ghost btn-sm lg:hidden">
              <MessageSquarePlus aria-hidden="true" /> New
            </button>
            <LearningSwitch enabled={learning} onChange={toggleLearning} compact />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-8">
          {loadingThread ? (
            <div role="status" className="mx-auto max-w-2xl space-y-3">
              <span className="sr-only">Loading conversation…</span>
              {[70, 90, 60].map((w) => (
                <div key={w} className="skeleton h-4" style={{ width: `${w}%` }} aria-hidden="true" />
              ))}
            </div>
          ) : messages.length === 0 ? (
            <div className="mx-auto flex h-full max-w-2xl flex-col justify-center">
              <h2 className="text-2xl font-semibold tracking-tight">How can I help?</h2>
              <p className="mt-2 text-base text-fg-muted">
                Just talk to me like a co-founder. I research, draft and track for you, remember what you tell me,
                and nothing becomes final until you approve it.
              </p>
              <div className="mt-6 flex flex-wrap gap-2">
                {starters.map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    onClick={() => {
                      if (s.send) send(s.label);
                      else {
                        setInput(s.fill);
                        inputRef.current?.focus();
                      }
                    }}
                    className="btn btn-secondary btn-sm"
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <ol role="log" aria-live="polite" aria-label="Messages" className="mx-auto max-w-2xl space-y-6">
              {rows.map((row) =>
                row.type === "day" ? (
                  <li key={row.key} className="flex items-center gap-3 text-xs text-fg-subtle" aria-hidden="true">
                    <span className="h-px flex-1 bg-line" />
                    {row.label}
                    <span className="h-px flex-1 bg-line" />
                  </li>
                ) : row.msg.role === "user" ? (
                  <li key={row.key} className="flex justify-end">
                    <div className="max-w-[85%] rounded-lg bg-accent px-3.5 py-2.5 text-base whitespace-pre-wrap text-on-accent">
                      <span className="sr-only">You: </span>
                      {row.msg.content}
                    </div>
                  </li>
                ) : (
                  <AssistantMessage
                    key={row.key}
                    msg={row.msg}
                    state={ui[row.msg.id] || {}}
                    isLast={row.msg.id === lastAssistantId}
                    disabled={sending}
                    onSuggestion={send}
                    onUndoMemory={(memId) => undoMemory(row.msg.id, memId)}
                    onUndoProfile={() => undoProfile(row.msg.id)}
                    onSendToReview={() => sendToReview(row.msg, row.prev?.content)}
                    onCopy={() => copyMessage(row.msg)}
                    onNavigate={onNavigate}
                  />
                )
              )}
              {sending && (
                <li role="status" className="flex items-center gap-2 text-sm text-fg-muted">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Thinking — checking what I know, your tracked data and the web…
                </li>
              )}
            </ol>
          )}
          <div ref={endRef} />
        </div>

        {/* Composer */}
        <form
          className="border-t border-line p-3 sm:px-4"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          {error && (
            <div className="mb-2">
              <Notice tone="danger" role="alert">
                {error}
              </Notice>
            </div>
          )}
          <div className="flex items-end gap-2 rounded-lg border border-line-strong bg-surface p-1.5 focus-within:border-fg">
            <label htmlFor="assistant-input" className="sr-only">
              Message SignalDesk
            </label>
            <textarea
              id="assistant-input"
              ref={inputRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              placeholder="Ask anything, or tell me about your startup…"
              className="max-h-40 min-h-9 flex-1 resize-none bg-transparent px-2 py-1.5 text-base text-fg outline-none placeholder:text-fg-subtle"
              style={{ height: `${Math.min(160, 36 + Math.max(0, input.split("\n").length - 1) * 22)}px` }}
            />
            <button
              type="submit"
              disabled={!input.trim() || sending}
              aria-label="Send message"
              className="btn btn-primary btn-icon"
            >
              {sending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <ArrowUp aria-hidden="true" />}
            </button>
          </div>
          <p className="mt-1.5 px-1 text-xs text-fg-subtle">
            Enter to send · Shift+Enter for a new line ·{" "}
            {learning ? "I remember durable facts; review them in the Knowledge Hub." : "Learning is paused for this device."}
          </p>
          {livePii.detected && (
            <p role="status" className="mt-1.5 px-1 text-xs font-medium text-warning">
              PII Guardrail: detected {formatGuardCounts(livePii.summary)} — sensitive details will be masked before AI processing.
            </p>
          )}
        </form>
      </section>
    </div>
  );
}

function AssistantMessage({
  msg,
  state,
  isLast,
  disabled,
  onSuggestion,
  onUndoMemory,
  onUndoProfile,
  onSendToReview,
  onCopy,
  onNavigate,
}) {
  const meta = msg.meta || {};
  const learned = (meta.learned || []).filter((m) => !state.undone?.[m.id]);
  const profileKeys = Object.keys(meta.profile_updates || {});
  const canReview = meta.deliverable || (meta.intent && meta.intent !== "chat");

  return (
    <li className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-fg-subtle">
        <span
          aria-hidden="true"
          className="flex h-5 w-5 items-center justify-center rounded-sm bg-accent text-[10px] font-semibold text-on-accent"
        >
          S
        </span>
        SignalDesk
        {meta.used_memories > 0 && <span className="font-normal">· used {meta.used_memories} things it knows about you</span>}
        {meta.pii_guardrail?.detected && <PiiGuardNotice guard={meta.pii_guardrail} compact />}
      </div>

      {meta.pii_guardrail?.detected && <PiiGuardNotice guard={meta.pii_guardrail} />}

      <Markdown className="markdown-plain">{msg.content}</Markdown>

      {meta.sources?.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-fg-muted hover:text-fg">Sources ({meta.sources.length})</summary>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-fg-muted">
            {meta.sources.map((s) => (
              <li key={s.url}>
                <a href={s.url} target="_blank" rel="noopener noreferrer" className="link break-all">
                  {s.title || s.url}
                </a>
              </li>
            ))}
          </ol>
        </details>
      )}

      {(learned.length > 0 || (profileKeys.length > 0 && !state.profileUndone)) && (
        <div className="rounded-md border border-line bg-canvas p-3 text-sm">
          <p className="flex items-center gap-1.5 font-medium text-fg">
            <Brain className="h-4 w-4" aria-hidden="true" /> Learned from this message
          </p>
          <ul className="mt-2 space-y-1.5">
            {learned.map((m) => (
              <li key={m.id} className="flex items-start justify-between gap-3">
                <span className="text-fg-muted">{m.content}</span>
                <button type="button" onClick={() => onUndoMemory(m.id)} className="btn btn-ghost btn-sm shrink-0">
                  <Undo2 aria-hidden="true" /> Forget
                </button>
              </li>
            ))}
            {profileKeys.length > 0 && !state.profileUndone && (
              <li className="flex items-start justify-between gap-3">
                <span className="text-fg-muted">
                  Updated your profile: {profileKeys.map((k) => PROFILE_LABELS[k] || k).join(", ")}.
                </span>
                {state.previousProfile && (
                  <button type="button" onClick={onUndoProfile} className="btn btn-ghost btn-sm shrink-0">
                    <Undo2 aria-hidden="true" /> Undo
                  </button>
                )}
              </li>
            )}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {canReview &&
          (state.sentToReview ? (
            <button type="button" onClick={() => onNavigate?.("reviews")} className="btn btn-secondary btn-sm">
              <Check aria-hidden="true" /> In Review Center — open
            </button>
          ) : (
            <button type="button" onClick={onSendToReview} className="btn btn-secondary btn-sm">
              <BookmarkPlus aria-hidden="true" /> Send to Review Center
            </button>
          ))}
        <button type="button" onClick={onCopy} className="btn btn-ghost btn-sm" aria-label="Copy reply">
          {state.copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {state.copied ? "Copied" : "Copy"}
        </button>
      </div>

      {isLast && meta.suggestions?.length > 0 && (
        <div className="flex flex-wrap gap-2" aria-label="Suggested follow-ups">
          {meta.suggestions.map((s) => (
            <button key={s} type="button" disabled={disabled} onClick={() => onSuggestion(s)} className="btn btn-secondary btn-sm">
              {s}
            </button>
          ))}
        </div>
      )}
    </li>
  );
}
