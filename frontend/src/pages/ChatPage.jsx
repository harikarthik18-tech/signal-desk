import React, { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, ArrowUp, Check, Loader2, Pencil, Plug, Sparkles, Undo2 } from "lucide-react";
import {
  answerIntake,
  chatEdit,
  extractErrorMessage,
  getIntake,
  localeRegionHint,
  sendAssistantMessage,
  undoIntake,
  updateProfile,
} from "../api/client";
import { ConnectorFields } from "../components/ConnectorForm";
import { Markdown } from "../components/Markdown";
import { ProfileValueEditor, formatProfileValue } from "../components/ProfileEditor";
import { ErrorBanner, LoadingState } from "../components/StateViews";
import { Notice } from "../components/ui";
import { useProjects } from "../context/ProjectContext";
import { getCheckPlanFirst, setCheckPlanFirst, useRun } from "../context/RunContext";
import { PlanCard, RunProgress } from "../components/RunProgress";
import { isLearningEnabled } from "../lib/researchStore";

const SKIP_LABEL = "Skip, figure it out";

/** A sent founder message about the analysis: can be edited/resent or undone. */
function RunMessage({ message, readOnly, disabled, onResend, onUndo }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(message.content);
  if (message.role !== "user") {
    const meta = message.meta || {};
    return (
      <Bubble role="assistant" kind={meta.changes?.length ? "reaction" : undefined}>
        {meta.changes?.length > 0 && <Check className="mr-1 inline h-4 w-4 text-success" aria-hidden="true" />}
        <Markdown>{message.content}</Markdown>
      </Bubble>
    );
  }
  if (editing) {
    return (
      <form
        className="ml-auto flex max-w-[85%] flex-col gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!text.trim()) return;
          await onResend(message.id, text.trim());
          setEditing(false);
        }}
      >
        <textarea className="textarea" aria-label="Edit your message" value={text} onChange={(e) => setText(e.target.value)} rows={2} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(false)}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={disabled}>
            Resend
          </button>
        </div>
      </form>
    );
  }
  return (
    <div className="group flex items-center justify-end gap-1.5">
      {!readOnly && (
        <div className="flex items-center gap-1">
          {onUndo && (
            <button
              type="button"
              aria-label="Undo message"
              disabled={disabled}
              onClick={() => onUndo(message.id)}
              className="btn btn-ghost btn-sm gap-1 px-2 text-xs text-fg-subtle hover:text-fg"
            >
              <Undo2 className="h-3.5 w-3.5" aria-hidden="true" /> Undo
            </button>
          )}
          <button
            type="button"
            aria-label="Edit and resend"
            disabled={disabled}
            onClick={() => {
              setText(message.content);
              setEditing(true);
            }}
            className="btn btn-ghost btn-sm btn-icon text-fg-subtle hover:text-fg"
          >
            <Pencil />
          </button>
        </div>
      )}
      <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-accent px-4 py-2 text-sm text-on-accent">
        {message.content}
        {message.meta?.edited && <span className="ml-2 text-xs opacity-70">(edited)</span>}
      </div>
    </div>
  );
}

function StartCard({ onStart, busy }) {
  const [checkPlan, setCheckPlan] = useState(getCheckPlanFirst());
  return (
    <div className="card space-y-3 p-4">
      <p className="text-sm text-fg">Ready when you are. I'll research the market, competitors, customers, opportunities and risks, with sources you can check.</p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => onStart(checkPlan)}>
          {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <ArrowRight aria-hidden="true" />} Run the analysis
        </button>
        <label className="flex cursor-pointer items-center gap-2 text-xs text-fg-muted">
          <input
            type="checkbox"
            checked={checkPlan}
            onChange={(e) => {
              setCheckPlan(e.target.checked);
              setCheckPlanFirst(e.target.checked);
            }}
          />
          Let me check the plan before searching
        </label>
      </div>
    </div>
  );
}

