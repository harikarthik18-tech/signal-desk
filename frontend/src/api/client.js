import axios from "axios";

export const TOKEN_STORAGE_KEY = "signaldesk_token";

export function getAuthToken() {
  try {
    return (
      sessionStorage.getItem(TOKEN_STORAGE_KEY) ||
      localStorage.getItem(TOKEN_STORAGE_KEY)
    );
  } catch {
    return null;
  }
}

/** Append the JWT as a query token (for <img> tags that cannot send headers). */
export function withAuthToken(url) {
  if (!url) return url;
  const token = getAuthToken();
  if (!token) return url;
  return url.includes("?") ? `${url}&token=${encodeURIComponent(token)}` : `${url}?token=${encodeURIComponent(token)}`;
}

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || "",
  timeout: 60000,
});

let unauthorizedCallback = null;
let currentProjectId = null;

/** The open project. Sent as X-Project-Id so the Knowledge Hub stays scoped to it. */
export function setCurrentProjectId(id) {
  currentProjectId = id ?? null;
}

export function setUnauthorizedHandler(handler) {
  unauthorizedCallback = handler;
}

api.interceptors.request.use((config) => {
  // Remember-me sessions live in sessionStorage; persistent ones in localStorage.
  const token =
    sessionStorage.getItem(TOKEN_STORAGE_KEY) || localStorage.getItem(TOKEN_STORAGE_KEY);
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  if (currentProjectId != null) {
    config.headers["X-Project-Id"] = String(currentProjectId);
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error?.response?.status === 401 && unauthorizedCallback) {
      unauthorizedCallback();
    }
    return Promise.reject(error);
  }
);

export function extractErrorMessage(error, fallback = "Something went wrong.") {
  const detail = error?.response?.data?.detail;
  if (typeof detail === "string" && detail.trim()) {
    return detail;
  }
  if (Array.isArray(detail) && detail.length > 0) {
    return detail.map((d) => d.msg || JSON.stringify(d)).join("; ");
  }
  if (error?.message) {
    return error.message;
  }
  return fallback;
}

export async function registerUser(payload) {
  const { data } = await api.post("/api/auth/register", payload);
  return data;
}

export async function loginUser(payload) {
  const { data } = await api.post("/api/auth/login", payload);
  return data;
}

export async function fetchCurrentUser() {
  const { data } = await api.get("/api/auth/me");
  return data;
}

// --- Account ---
export async function loginDemo() {
  const { data } = await api.post("/api/auth/demo");
  return data;
}

export async function logoutUser() {
  await api.post("/api/auth/logout");
}

export async function updateCurrentUser(payload) {
  const { data } = await api.patch("/api/auth/me", payload);
  return data;
}

export async function changePassword(payload) {
  await api.post("/api/auth/password", payload);
}

// --- Projects (several startups per founder) ---
export async function listProjects({ deleted = false } = {}) {
  const { data } = await api.get("/api/projects", { params: deleted ? { deleted: true } : {} });
  return data;
}

export async function createProject(payload = {}) {
  const { data } = await api.post("/api/projects", payload);
  return data;
}

export async function updateProject(projectId, payload) {
  const { data } = await api.patch(`/api/projects/${projectId}`, payload);
  return data;
}

export async function openProject(projectId) {
  const { data } = await api.post(`/api/projects/${projectId}/open`);
  return data;
}

export async function deleteProject(projectId) {
  await api.delete(`/api/projects/${projectId}`);
}

export async function restoreProject(projectId) {
  const { data } = await api.post(`/api/projects/${projectId}/restore`);
  return data;
}

export async function duplicateProject(projectId) {
  const { data } = await api.post(`/api/projects/${projectId}/duplicate`);
  return data;
}

// --- Welcome conversation, "What I know", connectors ---
/** Browser country as an English name (e.g. "France"), used only as a suggestion chip. */
export function localeRegionHint() {
  try {
    const region = new Intl.Locale(navigator.language || "en").maximize().region;
    if (!region) return "";
    return new Intl.DisplayNames(["en"], { type: "region" }).of(region) || "";
  } catch {
    return "";
  }
}

export async function getIntake(projectId, regionHint = "") {
  const { data } = await api.get(`/api/projects/${projectId}/intake`, {
    params: regionHint ? { region_hint: regionHint } : {},
  });
  return data;
}

export async function answerIntake(projectId, payload) {
  const { data } = await api.post(`/api/projects/${projectId}/intake`, payload);
  return data;
}

export async function restartIntake(projectId) {
  const { data } = await api.post(`/api/projects/${projectId}/intake/restart`);
  return data;
}

