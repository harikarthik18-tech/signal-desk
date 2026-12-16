import React, { useState } from "react";
import { Check, Loader2, RotateCcw, Wand2 } from "lucide-react";
import {
  addTrackedPage,
  createCompetitor,
  extractErrorMessage,
  onboardStartup,
} from "../api/client";
import { CardHeader, Notice, PageHeader } from "../components/ui";
import { ALL_LOCATIONS, COUNTRIES, REGIONS } from "../lib/countries";
import { hasProfile, loadProfile, saveProfile } from "../lib/researchStore";

const EMPTY = {
  startupName: "",
  description: "",
  industry: "",
  stage: "Idea",
  targetAudience: "",
  targetLocation: "",
  website: "",
  product: "",
  goals: "",
};

const STAGES = ["Idea", "Prototype / MVP", "Early revenue", "Growth", "Scaling"];

// "acme.com" or "https://acme.com/x" -> treat as a website; anything with spaces is a description.
function looksLikeUrl(value) {
  const v = value.trim();
  return /^(https?:\/\/)?[^\s/]+\.[a-z]{2,}(\/\S*)?$/i.test(v);
}

function hostnameOf(url) {
  try {
    return new URL(url.startsWith("http") ? url : `https://${url}`).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

export function StartupProfilePage() {
  const [form, setForm] = useState(() => ({ ...EMPTY, ...loadProfile() }));
  const [saved, setSaved] = useState(false);
  const [profileExists, setProfileExists] = useState(() => hasProfile());

  // Quick setup (3 inputs)
  const [quick, setQuick] = useState({ about: "", customer: "", competitors: "" });
  const [drafting, setDrafting] = useState(false);
  const [draftNotice, setDraftNotice] = useState(null); // { tone, text }
  const [suggestions, setSuggestions] = useState([]); // [{ name, website, reason, selected }]
  const [showQuick, setShowQuick] = useState(() => !hasProfile());
  const [saving, setSaving] = useState(false);
  const [saveResult, setSaveResult] = useState(null);

  const setField = (k, v) => {
    setForm((prev) => ({ ...prev, [k]: v }));
    setSaved(false);
  };

  const handleDraft = async (e) => {
    e.preventDefault();
    const about = quick.about.trim();
    if (!about) return;
    const isUrl = looksLikeUrl(about);
    const payload = {
      website: isUrl ? about : "",
      description: isUrl ? "" : about,
      customer: quick.customer.trim(),
      competitors: quick.competitors.trim(),
    };
    const named = payload.competitors
      .split(",")
      .map((n) => n.trim())
      .filter(Boolean)
      .map((name) => ({ name, website: "", reason: "Named by you", selected: true }));

    setDrafting(true);
    setDraftNotice(null);
    setSaveResult(null);
    try {
      const res = await onboardStartup(payload);
      if (!res?.profile) throw new Error("No draft returned");
      setForm((prev) => ({ ...prev, ...res.profile }));
      setSuggestions((res.competitors || []).map((c) => ({ ...c, selected: true })));
      setDraftNotice({
        tone: "success",
        text: res.used_website
          ? "Draft ready from your website. Check each field and the competitor list, then save."
          : "Draft ready. Check each field and the competitor list, then save.",
      });
    } catch (err) {
      // AI unavailable: keep what the founder typed so nothing is lost.
      setForm((prev) => ({
        ...prev,
        website: isUrl ? about : prev.website,
        description: isUrl ? prev.description : about,
        targetAudience: payload.customer || prev.targetAudience,
      }));
      setSuggestions(named);
      setDraftNotice({
        tone: "warning",
        text: `${extractErrorMessage(err, "The AI agent is unavailable.")} We filled in what you typed. Complete the rest below.`,
      });
    } finally {
      setDrafting(false);
      setSaved(false);
    }
  };

  const toggleSuggestion = (idx) =>
    setSuggestions((prev) => prev.map((s, i) => (i === idx ? { ...s, selected: !s.selected } : s)));

  const selected = suggestions.filter((s) => s.selected);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setSaveResult(null);
    const existing = Array.isArray(form.competitors) ? form.competitors : [];
    const names = [...new Set([...existing, ...selected.map((s) => s.name)])];
    const profile = { ...form, competitors: names };
    saveProfile(profile);
    setForm(profile);

    let added = 0;
    const failed = [];
    for (const comp of selected) {
      try {
        const domain = hostnameOf(comp.website || "");
        const created = await createCompetitor({ name: comp.name, domain: domain || undefined });
        if (comp.website && created?.id) {
          await addTrackedPage(created.id, { url: comp.website, page_type: "general" });
        }
        added += 1;
      } catch {
        failed.push(comp.name);
      }
    }
    setSuggestions([]);
    setDraftNotice(null);
    setShowQuick(false);
    setProfileExists(true);
    setSaved(true);
    setSaving(false);
    if (selected.length) setSaveResult({ added, failed });
  };

  const field = (key, label, textarea = false, placeholder = "") => (
    <div>
      <label htmlFor={`profile-${key}`} className="field-label">{label}</label>
      {textarea ? (
        <textarea
          id={`profile-${key}`}
          rows={3}
          placeholder={placeholder}
          value={form[key] || ""}
          onChange={(e) => setField(key, e.target.value)}
          className="textarea"
        />
      ) : (
        <input
          id={`profile-${key}`}
          type="text"
          placeholder={placeholder}
          value={form[key] || ""}
          onChange={(e) => setField(key, e.target.value)}
          className="input"
        />
      )}
    </div>
  );

  const hasDraft = Boolean(draftNotice);
  const formOpen = profileExists || hasDraft;

  const detailsForm = (
    <form onSubmit={handleSubmit}>
      <div className="card-body space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          {field("startupName", "Startup name", false, "e.g. SignalDesk AI")}
          {field("industry", "Industry", false, "e.g. SaaS / Fintech / EdTech")}
        </div>
        {field("description", "Business description", true, "What does your startup do, in 2–3 sentences?")}
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="profile-stage" className="field-label">Startup stage</label>
            <select
              id="profile-stage"
              value={form.stage}
              onChange={(e) => setField("stage", e.target.value)}
              className="select"
            >
              {STAGES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
          {field("website", "Website", false, "https://yourstartup.example")}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {field("targetAudience", "Target audience", false, "Who pays you?")}
          <div>
            <label htmlFor="profile-targetLocation" className="field-label">Target location</label>
            <select
              id="profile-targetLocation"
              value={form.targetLocation}
              onChange={(e) => setField("targetLocation", e.target.value)}
              className="select"
            >
              <option value="">Select country / region…</option>
              {form.targetLocation && !ALL_LOCATIONS.includes(form.targetLocation) && (
                <option value={form.targetLocation}>{form.targetLocation}</option>
              )}
              <optgroup label="Regions">
                {REGIONS.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </optgroup>
              <optgroup label="Countries">
                {COUNTRIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </optgroup>
            </select>
          </div>
        </div>
        {field("product", "Main product or service", true, "Your core offering…")}
        {field("goals", "Business goals", true, "e.g. 100 paying customers in 6 months…")}

        {suggestions.length > 0 && (
          <fieldset>
            <legend className="field-label">Competitors to track</legend>
            <p className="field-hint mb-2">
              Untick any that are not real competitors. Ticked ones are added to Competitor Analysis.
            </p>
            <ul className="list rounded-md border border-line">
              {suggestions.map((s, idx) => (
                <li key={`${s.name}-${idx}`} className="list-row">
                  <label className="flex w-full cursor-pointer items-start gap-3">
                    <input
                      type="checkbox"
                      className="checkbox mt-0.5"
                      checked={s.selected}
                      onChange={() => toggleSuggestion(idx)}
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-fg">{s.name}</span>
                      {s.website && (
                        <span className="block truncate font-mono text-xs text-fg-subtle">{s.website}</span>
                      )}
                      {s.reason && <span className="block text-sm text-fg-muted">{s.reason}</span>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
        )}
      </div>
      <div className="card-footer">
        <button type="submit" disabled={saving} className="btn btn-primary">
          {saving && <Loader2 className="animate-spin" aria-hidden="true" />}
          {selected.length
            ? `Save profile & track ${selected.length} competitor${selected.length === 1 ? "" : "s"}`
            : "Save profile"}
        </button>
        {saved && (
          <span role="status" className="inline-flex items-center gap-1.5 text-sm font-medium text-success">
            <Check className="h-4 w-4" aria-hidden="true" /> Profile saved on this device
          </span>
        )}
      </div>
    </form>
  );

  return (
    <div className="page">
      <PageHeader
        title="My Startup Profile"
        description="Answer up to three questions. The agent drafts your profile and finds competitors; you check everything before it is saved. Every other page fills itself in from this profile."
        actions={
          !showQuick && (
            <button type="button" onClick={() => setShowQuick(true)} className="btn btn-secondary">
              <RotateCcw aria-hidden="true" /> Redo quick setup
            </button>
          )
        }
      />

      {showQuick && (
        <section className="card max-w-3xl">
          <CardHeader
            title="Quick setup"
            description="Takes about a minute. Only the first question is required."
          />
          <form onSubmit={handleDraft} className="card-body space-y-4">
            <div>
              <label htmlFor="quick-about" className="field-label">1. Your website, or what your startup does *</label>
              <input
                id="quick-about"
                type="text"
                required
                placeholder="yourstartup.com  or  Invoicing app for freelancers in India"
                value={quick.about}
                onChange={(e) => setQuick((q) => ({ ...q, about: e.target.value }))}
                className="input"
              />
            </div>
            <div>
              <label htmlFor="quick-customer" className="field-label">2. Who is your customer?</label>
              <input
                id="quick-customer"
                type="text"
                placeholder="e.g. Freelance designers"
                value={quick.customer}
                onChange={(e) => setQuick((q) => ({ ...q, customer: e.target.value }))}
                className="input"
              />
            </div>
            <div>
              <label htmlFor="quick-competitors" className="field-label">3. Competitors you already know</label>
              <input
                id="quick-competitors"
                type="text"
                placeholder="e.g. FreshBooks, Zoho Invoice. Leave blank and the agent will look"
                value={quick.competitors}
                onChange={(e) => setQuick((q) => ({ ...q, competitors: e.target.value }))}
                className="input"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button type="submit" disabled={drafting || !quick.about.trim()} className="btn btn-primary">
                {drafting ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Wand2 aria-hidden="true" />}
                {drafting ? "Drafting…" : "Draft my profile"}
              </button>
              {profileExists && (
                <button type="button" onClick={() => setShowQuick(false)} className="btn btn-ghost">
                  Cancel
                </button>
              )}
            </div>
          </form>
        </section>
      )}

      {draftNotice && (
        <div className="max-w-3xl">
          <Notice tone={draftNotice.tone}>{draftNotice.text}</Notice>
        </div>
      )}

      {saveResult && (
        <div className="max-w-3xl">
          <Notice tone={saveResult.failed.length ? "warning" : "success"}>
            Added {saveResult.added} competitor{saveResult.added === 1 ? "" : "s"} to Competitor Analysis.
            {saveResult.failed.length > 0 && ` Could not add: ${saveResult.failed.join(", ")}.`}
          </Notice>
        </div>
      )}

      {formOpen ? (
        <section className="card max-w-3xl">
          <CardHeader
            title={hasDraft ? "Check your draft" : "Profile details"}
            description={hasDraft ? "Edit anything the agent got wrong. Nothing is saved until you press Save." : undefined}
          />
          {detailsForm}
        </section>
      ) : (
        <details className="card max-w-3xl">
          <summary className="card-header cursor-pointer text-sm font-medium text-fg">
            Or fill in every field yourself
          </summary>
          {detailsForm}
        </details>
      )}
    </div>
  );
}