function Bubble({ role, kind, onUndo, disabled, children }) {
  if (role === "user") {
    return (
      <div className="flex items-center justify-end gap-1.5">
        {onUndo && (
          <button
            type="button"
            aria-label="Undo message"
            disabled={disabled}
            onClick={onUndo}
            className="btn btn-ghost btn-sm gap-1 px-2 text-xs text-fg-subtle hover:text-fg"
          >
            <Undo2 className="h-3.5 w-3.5" aria-hidden="true" /> Undo
          </button>
        )}
        <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-accent px-4 py-2 text-sm text-on-accent">{children}</div>
      </div>
    );
  }
  return (
    <div className="flex gap-3">
      <span
        aria-hidden="true"
        className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-sm bg-accent text-xs font-semibold text-on-accent"
      >
        S
      </span>
      <div className={`min-w-0 flex-1 text-sm ${kind === "reaction" ? "text-fg-muted" : "text-fg"}`}>{children}</div>
    </div>
  );
}

/** One card, optional toggles: pick tools, fill one or two values, or skip. */
function IntakeConnectors({ connectors, disabled, onConnect, onSkip }) {
  const [picked, setPicked] = useState({}); // type -> values
  const [busy, setBusy] = useState(false);
  const available = (connectors || []).filter((c) => c.status !== "connected");
  const already = (connectors || []).filter((c) => c.status === "connected");
  const count = Object.keys(picked).length;

  const toggle = (type) =>
    setPicked((p) => {
      const next = { ...p };
      if (next[type]) delete next[type];
      else next[type] = {};
      return next;
    });

  return (
    <div className="card overflow-hidden">
      <div className="space-y-1 border-b border-line p-4">
        <p className="flex items-center gap-2 text-sm font-medium text-fg">
          <Plug className="h-4 w-4" aria-hidden="true" /> Optional: connect tools
        </p>
        <p className="text-xs text-fg-muted">Read-only. Disconnect anytime from Connectors.</p>
        {already.length > 0 && (
          <p className="text-xs text-success">Already connected: {already.map((c) => c.name).join(", ")}</p>
        )}
      </div>
      <ul className="divide-y divide-line">
        {available.map((c) => {
          const on = Boolean(picked[c.type]);
          return (
            <li key={c.type} className="p-4">
              <button
                type="button"
                role="switch"
                aria-checked={on}
                aria-label={`Connect ${c.name}`}
                disabled={disabled}
                onClick={() => toggle(c.type)}
                className="flex w-full cursor-pointer items-start gap-3 text-left"
              >
                <span
                  aria-hidden="true"
                  className={`mt-0.5 flex h-5 w-9 shrink-0 items-center rounded-full border p-0.5 transition-colors ${
                    on ? "border-accent bg-accent" : "border-line-strong bg-subtle"
                  }`}
                >
                  <span className={`h-3.5 w-3.5 rounded-full bg-surface transition-transform ${on ? "translate-x-4" : ""}`} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-fg">
                    {c.name}{" "}
                    <span className="text-xs font-normal text-fg-subtle">
                      {c.purpose === "deliver" ? "· delivers approved reports" : "· learns from"}
                    </span>
                  </span>
                  <span className="block text-xs text-fg-muted">
                    Reads: {c.reads} {c.never}
                  </span>
                </span>
              </button>
              {on && (
                <div className="mt-3 pl-12">
                  <ConnectorFields
                    connector={c}
                    values={picked[c.type]}
                    onChange={(v) => setPicked((p) => ({ ...p, [c.type]: v }))}
                  />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap gap-2 border-t border-line p-4">
        <button type="button" disabled={disabled || busy} onClick={onSkip} className="btn btn-primary">
          Skip for now
        </button>
        {count > 0 && (
          <button
            type="button"
            disabled={disabled || busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onConnect(picked);
              } finally {
                setBusy(false);
              }
            }}
            className="btn btn-secondary"
          >
            {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
            Connect {count} selected
          </button>
        )}
      </div>
    </div>
  );
}

/** "Here's what I've got": project name box + every known value as a chip; tap one to fix it in place. */
function SummaryCard({ profile, projectName, readOnly, onSave, onConfirm, onOpenProfile, busy }) {
  const [editing, setEditing] = useState(null);
  const nameField = (profile || []).find((f) => f.field === "startup_name");
  const savedName = formatProfileValue(nameField?.value) || (projectName && projectName !== "Untitled project" ? projectName : "");
  const [nameDraft, setNameDraft] = useState(savedName);
  const [savingName, setSavingName] = useState(false);
  const [nameSaved, setNameSaved] = useState(false);

  useEffect(() => {
    setNameDraft(savedName);
  }, [savedName]);

  const saveProjectName = async () => {
    const clean = nameDraft.trim();
    if (!clean || clean === savedName || savingName) return false;
    setSavingName(true);
    try {
      await onSave("startup_name", clean);
      setNameSaved(true);
      return true;
    } finally {
      setSavingName(false);
    }
  };

  const confirmWithName = async () => {
    await saveProjectName();
    await onConfirm();
  };

  const filled = (profile || []).filter((f) => f.field !== "startup_name" && formatProfileValue(f.value) !== "");
  return (
    <div className="card space-y-4 p-4">
      <div className="flex flex-wrap items-center gap-2 border-b border-line pb-3">
        <label htmlFor="summary-project-name" className="text-xs font-medium text-fg-muted">
          Project name
        </label>
        <input
          id="summary-project-name"
          type="text"
          disabled={readOnly || busy || savingName}
          value={nameDraft}
          placeholder="Enter a project name…"
          onChange={(e) => {
            setNameDraft(e.target.value);
            setNameSaved(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              saveProjectName();
            }
          }}
          className="input input-sm min-w-[180px] flex-1"
        />
        {!readOnly && (
          <button
            type="button"
            disabled={busy || savingName || !nameDraft.trim() || nameDraft.trim() === savedName}
            onClick={saveProjectName}
            className="btn btn-secondary btn-sm"
          >
            {savingName ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : nameSaved ? <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" /> : null}
            {nameSaved && nameDraft.trim() === savedName ? "Saved" : "Save name"}
          </button>
        )}
      </div>
      <ul className="flex flex-wrap gap-2" aria-label="What I've got">
        {filled.map((f) => (
          <li key={f.field}>
            <button
              type="button"
              disabled={readOnly}
              onClick={() => setEditing(f.field)}
              aria-label={`Edit ${f.label}: ${formatProfileValue(f.value)}`}
              className={`inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-left text-sm hover:bg-subtle ${
                f.source === "inferred" ? "border-warning-line bg-warning-bg" : "border-line bg-surface"
              }`}
            >
              <span className="text-fg-subtle">{f.label}:</span>
              <span className="truncate text-fg">{formatProfileValue(f.value)}</span>
              {!readOnly && <Pencil className="h-3 w-3 shrink-0 text-fg-subtle" aria-hidden="true" />}
            </button>
          </li>
        ))}
      </ul>
      {filled.some((f) => f.source === "inferred") && (
        <p className="text-xs text-fg-muted">Highlighted values are my guesses. Tap to fix any of them.</p>
      )}
      {editing && (
        <div className="rounded-md border border-line bg-subtle p-3">
          <ProfileValueEditor
            key={editing}
            field={profile.find((f) => f.field === editing)}
            onCancel={() => setEditing(null)}
            onSave={async (value) => {
              await onSave(editing, value);
              setEditing(null);
            }}
          />
        </div>
      )}
      {!readOnly && (
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy || savingName} onClick={confirmWithName} className="btn btn-primary">
            Looks good <ArrowRight aria-hidden="true" />
          </button>
          <button type="button" onClick={onOpenProfile} className="btn btn-ghost">
            Edit in What I know
          </button>
        </div>
      )}
    </div>
  );
}

export function ChatPage({ onNavigate }) {
  const { currentProject, readOnly, refresh } = useProjects();
  const projectId = currentProject?.id;
  const runCtx = useRun();
  const { run } = runCtx;
  const [starting, setStarting] = useState(false);
  const [view, setView] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [pendingRunMsg, setPendingRunMsg] = useState("");
  const [after, setAfter] = useState([]); // messages after the welcome chat (this session)
  const [conversationId, setConversationId] = useState(null);
  const endRef = useRef(null);
  const inputRef = useRef(null);

  const load = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    setError("");
    try {
      setView(await getIntake(projectId, localeRegionHint()));
    } catch (err) {
      setError(extractErrorMessage(err, "Could not open the chat."));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    setAfter([]);
    setConversationId(null);
    load();
  }, [load]);

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: "end" });
  }, [view, after, busy, pendingRunMsg]);

  const send = async (payload) => {
    const prevView = view;
    const optimisticText = (
      payload.message ||
      payload.chip ||
      (payload.skip ? SKIP_LABEL : payload.help ? "Help me decide" : payload.connectors ? "Connect tools" : "")
    ).trim();
    if (optimisticText && prevView) {
      setView({
        ...prevView,
        transcript: [...(prevView.transcript || []), { role: "user", text: optimisticText, optimistic: true }],
      });
    }
    setBusy(true);
    setError("");
    try {
      const next = await answerIntake(projectId, payload);
      const justFinished = next?.status === "complete" && prevView?.status !== "complete";
      setView(next);
      // "Looks good →" starts a fresh analysis automatically unless one is already running.
      if (justFinished && !runCtx.active && !runCtx.loading) startAnalysis().catch(() => {});
      refresh().catch(() => {}); // the project may have taken the startup's name
      return true;
    } catch (err) {
      setView(prevView);
      setError(extractErrorMessage(err, "That didn't go through. Please try again."));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const startAnalysis = async (planPause) => {
    setStarting(true);
    try {
      await runCtx.start(planPause);
    } finally {
      setStarting(false);
    }
  };

  const complete = view?.status === "complete";
  const question = view?.question;

  const submitText = async () => {
    const text = draft.trim();
    if (!text || busy) return;
    if (!complete) {
      setDraft("");
      if (!(await send({ message: text }))) setDraft(text);
      inputRef.current?.focus();
      return;
    }
    // With an analysis: corrections re-run only what they affect; questions are answered from the findings.
    if (run) {
      setDraft("");
      setPendingRunMsg(text);
      setBusy(true);
      try {
        await runCtx.sendMessage(text);
        refresh().catch(() => {});
      } catch {
        setDraft(text);
      } finally {
        setPendingRunMsg("");
        setBusy(false);
        inputRef.current?.focus();
      }
      return;
    }
    // No analysis yet: plain-language corrections update the profile; anything else goes to the assistant.
    setDraft("");
    setAfter((m) => [...m, { role: "user", text }]);
    setBusy(true);
    setError("");
    try {
      const edit = await chatEdit(projectId, text);
      if (edit.handled) {
        setAfter((m) => [...m, { role: "assistant", text: edit.reply, kind: "reaction" }]);
        refresh().catch(() => {});
        return;
      }
      const res = await sendAssistantMessage({
        content: text,
        conversation_id: conversationId || undefined,
        profile: {},
        learn: isLearningEnabled(),
      });
      setConversationId(res.conversation?.id || conversationId);
      setAfter((m) => [...m, { role: "assistant", text: res.assistant_message?.content || "" }]);
    } catch (err) {
      setAfter((m) => m.slice(0, -1));
      setDraft(text);
      setError(extractErrorMessage(err, "The AI is unavailable right now. Try again in a moment."));
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  };

  if (!projectId) return null;
  if (loading && !view) return <LoadingState message="Opening the chat..." />;

  const transcript = view?.transcript || [];
  const showChips = !complete && question && !["connectors", "summary"].includes(question.kind) && !readOnly;
  const progress = view?.progress;
  const placeholder = run
    ? "Ask about the analysis, or tell me what changed (“also check Otter”)…"
    : complete
    ? "Tell me what changed (e.g. “we're 8 people now”), or ask anything…"
    : view?.step === "idea"
      ? "Describe your startup in a sentence or two…"
      : "Or type your answer…";

  const isCenteredStart =
    !complete && view?.step === "idea" && transcript.length <= 1 && !run && after.length === 0 && !busy;

  const undoTranscriptAt = async (transcriptIndex = null) => {
    setBusy(true);
    setError("");
    try {
      const prev = await undoIntake(projectId, transcriptIndex);
      setView(prev);
      refresh().catch(() => {});
    } catch (err) {
      setError(extractErrorMessage(err, "Nothing to undo."));
    } finally {
      setBusy(false);
    }
  };

  const undoAfterAt = (idx) => {
    setAfter((prev) => prev.slice(0, idx));
  };

  const undoRunMsg = async (id) => {
    setBusy(true);
    setError("");
    try {
      await runCtx.deleteMessage(id);
    } finally {
      setBusy(false);
    }
  };

  const lastAfterUserIdx = after.reduce((acc, m, idx) => (m.role === "user" ? idx : acc), -1);
  const lastRunUserMsg = [...(run?.messages || [])].reverse().find((m) => m.role === "user");
  const hasTranscriptUser = transcript.some((m) => m.role === "user");

  const undoLastAction = !readOnly && !busy
    ? lastAfterUserIdx >= 0
      ? () => undoAfterAt(lastAfterUserIdx)
      : lastRunUserMsg
        ? () => undoRunMsg(lastRunUserMsg.id)
        : view?.can_undo || hasTranscriptUser
          ? () => undoTranscriptAt(null)
          : null
    : null;

  const composer = (
    <div className={isCenteredStart ? "w-full space-y-2.5" : "sticky bottom-0 space-y-2 bg-canvas pb-1 pt-2"}>
      <ErrorBanner message={error || runCtx.error} />
      {undoLastAction && !isCenteredStart && (
        <div className="flex justify-end">
          <button
            type="button"
            aria-label="Undo last message"
            onClick={undoLastAction}
            className="btn btn-ghost btn-sm gap-1.5 text-xs text-fg-muted hover:text-fg"
          >
            <Undo2 className="h-3.5 w-3.5" aria-hidden="true" /> Undo last
          </button>
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitText();
        }}
        className={`flex items-end gap-2 border border-line-strong bg-surface shadow-sm transition-colors focus-within:border-fg/40 ${
          isCenteredStart ? "rounded-2xl p-3 shadow-md" : "rounded-xl p-2"
        }`}
      >
        <textarea
          ref={inputRef}
          aria-label="Message SignalDesk"
          rows={isCenteredStart ? 2 : 1}
          value={draft}
          disabled={readOnly}
          placeholder={readOnly ? "The demo is read-only" : placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submitText();
            }
          }}
          className={`max-h-40 flex-1 resize-none bg-transparent px-2 py-2 text-sm text-fg outline-none placeholder:text-fg-subtle ${
            isCenteredStart ? "min-h-[56px]" : "min-h-[40px]"
          }`}
        />
        <button
          type="submit"
          aria-label="Send message"
          disabled={busy || readOnly || !draft.trim()}
          className="btn btn-primary btn-icon shrink-0"
        >
          {busy ? <Loader2 className="animate-spin" /> : <ArrowUp />}
        </button>
      </form>
      {!complete && view?.step === "idea" && (
        <p className="text-center text-xs text-fg-subtle">One sentence is enough. I'll ask only what I can't work out.</p>
      )}
    </div>
  );

  if (isCenteredStart) {
    return (
      <div className="mx-auto flex min-h-full w-full max-w-[720px] flex-col items-center justify-center py-8">
        <div className="w-full space-y-6">
          <div className="space-y-3 text-center">
            {transcript[0]?.text ? (
              <h1 className="text-2xl font-semibold tracking-tight text-fg sm:text-[28px]">
                {transcript[0].text}
              </h1>
            ) : null}
            {readOnly && (
              <Notice tone="warning">
                This demo project is read-only. Create a free account to run the welcome chat yourself.
              </Notice>
            )}
          </div>

          {composer}

          {showChips && (
            <div className="space-y-2">
              <div role="group" aria-label="Quick answers" className="flex flex-wrap justify-center gap-2">
                {question.chips.map((chip) => (
                  <button key={chip} type="button" disabled={busy} onClick={() => send({ chip })} className="btn btn-secondary btn-sm">
                    {chip}
                  </button>
                ))}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => send({ help: true })}
                  className="btn btn-ghost btn-sm gap-1 text-fg-muted hover:text-fg"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> Help me
                </button>
                {question.skippable && (
                  <button type="button" disabled={busy} onClick={() => send({ skip: true })} className="btn btn-ghost btn-sm">
                    {SKIP_LABEL}
                  </button>
                )}
              </div>
            </div>
          )}

          {view?.errors?.length > 0 && <Notice tone="warning">{view.errors.join(" ")}</Notice>}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex min-h-full w-full max-w-[760px] flex-col">
      <div className="flex-1 space-y-4 pb-4" aria-live="polite">
        {readOnly && transcript.length === 0 && (
          <Notice tone="warning">This demo project is read-only. Create a free account to run the welcome chat yourself.</Notice>
        )}
        {transcript.map((m, i) => (
          <Bubble
            key={i}
            role={m.role}
            kind={m.kind}
            disabled={busy}
            onUndo={!readOnly && m.role === "user" && !m.optimistic ? () => undoTranscriptAt(i) : undefined}
          >
            {m.role === "assistant" ? <Markdown>{m.text}</Markdown> : m.text}
          </Bubble>
        ))}

        {!complete && question?.kind === "connectors" && (
          <IntakeConnectors
            connectors={view.connectors}
            disabled={busy || readOnly}
            onSkip={() => send({ chip: "Skip for now" })}
            onConnect={(picked) => send({ connectors: picked })}
          />
        )}

        {!complete && question?.kind === "summary" && (
          <SummaryCard
            profile={view.profile}
            projectName={currentProject?.name}
            readOnly={readOnly}
            busy={busy}
            onOpenProfile={() => onNavigate?.("know")}
            onConfirm={() => send({ chip: "Looks good →" })}
            onSave={async (field, value) => {
              await updateProfile(projectId, { [field]: value });
              await load();
              refresh().catch(() => {});
              if (field !== "startup_name" && runCtx.run && !runCtx.active && !runCtx.loading) {
                startAnalysis().catch(() => {});
              }
            }}
          />
        )}

        {showChips && (
          <div className="space-y-2 pl-9">
            <div role="group" aria-label="Quick answers" className="flex flex-wrap gap-2">
              {question.chips.map((chip) => (
                <button key={chip} type="button" disabled={busy} onClick={() => send({ chip })} className="btn btn-secondary btn-sm">
                  {chip}
                </button>
              ))}
              <button
                type="button"
                disabled={busy}
                onClick={() => send({ help: true })}
                className="btn btn-ghost btn-sm gap-1 text-fg-muted hover:text-fg"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> Help me
              </button>
              {question.skippable && (
                <button type="button" disabled={busy} onClick={() => send({ skip: true })} className="btn btn-ghost btn-sm">
                  {SKIP_LABEL}
                </button>
              )}
            </div>
            {progress && view.step !== "idea" && (
              <p className="text-xs text-fg-subtle">
                {progress.current >= progress.total - 1 ? "Almost there · " : ""}
                {progress.current} of {progress.total}
              </p>
            )}
          </div>
        )}

        {view?.errors?.length > 0 && <Notice tone="warning">{view.errors.join(" ")}</Notice>}

        {run && (
          <>
            <RunProgress run={run} readOnly={readOnly} onOpenSection={(s) => onNavigate?.(s)} onRetry={(body) => runCtx.rerun(body).catch(() => {})} />
            <PlanCard run={run} readOnly={readOnly} onSave={(plan) => runCtx.editPlan(plan)} />
            {["completed", "partial"].includes(run.status) && (run.messages || []).length === 0 && (
              <div className="flex flex-wrap gap-2 pl-9">
                <button type="button" onClick={() => onNavigate?.("overview")} className="btn btn-secondary btn-sm">
                  Open the overview
                </button>
                <span className="self-center text-xs text-fg-subtle">Or ask me anything about it, or tell me what changed.</span>
              </div>
            )}
            {(run.messages || []).map((m) => (
              <RunMessage
                key={m.id}
                message={m}
                readOnly={readOnly}
                disabled={busy}
                onUndo={undoRunMsg}
                onResend={async (id, content) => {
                  setBusy(true);
                  try {
                    await runCtx.editMessage(id, content);
                  } finally {
                    setBusy(false);
                  }
                }}
              />
            ))}
            {pendingRunMsg && <Bubble role="user">{pendingRunMsg}</Bubble>}
          </>
        )}

        {complete && !run && !runCtx.loading && !readOnly && <StartCard busy={starting} onStart={startAnalysis} />}

        {complete && !run && after.length === 0 && (
          <div className="flex flex-wrap gap-2 pl-9">
            <button type="button" onClick={() => onNavigate?.("know")} className="btn btn-secondary btn-sm">
              <Sparkles aria-hidden="true" /> See what I know
            </button>
            <button type="button" onClick={() => onNavigate?.("connectors")} className="btn btn-ghost btn-sm">
              <Plug aria-hidden="true" /> Connectors
            </button>
          </div>
        )}

        {after.map((m, i) => (
          <Bubble
            key={`a${i}`}
            role={m.role}
            kind={m.kind}
            disabled={busy}
            onUndo={!readOnly && m.role === "user" ? () => undoAfterAt(i) : undefined}
          >
            {m.role === "assistant" ? (
              <>
                {m.kind === "reaction" && <Check className="mr-1 inline h-4 w-4 text-success" aria-hidden="true" />}
                <Markdown>{m.text}</Markdown>
              </>
            ) : (
              m.text
            )}
          </Bubble>
        ))}

        {busy && (
          <Bubble role="assistant">
            <span className="inline-flex items-center gap-2 text-fg-muted">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Thinking…
            </span>
          </Bubble>
        )}
        <div ref={endRef} />
      </div>

      {composer}
    </div>
  );
}
