import React, { useState } from "react";
import { Building2, Check } from "lucide-react";
import { loadProfile, saveProfile } from "../lib/researchStore";

const FIELD =
  "w-full rounded-xl border border-[#ddc9ae] bg-[#fdfaf3] px-3.5 py-2.5 text-sm text-[#241a12] placeholder-[#9b8a76] focus:border-[#67132b] focus:outline-none";
const LABEL = "mb-1.5 block text-sm font-bold text-[#241a12]";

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

export function StartupProfilePage() {
  const [form, setForm] = useState(() => ({ ...EMPTY, ...loadProfile() }));
  const [saved, setSaved] = useState(false);

  const setField = (k, v) => {
    setForm((prev) => ({ ...prev, [k]: v }));
    setSaved(false);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    saveProfile(form);
    setSaved(true);
  };

  const field = (key, label, textarea = false, placeholder = "") => (
    <div>
      <label htmlFor={`profile-${key}`} className={LABEL}>{label}</label>
      {textarea ? (
        <textarea
          id={`profile-${key}`}
          rows={3}
          placeholder={placeholder}
          value={form[key]}
          onChange={(e) => setField(key, e.target.value)}
          className={FIELD}
        />
      ) : (
        <input
          id={`profile-${key}`}
          type="text"
          placeholder={placeholder}
          value={form[key]}
          onChange={(e) => setField(key, e.target.value)}
          className={FIELD}
        />
      )}
    </div>
  );

  return (
    <div className="space-y-6 text-[#241a12]">
      <div>
        <h1 className="font-display-serif flex items-center gap-3 text-3xl font-bold tracking-tight text-[#5c1126] sm:text-4xl">
          <Building2 className="h-8 w-8" />
          My Startup Profile
        </h1>
        <p className="mt-2 max-w-2xl text-[15px] text-[#6b5844]">
          Your startup's details personalise every research task — the AI Research
          Agent pre-fills its form from this profile.
        </p>
      </div>

      <section className="max-w-3xl rounded-2xl border border-[#ecdcc8] bg-white/85 p-5 shadow-sm backdrop-blur-sm sm:p-6">
        <form className="space-y-4" onSubmit={handleSubmit}>
          <div className="grid gap-4 sm:grid-cols-2">
            {field("startupName", "Startup name", false, "e.g. SignalDesk AI")}
            {field("industry", "Industry", false, "e.g. SaaS / Fintech / EdTech")}
          </div>
          {field("description", "Business description", true, "What does your startup do, in 2–3 sentences?")}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="profile-stage" className={LABEL}>Startup stage</label>
              <select
                id="profile-stage"
                value={form.stage}
                onChange={(e) => setField("stage", e.target.value)}
                className={FIELD}
              >
                {["Idea", "Prototype / MVP", "Early revenue", "Growth", "Scaling"].map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            {field("website", "Website", false, "https://yourstartup.example")}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {field("targetAudience", "Target audience", false, "Who pays you?")}
            {field("targetLocation", "Target location", false, "Country / region")}
          </div>
          {field("product", "Main product or service", true, "Your core offering…")}
          {field("goals", "Business goals", true, "e.g. 100 paying customers in 6 months…")}
          <div className="flex items-center gap-3 pt-1">
            <button
              type="submit"
              className="rounded-full bg-[#67132b] px-6 py-2.5 text-sm font-bold text-white shadow-lg shadow-[#67132b]/25 transition hover:bg-[#7d1a36]"
            >
              Save profile
            </button>
            {saved && (
              <span role="status" className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700">
                <Check className="h-4 w-4" /> Profile saved on this device
              </span>
            )}
          </div>
        </form>
      </section>
    </div>
  );
}