export async function undoIntake(projectId, transcriptIndex = null) {
  const body = transcriptIndex !== null && transcriptIndex !== undefined ? { transcript_index: transcriptIndex } : {};
  const { data } = await api.post(`/api/projects/${projectId}/intake/undo`, body);
  return data;
}

export async function chatEdit(projectId, message) {
  const { data } = await api.post(`/api/projects/${projectId}/chat-edit`, { message });
  return data;
}

export async function getProfile(projectId) {
  const { data } = await api.get(`/api/projects/${projectId}/profile`);
  return data;
}

export async function updateProfile(projectId, values) {
  const { data } = await api.patch(`/api/projects/${projectId}/profile`, { values });
  return data;
}

export async function getProfileHistory(projectId, field) {
  const { data } = await api.get(`/api/projects/${projectId}/profile/history`, { params: field ? { field } : {} });
  return data;
}

export async function revertProfileField(projectId, field, version) {
  const { data } = await api.post(`/api/projects/${projectId}/profile/revert`, { field, version });
  return data;
}

export async function listConnectors(projectId) {
  const { data } = await api.get(`/api/projects/${projectId}/connectors`);
  return data;
}

export async function connectConnector(projectId, type, values) {
  const { data } = await api.post(`/api/projects/${projectId}/connectors/${type}/connect`, { values });
  return data;
}

export async function updateConnector(projectId, type, values) {
  const { data } = await api.patch(`/api/projects/${projectId}/connectors/${type}`, { values });
  return data;
}

export async function disconnectConnector(projectId, type) {
  const { data } = await api.delete(`/api/projects/${projectId}/connectors/${type}`);
  return data;
}

// --- Conversational assistant + Knowledge Hub ---
export async function sendAssistantMessage(payload) {
  const { data } = await api.post("/api/assistant/message", payload);
  return data;
}

export async function listConversations(q = "") {
  const { data } = await api.get("/api/conversations", { params: q ? { q } : {} });
  return data;
}

export async function getConversation(conversationId) {
  const { data } = await api.get(`/api/conversations/${conversationId}`);
  return data;
}

export async function renameConversation(conversationId, title) {
  const { data } = await api.patch(`/api/conversations/${conversationId}`, { title });
  return data;
}

export async function deleteConversation(conversationId) {
  await api.delete(`/api/conversations/${conversationId}`);
}

export async function listMemories(params = {}) {
  const { data } = await api.get("/api/knowledge/memories", { params });
  return data;
}

export async function addMemory(payload) {
  const { data } = await api.post("/api/knowledge/memories", payload);
  return data;
}

export async function updateMemory(memoryId, payload) {
  const { data } = await api.patch(`/api/knowledge/memories/${memoryId}`, payload);
  return data;
}

export async function deleteMemory(memoryId) {
  await api.delete(`/api/knowledge/memories/${memoryId}`);
}

export async function fetchKnowledgeSummary() {
  const { data } = await api.get("/api/knowledge/summary");
  return data;
}

// --- Integrations (replaced by per-project connectors in Phase 2) ---
let integrationStatusPromise = null;
/** Integration status, fetched once per page load (pass refresh=true to reload). */
export function fetchIntegrationStatus(refresh = false) {
  if (refresh || !integrationStatusPromise) {
    integrationStatusPromise = api
      .get("/api/integrations/status")
      .then(({ data }) => (Array.isArray(data) ? data : []))
      .catch((err) => {
        integrationStatusPromise = null;
        throw err;
      });
  }
  return integrationStatusPromise;
}

export async function exportToIntegration(payload) {
  const { data } = await api.post("/api/integrations/export", payload);
  return data;
}

export default api;

// --- Phase 3: analyses (runs) -------------------------------------------------

export async function startRun(projectId, { planPause = false } = {}) {
  const { data } = await api.post(`/api/projects/${projectId}/runs`, { plan_pause: planPause });
  return data;
}

export async function listRuns(projectId, params = {}) {
  const { data } = await api.get(`/api/projects/${projectId}/runs`, { params });
  return data;
}

export async function getRun(runId) {
  const { data } = await api.get(`/api/runs/${runId}`);
  return data;
}

export async function patchRun(runId, values) {
  const { data } = await api.patch(`/api/runs/${runId}`, values);
  return data;
}

export async function getRunSource(runId, ref) {
  const { data } = await api.get(`/api/runs/${runId}/sources/${ref}`);
  return data;
}

export async function editRunPlan(runId, plan) {
  const { data } = await api.patch(`/api/runs/${runId}/plan`, plan);
  return data;
}

