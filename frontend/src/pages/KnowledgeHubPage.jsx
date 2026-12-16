import React, { useCallback, useEffect, useState } from "react";
import { Brain, MessageSquare, Pencil, Pin, PinOff, Plus, Search, Trash2 } from "lucide-react";
import {
  addMemory,
  deleteConversation,
  deleteMemory,
  extractErrorMessage,
  fetchKnowledgeSummary,
  listConversations,
  listMemories,
  updateMemory,
} from "../api/client";
import { EmptyState, ErrorBanner, LoadingState } from "../components/StateViews";
import { CardHeader, PageHeader } from "../components/ui";
import { isLearningEnabled, setLearningEnabled } from "../lib/researchStore";
import { LearningSwitch } from "./AssistantPage";

const KINDS = ["profile", "goal", "preference", "competitor", "customer", "decision", "insight", "fact"];

function shortDate(iso) {
  return iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "";
}

export function KnowledgeHubPage({ onOpenConversation }) {
  const [tab, setTab] = useState("knowledge");
  const [summary, setSummary] = useState(null);
  const [memories, setMemories] = useState([]);
  const [conversations, setConversations] = useState([]);
  const [kindFilter, setKindFilter] = useState("");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [learning, setLearning] = useState(() => isLearningEnabled());

  const [newMemory, setNewMemory] = useState("");
  const [newKind, setNewKind] = useState("fact");
  const [editingId, setEditingId] = useState(null);
  const [editText, setEditText] = useState("");
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [sum, mems, convs] = await Promise.all([
        fetchKnowledgeSummary(),
        listMemories({ ...(kindFilter ? { kind: kindFilter } : {}), ...(query && tab === "knowledge" ? { q: query } : {}) }),
        listConversations(tab === "conversations" ? query : ""),
      ]);
      setSummary(sum || null);
      setMemories(Array.isArray(mems) ? mems : []);
      setConversations(Array.isArray(convs) ? convs : []);
    } catch (err) {
      setError(extractErrorMessage(err, "Could not load the Knowledge Hub."));
    } finally {
      setLoading(false);
    }
  }, [kindFilter, query, tab]);

  useEffect(() => {
    const t = setTimeout(load, query ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, query]);

  const run = async (id, fn) => {
    setBusyId(id);
    setError("");
    try {
      await fn();
      await load();
    } catch (err) {
      setError(extractErrorMessage(err, "That change could not be saved."));
    } finally {
      setBusyId(null);
    }
  };

  const handleAdd = (e) => {
    e.preventDefault();
    const content = newMemory.trim();
    if (content.length < 3) return;
    run("new", async () => {
      await addMemory({ content, kind: newKind });
      setNewMemory("");
    });
  };

  const toggleLearning = (value) => {
    setLearning(value);
    setLearningEnabled(value);
  };

  const searchMode =
    summary?.embedding_provider && summary.embedding_provider !== "none"
      ? `Meaning-based search (${summary.embedding_provider})`
      : "Keyword search";

  const stats = [
    { label: "Conversations", value: summary?.conversations ?? "—" },
    { label: "Messages", value: summary?.messages ?? "—" },
    { label: "Things it knows", value: summary?.memories ?? "—" },
    { label: "Recall", value: summary ? searchMode : "—", small: true },
  ];

  return (
    <div className="page">
      <PageHeader
        title="Knowledge Hub"
        description="Every conversation you have with SignalDesk, and what it has learned from them. Newer statements replace older ones, recent and pinned knowledge is used first, and you can edit or delete anything."
        actions={<LearningSwitch enabled={learning} onChange={toggleLearning} />}
      />

      <section aria-label="Summary" className="card overflow-hidden">
        <dl className="grid grid-cols-2 gap-px bg-line lg:grid-cols-4">
          {stats.map((s) => (
            <div key={s.label} className="bg-surface p-4">
              <dt className="text-sm text-fg-muted">{s.label}</dt>
              <dd className={`mt-1 font-semibold text-fg ${s.small ? "text-sm" : "text-2xl tabular-nums"}`}>{s.value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div role="tablist" aria-label="Knowledge Hub sections" className="flex gap-1 border-b border-line">
          {[
            { id: "knowledge", label: "What it knows", icon: Brain },
            { id: "conversations", label: "Conversations", icon: MessageSquare },
          ].map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setTab(t.id);
                  setQuery("");
                }}
                className={`-mb-px inline-flex cursor-pointer items-center gap-1.5 border-b-2 px-3 py-2 text-sm whitespace-nowrap ${
                  active ? "border-fg font-medium text-fg" : "border-transparent text-fg-muted hover:text-fg"
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {t.label}
              </button>
            );
          })}
        </div>
        <div className="relative sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
          <input
            type="search"
            aria-label={tab === "knowledge" ? "Search knowledge" : "Search conversations"}
            placeholder={tab === "knowledge" ? "Search what it knows" : "Search conversations"}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="input pl-9"
          />
        </div>
      </div>

      <ErrorBanner message={error} onRetry={load} />

      {tab === "knowledge" ? (
        <>
          <form onSubmit={handleAdd} className="card">
            <CardHeader title="Teach it something" description="Add a fact it should always keep in mind, such as a decision or a preference." />
            <div className="card-body flex flex-col gap-3 sm:flex-row">
              <label htmlFor="memory-new" className="sr-only">New knowledge</label>
              <input
                id="memory-new"
                type="text"
                value={newMemory}
                onChange={(e) => setNewMemory(e.target.value)}
                placeholder="e.g. We only sell annual plans"
                className="input flex-1"
              />
              <label htmlFor="memory-kind" className="sr-only">Type</label>
              <select id="memory-kind" value={newKind} onChange={(e) => setNewKind(e.target.value)} className="select sm:w-40">
                {KINDS.map((k) => (
                  <option key={k} value={k}>{k}</option>
                ))}
              </select>
              <button type="submit" disabled={newMemory.trim().length < 3 || busyId === "new"} className="btn btn-primary">
                <Plus aria-hidden="true" /> Add
              </button>
            </div>
          </form>

          <div role="group" aria-label="Filter by type" className="flex flex-wrap gap-2">
            {["", ...KINDS].map((k) => {
              const count = k ? summary?.by_kind?.[k] || 0 : summary?.memories || 0;
              if (k && !count && kindFilter !== k) return null;
              return (
                <button
                  key={k || "all"}
                  type="button"
                  aria-pressed={kindFilter === k}
                  onClick={() => setKindFilter(k)}
                  className={`btn btn-sm ${kindFilter === k ? "btn-primary" : "btn-secondary"}`}
                >
                  <span className="capitalize">{k || "All"}</span>
                  <span className="tabular-nums opacity-70">{count}</span>
                </button>
              );
            })}
          </div>

          {loading && memories.length === 0 ? (
            <LoadingState message="Loading knowledge..." />
          ) : memories.length === 0 ? (
            <EmptyState
              icon={Brain}
              title="Nothing learned yet"
              description="Chat with Ask SignalDesk about your startup. Durable facts appear here, and you stay in control of every one."
            />
          ) : (
            <ul className="card divide-y divide-line">
              {memories.map((m) => (
                <li key={m.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start">
                  <div className="min-w-0 flex-1">
                    {editingId === m.id ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          run(m.id, async () => {
                            await updateMemory(m.id, { content: editText.trim() });
                            setEditingId(null);
                          });
                        }}
                        className="flex flex-col gap-2 sm:flex-row"
                      >
                        <label htmlFor={`memory-edit-${m.id}`} className="sr-only">Edit knowledge</label>
                        <input
                          id={`memory-edit-${m.id}`}
                          value={editText}
                          onChange={(e) => setEditText(e.target.value)}
                          className="input flex-1"
                        />
                        <div className="flex gap-2">
                          <button type="submit" disabled={editText.trim().length < 3} className="btn btn-primary btn-sm">Save</button>
                          <button type="button" onClick={() => setEditingId(null)} className="btn btn-secondary btn-sm">Cancel</button>
                        </div>
                      </form>
                    ) : (
                      <p className="text-base text-fg">{m.content}</p>
                    )}
                    <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-subtle">
                      <span className="badge capitalize">{m.kind}</span>
                      {m.pinned && <span className="badge badge-solid">Pinned</span>}
                      <span>{m.source === "manual" ? "Added by you" : m.source === "edited" ? "Edited by you" : "Learned in chat"}</span>
                      <span aria-hidden="true">·</span>
                      <span>Updated {shortDate(m.updated_at)}</span>
                      <span aria-hidden="true">·</span>
                      <span>Used {m.use_count} {m.use_count === 1 ? "time" : "times"}</span>
                      {m.conversation_id && (
                        <>
                          <span aria-hidden="true">·</span>
                          <button type="button" onClick={() => onOpenConversation?.(m.conversation_id)} className="link">
                            Open chat
                          </button>
                        </>
                      )}
                    </p>
                  </div>
                  {editingId !== m.id && (
                    <div className="flex shrink-0 gap-1">
                      <button
                        type="button"
                        disabled={busyId === m.id}
                        onClick={() => run(m.id, () => updateMemory(m.id, { pinned: !m.pinned }))}
                        aria-label={m.pinned ? "Unpin" : "Pin"}
                        title={m.pinned ? "Unpin" : "Pin: always use this"}
                        className="btn btn-ghost btn-sm btn-icon"
                      >
                        {m.pinned ? <PinOff /> : <Pin />}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(m.id);
                          setEditText(m.content);
                        }}
                        aria-label="Edit"
                        className="btn btn-ghost btn-sm btn-icon"
                      >
                        <Pencil />
                      </button>
                      <button
                        type="button"
                        disabled={busyId === m.id}
                        onClick={() => run(m.id, () => deleteMemory(m.id))}
                        aria-label="Delete"
                        className="btn btn-ghost btn-sm btn-icon"
                      >
                        <Trash2 />
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      ) : loading && conversations.length === 0 ? (
        <LoadingState message="Loading conversations..." />
      ) : conversations.length === 0 ? (
        <EmptyState
          icon={MessageSquare}
          title={query ? "No conversations match" : "No conversations yet"}
          description="Your chats with Ask SignalDesk are saved here automatically."
        />
      ) : (
        <ul className="card divide-y divide-line">
          {conversations.map((c) => (
            <li key={c.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <p className="truncate text-base font-medium text-fg">{c.title}</p>
                {c.preview && <p className="mt-0.5 line-clamp-1 text-sm text-fg-muted">{c.preview}</p>}
                <p className="mt-1 text-xs text-fg-subtle">
                  {c.message_count} messages · {shortDate(c.updated_at)}
                </p>
              </div>
              <div className="flex shrink-0 gap-2">
                <button type="button" onClick={() => onOpenConversation?.(c.id)} className="btn btn-secondary btn-sm">
                  Continue
                </button>
                <button
                  type="button"
                  disabled={busyId === `c-${c.id}`}
                  onClick={() => run(`c-${c.id}`, () => deleteConversation(c.id))}
                  aria-label={`Delete conversation ${c.title}`}
                  className="btn btn-ghost btn-sm btn-icon"
                >
                  <Trash2 />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
