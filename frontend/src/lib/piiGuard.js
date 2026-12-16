/**
 * Client-side PII detection & redaction helpers mirroring backend pii_guard.py.
 * Used for instant pre-send composer warnings and local-only flows
 * (Customer Insights CSV/paste analysis and AI Studio offline fallback).
 */

export const PII_LABELS = {
  email: "Email address",
  phone: "Phone number",
  credit_card: "Payment card",
  ssn: "SSN",
  iban: "IBAN",
  pan: "PAN ID",
  aadhaar: "Aadhaar ID",
  passport: "Passport number",
  bank_account: "Bank/account number",
  ip_address: "IP address",
  api_key: "API key / secret",
  street_address: "Street address",
};

const PLACEHOLDER_RE = /\[REDACTED_[A-Z_]+\]/g;

function passesLuhn(digits) {
  if (!/^\d{13,19}$/.test(digits) || new Set(digits).size === 1) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let n = digits.charCodeAt(digits.length - 1 - i) - 48;
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  return sum % 10 === 0;
}

const RULES = [
  {
    type: "api_key",
    priority: 100,
    re: /\b(?:sk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{16,}|gsk_[A-Za-z0-9]{16,}|tvly-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|jina_[A-Za-z0-9_-]{16,}|ntn_[A-Za-z0-9_-]{16,}|eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,})\b/g,
  },
  {
    type: "credit_card",
    priority: 95,
    re: /(?<![A-Za-z0-9])(?:\d{4}(?:[ -]\d{4}){2,3}(?:[ -]\d{1,4})?|\d{4}[ -]\d{6}[ -]\d{5}|\d{13,19})(?![A-Za-z0-9])/g,
    validate: (raw) => passesLuhn(raw.replace(/\D/g, "")),
  },
  {
    type: "ssn",
    priority: 85,
    re: /\b(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}\b/g,
  },
  {
    type: "pan",
    priority: 78,
    re: /\b[A-Z]{3}[ABCFGHLJPTF][A-Z]\d{4}[A-Z]\b/g,
  },
  {
    type: "email",
    priority: 70,
    re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
  },
  {
    type: "phone",
    priority: 60,
    re: /(?<![A-Za-z0-9.])(?:\+\d{1,3}[\s.-]?\(?\d{2,4}\)?[\s.-]?\d{3,5}[\s.-]?\d{3,5}|\+\d{10,15}|\(\d{3}\)[\s.-]?\d{3}[\s.-]?\d{4}|\d{3}[\s.-]\d{3}[\s.-]\d{4})(?![A-Za-z0-9.])/g,
    validate: (raw) => {
      const digits = raw.replace(/\D/g, "");
      if (digits.length < 10 || digits.length > 15 || new Set(digits).size === 1) return false;
      if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
      return true;
    },
  },
  {
    type: "ip_address",
    priority: 55,
    re: /(?<![A-Za-z0-9.])(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?![A-Za-z0-9.])/g,
    validate: (raw, text, idx) => {
      if (idx > 0 && (text[idx - 1] === "v" || text[idx - 1] === "V")) return false;
      return raw !== "127.0.0.1" && raw !== "0.0.0.0" && raw !== "255.255.255.255";
    },
  },
];

function collectMatches(text) {
  const raw = String(text || "");
  if (!raw) return [];
  const placeholderRanges = [];
  for (const pm of raw.matchAll(PLACEHOLDER_RE)) {
    placeholderRanges.push([pm.index, pm.index + pm[0].length]);
  }
  const candidates = [];
  for (const rule of RULES) {
    rule.re.lastIndex = 0;
    for (const m of raw.matchAll(rule.re)) {
      const start = m.index;
      const end = start + m[0].length;
      if (placeholderRanges.some(([ps, pe]) => start >= ps && end <= pe)) continue;
      if (rule.validate && !rule.validate(m[0], raw, start)) continue;
      candidates.push({ type: rule.type, priority: rule.priority, start, end });
    }
  }
  candidates.sort((a, b) => b.priority - a.priority || (b.end - b.start) - (a.end - a.start) || a.start - b.start);
  const accepted = [];
  for (const cand of candidates) {
    if (accepted.some((ex) => !(cand.end <= ex.start || cand.start >= ex.end))) continue;
    accepted.push(cand);
  }
  accepted.sort((a, b) => a.start - b.start);
  return accepted;
}

export function scanClientPii(text) {
  const raw = String(text || "");
  const matches = collectMatches(raw);
  if (!matches.length) {
    return { detected: false, sanitizedText: raw, summary: null };
  }
  const entityCounts = {};
  let out = "";
  let cursor = 0;
  for (const m of matches) {
    entityCounts[m.type] = (entityCounts[m.type] || 0) + 1;
    out += raw.slice(cursor, m.start) + `[REDACTED_${m.type.toUpperCase()}]`;
    cursor = m.end;
  }
  out += raw.slice(cursor);
  return {
    detected: true,
    sanitizedText: out,
    summary: {
      detected: true,
      action: "redacted",
      mode: "redact",
      total: matches.length,
      entities: Object.keys(entityCounts),
      entity_counts: entityCounts,
    },
  };
}

export function formatGuardCounts(guard) {
  const counts = guard?.entity_counts || {};
  return Object.entries(counts)
    .map(([k, v]) => `${v} ${PII_LABELS[k] || k}`)
    .join(", ");
}
