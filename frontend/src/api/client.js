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
  timeout: 20000,
});

let unauthorizedCallback = null;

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

export async function fetchDashboard() {
  const { data } = await api.get("/api/dashboard");
  return data;
}

export async function listCompetitors() {
  const { data } = await api.get("/api/competitors");
  return data;
}

export async function createCompetitor(payload) {
  const { data } = await api.post("/api/competitors", payload);
  return data;
}

export async function updateCompetitor(competitorId, payload) {
  const { data } = await api.patch(`/api/competitors/${competitorId}`, payload);
  return data;
}

export async function deleteCompetitor(competitorId) {
  await api.delete(`/api/competitors/${competitorId}`);
}

export async function addTrackedPage(competitorId, payload) {
  const { data } = await api.post(`/api/competitors/${competitorId}/pages`, payload);
  return data;
}

export async function updateTrackedPage(pageId, payload) {
  const { data } = await api.patch(`/api/pages/${pageId}`, payload);
  return data;
}

export async function deleteTrackedPage(pageId) {
  await api.delete(`/api/pages/${pageId}`);
}

export async function collectPageNow(pageId) {
  const { data } = await api.post(`/api/pages/${pageId}/collect`);
  return data;
}

export async function scanNowAll() {
  const { data } = await api.post("/api/scans/now");
  return data;
}

export async function scanPageNow(pageId) {
  const { data } = await api.post(`/api/scans/pages/${pageId}`);
  return data;
}

export async function listReviews(decision = "all") {
  const params = decision && decision !== "all" ? { decision } : {};
  const { data } = await api.get("/api/reviews", { params });
  return data;
}

export async function decideReview(insightId, payload) {
  const { data } = await api.post(`/api/reviews/${insightId}/decide`, payload);
  return data;
}

export async function listReports() {
  const { data } = await api.get("/api/reports");
  return data;
}

export async function generateReport(payload) {
  const { data } = await api.post("/api/reports/generate", payload);
  return data;
}

export async function downloadReportPdf(reportId, fallbackFilename = "signaldesk-report.pdf") {
  const response = await api.get(`/api/reports/${reportId}/download`, {
    responseType: "blob",
  });
  const blobUrl = window.URL.createObjectURL(new Blob([response.data], { type: "application/pdf" }));
  const link = document.createElement("a");
  link.href = blobUrl;
  link.setAttribute("download", fallbackFilename);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(blobUrl);
}

export async function listDeadLetterJobs() {
  const { data } = await api.get("/api/scans/dlq");
  return data;
}

export async function requeueDeadLetterJob(jobId) {
  const { data } = await api.post(`/api/scans/dlq/${jobId}/requeue`);
  return data;
}

export async function fetchPriceHistory(competitorId) {
  const { data } = await api.get(`/api/competitors/${competitorId}/price-history`);
  return data;
}

export async function fetchDigestPreview() {
  const { data } = await api.get("/api/digest/preview");
  return data;
}

export async function sendDigestNow() {
  const { data } = await api.post("/api/digest/send-now");
  return data;
}

export async function updateAlertPreferences(payload) {
  const { data } = await api.patch("/api/users/me/alert-preferences", payload);
  return data;
}

// --- AI Studio (six business activities) — backend endpoints added later ---
export async function fetchAgentActivities() {
  const { data } = await api.get("/api/agent/activities");
  return data;
}

export async function runAgentActivity(payload) {
  const { data } = await api.post("/api/agent/run", payload);
  return data;
}

// Quick setup: a few founder inputs -> drafted profile + suggested competitors.
export async function onboardStartup(payload) {
  const { data } = await api.post("/api/agent/onboard", payload);
  return data;
}

export async function listAgentRuns() {
  const { data } = await api.get("/api/agent/runs");
  return data;
}

// --- Temporal Research Agent workflows (optional, feature-flagged) ---
// Asked once per page load; when Temporal is off the UI uses /api/agent/run
// directly instead of making a request that is bound to fail with 503.
let workflowsEnabledPromise = null;
export function researchWorkflowsEnabled() {
  if (!workflowsEnabledPromise) {
    workflowsEnabledPromise = api
      .get("/api/research/status")
      .then(({ data }) => Boolean(data?.temporal_enabled))
      .catch(() => false);
  }
  return workflowsEnabledPromise;
}

export async function startResearchWorkflow(inputs) {
  if (!(await researchWorkflowsEnabled())) {
    throw new Error("Research workflows are not enabled.");
  }
  const { data } = await api.post("/api/research/workflows", { inputs });
  return data;
}

export async function getResearchWorkflow(workflowId) {
  const { data } = await api.get(`/api/research/workflows/${workflowId}`);
  return data;
}

export async function signalResearchWorkflow(workflowId, payload) {
  const { data } = await api.post(`/api/research/workflows/${workflowId}/signal`, payload);
  return data;
}

export async function cancelResearchWorkflow(workflowId) {
  const { data } = await api.post(`/api/research/workflows/${workflowId}/cancel`);
  return data;
}

export async function askResearchChat(question) {
  const { data } = await api.post("/api/chat", { question });
  return data;
}

export default api;
