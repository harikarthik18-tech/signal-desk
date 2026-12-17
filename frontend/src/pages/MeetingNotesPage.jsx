import React, { useState } from "react";
import { BookmarkPlus, Brain, Check, FileAudio, Loader2, MessageSquare } from "lucide-react";
import { addMemory, extractErrorMessage, summarizeMeeting, transcribeMeeting } from "../api/client";
import { ExportButtons } from "../components/ExportButtons";
import { Markdown } from "../components/Markdown";
import { CardHeader, Notice, PageHeader, PiiGuardNotice } from "../components/ui";
import { estimatedMinutesFor, loadRuns, saveRuns } from "../lib/researchStore";

const MAX_MB = 25;

export function MeetingNotesPage({ onOpenConversation, onNavigate }) {
  const [mode, setMode] = useState("upload"); // upload | paste
  const [file, setFile] = useState(null);
  const [text, setText] = useState("");
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [keep, setKeep] = useState({});
  const [savedMemories, setSavedMemories] = useState(false);
  const [sentToReview, setSentToReview] = useState(false);

  const tooBig = file && file.size > MAX_MB * 1024 * 1024;
  const canRun = mode === "upload" ? Boolean(file) && !tooBig : text.trim().length >= 20;

  const run = async (e) => {
    e.preventDefault();
    if (!canRun || busy) return;
    setBusy(true);
    setError("");
    setResult(null);
    setSavedMemories(false);
    setSentToReview(false);
    const started = Date.now();
    try {
      const res = mode === "upload" ? await transcribeMeeting(file, title) : await summarizeMeeting(text, title);
      res.aiSeconds = Math.round((Date.now() - started) / 1000);
      setResult(res);
      setKeep(Object.fromEntries((res.proposed_memories || []).map((_, i) => [i, true])));
    } catch (err) {
      setError(extractErrorMessage(err, "Could not process this meeting."));
    } finally {
      setBusy(false);
    }
  };

  const saveSelected = async () => {
    const chosen = (result?.proposed_memories || []).filter((_, i) => keep[i]);
    try {
      for (const m of chosen) await addMemory({ content: m.content, kind: m.kind || "fact" });
      setSavedMemories(true);
    } catch (err) {
      setError(extractErrorMessage(err, "Could not save to the Knowledge Hub."));
    }
  };

  const sendToReview = () => {
    const run = {
      id: `meeting-${result.conversation_id}`,
      activity: "discovery",
      inputs: { topic: result.title },
      output: result.markdown,
      leads: null,
      status: "draft",
      createdAt: new Date().toISOString(),
      aiSeconds: result.aiSeconds || 0,
      estimatedMinutes: estimatedMinutesFor("discovery"),
      reviewedAt: null,
      reviewSeconds: null,
      source: "meeting",
    };
    saveRuns([run, ...loadRuns().filter((r) => r.id !== run.id)]);
    setSentToReview(true);
  };

  return (
    <div className="page">
      <PageHeader
        title="Meeting Notes"
        description="Drop in a call recording or paste a transcript. You get a summary, decisions, action items and customer pain points with exact quotes, and you choose what SignalDesk remembers."
      />

      <form onSubmit={run} className="card max-w-3xl">
        <div role="tablist" aria-label="Input" className="flex gap-1 border-b border-line px-4">
          {[
            { id: "upload", label: "Upload recording" },
            { id: "paste", label: "Paste transcript" },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={mode === t.id}
              onClick={() => setMode(t.id)}
              className={`-mb-px cursor-pointer border-b-2 px-3 py-2.5 text-sm ${
                mode === t.id ? "border-fg font-medium text-fg" : "border-transparent text-fg-muted hover:text-fg"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="card-body space-y-4">
          {mode === "upload" ? (
            <div>
              <label htmlFor="meeting-file" className="field-label">Recording (mp3, m4a, wav, webm; up to {MAX_MB} MB)</label>
              <input
                id="meeting-file"
                type="file"
                accept="audio/*,video/webm,video/mp4"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
                className="input py-1.5"
              />
              {file && (
                <p className={`field-hint ${tooBig ? "text-danger" : ""}`}>
                  <FileAudio className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />
                  {file.name} · {(file.size / 1024 / 1024).toFixed(1)} MB
                  {tooBig ? ` — over ${MAX_MB} MB, please trim or compress it.` : ""}
                </p>
              )}
            </div>
          ) : (
            <div>
              <label htmlFor="meeting-text" className="field-label">Transcript or rough notes</label>
              <textarea
                id="meeting-text"
                rows={8}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Paste from Zoom, Google Meet, Otter, or your own notes…"
                className="textarea"
              />
            </div>
          )}
          <div>
            <label htmlFor="meeting-title" className="field-label">Who was it with? (optional)</label>
            <input
              id="meeting-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Customer call with Priya"
              className="input"
            />
          </div>
        </div>
        <div className="card-footer">
          <button type="submit" disabled={!canRun || busy} className="btn btn-primary">
            {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
            {busy ? (mode === "upload" ? "Transcribing and summarising…" : "Summarising…") : "Create notes"}
          </button>
        </div>
      </form>

      {error && (
        <div className="max-w-3xl">
          <Notice tone="danger" role="alert">{error}</Notice>
        </div>
      )}

      {result && (
        <div className="grid max-w-5xl gap-6 lg:grid-cols-[1fr_320px]">
          <section className="card">
            <CardHeader title={result.title} description={`Ready in ${result.aiSeconds}s · draft until you approve it`} />
            <div className="card-body space-y-4">
              {result.pii_guardrail?.detected && <PiiGuardNotice guard={result.pii_guardrail} />}
              <Markdown className="markdown-plain">{result.markdown}</Markdown>
            </div>
            <div className="card-footer flex-wrap">
              {sentToReview ? (
                <button type="button" onClick={() => onNavigate?.("reviews")} className="btn btn-secondary btn-sm">
                  <Check aria-hidden="true" /> In Review Center — open
                </button>
              ) : (
                <button type="button" onClick={sendToReview} className="btn btn-secondary btn-sm">
                  <BookmarkPlus aria-hidden="true" /> Send to Review Center
                </button>
              )}
              <button type="button" onClick={() => onOpenConversation?.(result.conversation_id)} className="btn btn-ghost btn-sm">
                <MessageSquare aria-hidden="true" /> Ask follow-up questions
              </button>
              <ExportButtons title={result.title} content={result.markdown} />
            </div>
          </section>

          {result.proposed_memories?.length > 0 && (
            <section className="card self-start">
              <CardHeader title="Remember from this meeting?" description="Untick anything SignalDesk should not keep." />
              <ul className="card-body space-y-3">
                {result.proposed_memories.map((m, i) => (
                  <li key={i}>
                    <label className="flex cursor-pointer items-start gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="checkbox mt-0.5"
                        checked={Boolean(keep[i])}
                        disabled={savedMemories}
                        onChange={() => setKeep((k) => ({ ...k, [i]: !k[i] }))}
                      />
                      <span>
                        <span className="text-fg">{m.content}</span>
                        <span className="ml-1 text-xs text-fg-subtle capitalize">· {m.kind}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
              <div className="card-footer">
                {savedMemories ? (
                  <span role="status" className="inline-flex items-center gap-1.5 text-sm font-medium text-success">
                    <Check className="h-4 w-4" aria-hidden="true" /> Saved to Knowledge Hub
                  </span>
                ) : (
                  <button type="button" disabled={!Object.values(keep).some(Boolean)} onClick={saveSelected} className="btn btn-primary btn-sm">
                    <Brain aria-hidden="true" /> Save selected
                  </button>
                )}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
