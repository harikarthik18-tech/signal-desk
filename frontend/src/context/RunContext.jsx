import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  deleteRunMessage,
  editRunMessage,
  editRunPlan,
  extractErrorMessage,
  challengeFinding,
  getRun,
  listRuns,
  patchFinding,
  reviewRun,
  rememberInsight,
  rerunRun,
  sendRunMessage,
  startRun,
  streamRun,
} from "../api/client";
import { useProjects } from "./ProjectContext";

export const RunContext = createContext(null);
export const ACTIVE = ["queued", "running"];
export const SECTIONS = ["market", "competitors", "customers", "opportunities", "risks"];
const PLAN_PREF = "signaldesk_check_plan_first";

export function getCheckPlanFirst() {
  try {
    return localStorage.getItem(PLAN_PREF) === "1";
  } catch {
    return false;
  }
}

export function setCheckPlanFirst(on) {
  try {
    localStorage.setItem(PLAN_PREF, on ? "1" : "0");
  } catch {
    /* private mode */
  }
}

/** The project's latest analysis, kept live while it runs. */
export function RunProvider({ children }) {
  const { currentProject } = useProjects();
  const projectId = currentProject?.id;
  const [run, setRun] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const runId = run?.id;
  const active = ACTIVE.includes(run?.status);
  const followRef = useRef(0);
  const [retryTick, setRetryTick] = useState(0);

  const refresh = useCallback(async (id) => {
    const target = id ?? runId;
    if (!target) return null;
    const next = await getRun(target);
    setRun(next);
    return next;
  }, [runId]);

  useEffect(() => {
    let alive = true;
    setRun(null);
    setError("");
    if (!projectId) return undefined;
    setLoading(true);
    listRuns(projectId)
      .then(async (rows) => {
        if (!alive) return;
        if (rows?.[0]) {
          const detail = await getRun(rows[0].id);
          if (alive) setRun(detail);
        }
      })
      .catch((err) => alive && setError(extractErrorMessage(err, "Could not load the analysis.")))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [projectId]);

  // Follow live progress: stream events → refetch (throttled); fall back to polling.
  useEffect(() => {
    if (!runId || !active) return undefined;
    const token = ++followRef.current;
    const controller = new AbortController();
    let timer = null;
    const schedule = (delay = 500) => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        if (followRef.current === token) refresh(runId).catch(() => {});
      }, delay);
    };
    (async () => {
      try {
        await streamRun(runId, { signal: controller.signal, onEvent: () => schedule() });
      } catch {
        if (controller.signal.aborted) return;
      }
      if (followRef.current !== token) return;
      // Stream closed: one refresh; if still running (stream dropped), poll gently.
      const next = await refresh(runId).catch(() => null);
      if (next && ACTIVE.includes(next.status) && followRef.current === token) {
        setTimeout(() => followRef.current === token && setRetryTick((t) => t + 1), 2500);
      }
    })();
    return () => {
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [runId, active, refresh, retryTick]);

  const wrap = useCallback(async (fn, fallback) => {
    setError("");
    try {
      return await fn();
    } catch (err) {
      setError(extractErrorMessage(err, fallback));
      throw err;
    }
  }, []);

  const value = useMemo(
    () => ({
      run,
      loading,
      error,
      active,
      setError,
      refresh,
      start: (planPause = getCheckPlanFirst()) =>
        wrap(async () => {
          const created = await startRun(projectId, { planPause });
          return refresh(created.id);
        }, "Could not start the analysis."),
      editPlan: (plan) => wrap(async () => setRun(await editRunPlan(runId, plan)), "Could not save the plan."),
      rerun: (body) =>
        wrap(async () => {
          await rerunRun(runId, body);
          return refresh(runId);
        }, "Could not re-run that."),
      sendMessage: (content) => wrap(async () => setRun(await sendRunMessage(runId, content)), "That message didn't go through."),
      editMessage: (id, content) => wrap(async () => setRun(await editRunMessage(runId, id, content)), "Could not resend that message."),
      deleteMessage: (id) => wrap(async () => setRun(await deleteRunMessage(runId, id)), "Could not undo that message."),
      remember: (text) => wrap(() => rememberInsight(runId, text), "Could not save to the Knowledge Hub."),
      reloadLatest: async () => {
        const rows = await listRuns(projectId);
        if (rows?.[0]) return refresh(rows[0].id);
        setRun(null);
        return null;
      },
      openRun: (id) =>
        wrap(async () => {
          setLoading(true);
          try {
            return await refresh(id);
          } finally {
            setLoading(false);
          }
        }, "Could not open that analysis."),
      review: (action) => wrap(async () => setRun(await reviewRun(runId, action)), "Could not save the review."),
      decide: (findingId, body) => wrap(async () => setRun(await patchFinding(findingId, body)), "Could not save that decision."),
      challenge: (findingId) =>
        wrap(async () => {
          const res = await challengeFinding(findingId);
          setRun((cur) =>
            cur ? { ...cur, findings: cur.findings.map((f) => (f.id === findingId ? { ...f, challenge: res.challenge } : f)) } : cur
          );
          return res.challenge;
        }, "Could not run the challenge."),
    }),
    [run, loading, error, active, refresh, wrap, projectId, runId]
  );

  return <RunContext.Provider value={value}>{children}</RunContext.Provider>;
}

export function useRun() {
  const ctx = useContext(RunContext);
  if (!ctx) throw new Error("useRun must be used inside RunProvider");
  return ctx;
}
