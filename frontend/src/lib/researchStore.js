// Local-first storage for frontend modules whose backend endpoints are
// added later (agent runs, customer insights, opportunities, profile).
// Keys/helpers are kept in one place so pages stay consistent.

export const KEYS = {
  runs: "signaldesk_agent_runs",
  customerInsights: "signaldesk_customer_insights",
  opportunities: "signaldesk_opportunities",
  profile: "signaldesk_startup_profile",
  settings: "signaldesk_settings",
  reviewExtras: "signaldesk_review_extras",
  learning: "signaldesk_learning_enabled",
};

/** Whether the assistant may learn from conversations (founder can pause it). */
export function isLearningEnabled() {
  return readJson(KEYS.learning, true) !== false;
}

export function setLearningEnabled(enabled) {
  writeJson(KEYS.learning, Boolean(enabled));
}

/**
 * Applies what the assistant learned in chat to the saved profile.
 * Returns the previous profile so the change can be undone.
 */
export function applyLearnedProfile(updates = {}, competitors = []) {
  const previous = loadProfile();
  const next = { ...previous };
  for (const [k, v] of Object.entries(updates || {})) {
    if (String(v || "").trim()) next[k] = v;
  }
  if (Array.isArray(competitors) && competitors.length) {
    const existing = Array.isArray(previous.competitors) ? previous.competitors : [];
    next.competitors = [...new Set([...existing, ...competitors])];
  }
  saveProfile(next);
  return previous;
}

// Configurable manual-time baselines (minutes) per activity, used only for
// ESTIMATED savings. Measured values (AI seconds, review seconds) are
// recorded per run and reported separately — never conflated.
export const BASELINE_MINUTES = {
  research: 480,
  market: 480,
  ideation: 240,
  discovery: 300,
  leads: 360,
  gtm: 300,
  investor: 420,
};

export function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

export function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable — feature keeps working in-memory */
  }
}

export function loadSettings() {
  return readJson(KEYS.settings, {
    baselineMinutes: null,
    notifications: { researchCompleted: true, researchFailed: true, newFindings: true, reports: true, reviewRequired: true },
  });
}

export function saveSettings(settings) {
  writeJson(KEYS.settings, settings);
}

export function estimatedMinutesFor(activity) {
  const settings = loadSettings();
  const override = Number(settings?.baselineMinutes);
  if (Number.isFinite(override) && override > 0) return override;
  return BASELINE_MINUTES[activity] ?? 240;
}

export function loadRuns() {
  const runs = readJson(KEYS.runs, []);
  return Array.isArray(runs) ? runs : [];
}

export function saveRuns(runs) {
  writeJson(KEYS.runs, runs);
}

export function loadCustomerInsights() {
  const rows = readJson(KEYS.customerInsights, []);
  return Array.isArray(rows) ? rows : [];
}

export function saveCustomerInsights(rows) {
  writeJson(KEYS.customerInsights, rows);
}

export function loadOpportunities() {
  const rows = readJson(KEYS.opportunities, []);
  return Array.isArray(rows) ? rows : [];
}

export function saveOpportunities(rows) {
  writeJson(KEYS.opportunities, rows);
}

export function loadProfile() {
  return readJson(KEYS.profile, {});
}

export function saveProfile(profile) {
  writeJson(KEYS.profile, profile);
}

/** True once the founder has saved at least the basics of their profile. */
export function hasProfile(profile = loadProfile()) {
  return Boolean(
    String(profile?.description || "").trim() || String(profile?.product || "").trim()
  );
}

/** Builds default inputs for an activity from the saved profile. */
export function profileDefaults(profile = loadProfile()) {
  const p = profile || {};
  const join = (...parts) => parts.map((x) => String(x || "").trim()).filter(Boolean).join(" — ");
  const competitorNames = Array.isArray(p.competitors) ? p.competitors.join(", ") : "";
  return {
    startupName: p.startupName || "",
    industry: p.industry || "",
    targetLocation: p.targetLocation || "",
    targetAudience: p.targetAudience || "",
    product: p.product || p.description || "",
    description: p.description || "",
    market: join(p.industry, p.targetLocation) || p.description || "",
    icp: join(p.targetAudience, p.targetLocation),
    competitors: competitorNames,
    goals: p.goals || "",
  };
}

/**
 * Genuine time-saved totals from measured runs only.
 * A run contributes only once it has a review decision (reviewedAt set):
 *   saved = estimatedManual - (aiSeconds + reviewSeconds)
 * Estimated and measured values are returned separately.
 */
export function computeTimeSaved(runs) {
  const measured = (Array.isArray(runs) ? runs : []).filter(
    (r) => r.reviewedAt && Number.isFinite(r.aiSeconds)
  );
  let estimatedMinutes = 0;
  let aiMinutes = 0;
  let reviewMinutes = 0;
  let savedMinutes = 0;
  for (const run of measured) {
    const est = Number(run.estimatedMinutes) || estimatedMinutesFor(run.activity);
    const ai = Math.max(0, Number(run.aiSeconds) || 0) / 60;
    const review = Math.min(
      Math.max(0, Number(run.reviewSeconds) || 0) / 60,
      120
    );
    estimatedMinutes += est;
    aiMinutes += ai;
    reviewMinutes += review;
    savedMinutes += Math.max(0, est - (ai + review));
  }
  return {
    measuredRuns: measured.length,
    estimatedMinutes: Math.round(estimatedMinutes),
    aiMinutes: Math.round(aiMinutes * 10) / 10,
    reviewMinutes: Math.round(reviewMinutes * 10) / 10,
    savedMinutes: Math.round(savedMinutes),
  };
}