export async function rerunRun(runId, body) {
  const { data } = await api.post(`/api/runs/${runId}/rerun`, body);
  return data;
}

export async function sendRunMessage(runId, content) {
  const { data } = await api.post(`/api/runs/${runId}/messages`, { content }, { timeout: 120000 });
  return data;
}

export async function editRunMessage(runId, messageId, content) {
  const { data } = await api.patch(`/api/runs/${runId}/messages/${messageId}`, { content }, { timeout: 120000 });
  return data;
}

export async function deleteRunMessage(runId, messageId) {
  const { data } = await api.delete(`/api/runs/${runId}/messages/${messageId}`);
  return data;
}

export async function rememberInsight(runId, text) {
  const { data } = await api.post(`/api/runs/${runId}/remember`, { text });
  return data;
}

/**
 * Follow a run's live progress (server-sent events over fetch, so the auth header is sent).
 * Calls onEvent({type, data}) per event; resolves when the run settles or the stream closes.
 */
export async function streamRun(runId, { after = 0, onEvent, signal } = {}) {
  const base = import.meta.env.VITE_API_BASE_URL || "";
  const token = getAuthToken();
  const res = await fetch(`${base}/api/runs/${runId}/stream?after=${after}`, {
    headers: { Accept: "text/event-stream", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    signal,
  });
  if (!res.ok || !res.body) throw new Error(`stream ${res.status}`);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true });
    let cut;
    while ((cut = buffer.indexOf("\n\n")) >= 0) {
      const block = buffer.slice(0, cut);
      buffer = buffer.slice(cut + 2);
      let type = "message";
      let payload = "";
      for (const line of block.split("\n")) {
        if (line.startsWith("event:")) type = line.slice(6).trim();
        else if (line.startsWith("data:")) payload += line.slice(5).trim();
      }
      if (!payload) continue;
      let data = {};
      try {
        data = JSON.parse(payload);
      } catch {
        /* ignore malformed event */
      }
      onEvent?.({ type, data });
      if (type === "end") return;
    }
  }
}

// --- Phase 4: review, report, history, account data ---------------------------

export async function reviewRun(runId, action) {
  const { data } = await api.post(`/api/runs/${runId}/review`, { action });
  return data;
}

export async function patchFinding(findingId, body) {
  const { data } = await api.patch(`/api/findings/${findingId}`, body);
  return data;
}

export async function challengeFinding(findingId) {
  const { data } = await api.post(`/api/findings/${findingId}/challenge`, null, { timeout: 120000 });
  return data;
}

export async function getReport(runId) {
  const { data } = await api.get(`/api/runs/${runId}/report`);
  return data;
}

export async function patchReport(runId, body) {
  const { data } = await api.patch(`/api/runs/${runId}/report`, body);
  return data;
}

export async function deliverReport(runId, connector) {
  const { data } = await api.post(`/api/runs/${runId}/deliver/${connector}`);
  return data;
}

export async function deleteRun(runId) {
  const { data } = await api.delete(`/api/runs/${runId}`);
  return data;
}

export async function restoreRun(runId) {
  const { data } = await api.post(`/api/runs/${runId}/restore`);
  return data;
}

export async function compareRuns(projectId, a, b) {
  const { data } = await api.get(`/api/projects/${projectId}/runs/compare`, { params: { a, b } });
  return data;
}

export async function deleteAccount(password, confirm) {
  const { data } = await api.delete("/api/account", { data: { password, confirm } });
  return data;
}

/** Save a server file (report export, account export) through the browser. */
export async function downloadFile(url, fallbackName) {
  const res = await api.get(url, { responseType: "blob", timeout: 120000 });
  const disposition = res.headers?.["content-disposition"] || "";
  const name = /filename="?([^"]+)"?/.exec(disposition)?.[1] || fallbackName;
  if (typeof window !== "undefined" && window.URL?.createObjectURL) {
    const href = window.URL.createObjectURL(res.data);
    const link = document.createElement("a");
    link.href = href;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => window.URL.revokeObjectURL(href), 1000);
  }
  return name;
}

export function downloadReport(runId, format) {
  return downloadFile(`/api/runs/${runId}/report?format=${format}`, `report.${format}`);
}

export function exportAccountData() {
  return downloadFile("/api/account/export", "signaldesk-export.json");
}

export async function getTelegramStatus() {
  const { data } = await api.get("/api/integrations/telegram/status");
  return data;
}

export async function createTelegramLink() {
  const { data } = await api.post("/api/integrations/telegram/link");
  return data;
}

export async function unlinkTelegram() {
  const { data } = await api.delete("/api/integrations/telegram/link");
  return data;
}
