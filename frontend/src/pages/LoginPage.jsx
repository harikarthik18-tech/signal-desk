import React, { useState } from "react";
import { ArrowRight, Loader2, Lock, Mail, Radar, User } from "lucide-react";
import { extractErrorMessage } from "../api/client";
import { AuthIntelligenceVisual } from "../components/AuthIntelligenceVisual";
import { ErrorBanner } from "../components/StateViews";
import { useAuth } from "../context/AuthContext";

export function LoginPage() {
  const { login, register } = useAuth();
  const [mode, setMode] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      if (mode === "login") {
        await login(email.trim(), password);
      } else {
        await register(email.trim(), password, fullName.trim());
      }
    } catch (err) {
      setError(extractErrorMessage(err, "Authentication failed."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-primary-bg text-text lg:grid lg:grid-cols-[55fr_45fr]">
      {/* Left 55%: Brand Presentation & Abstract Intelligence Visualization */}
      <section className="flex flex-col justify-between border-b border-beige bg-secondary-bg px-6 py-7 sm:px-10 sm:py-9 lg:min-h-screen lg:border-b-0 lg:border-r lg:px-12 lg:py-10">
        {/* Top Brand Lockup */}
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-secondary-bg shadow-sm">
              <Radar className="h-5 w-5" />
            </div>
            <div>
              <span className="text-base font-bold tracking-tight text-dark">
                SignalDesk AI
              </span>
              <p className="text-[11px] font-medium text-text/65">
                Competitor Intelligence Platform
              </p>
            </div>
          </div>

          <span className="hidden rounded-full border border-beige bg-primary-bg px-3 py-1 text-[11px] font-medium text-primary sm:inline-flex">
            Verified Market Signals
          </span>
        </div>

        {/* Center Abstract Radar Visualization (visible on tablet & desktop) */}
        <div className="my-6 hidden md:flex md:items-center md:justify-center lg:my-4">
          <AuthIntelligenceVisual />
        </div>

        {/* Bottom Editorial Copy */}
        <div className="mt-5 space-y-3 md:mt-0">
          <h1 className="text-2xl font-bold tracking-tight text-dark sm:text-3xl xl:text-4xl">
            Stay Ahead of Your Competition.
          </h1>
          <p className="max-w-xl text-sm leading-relaxed text-text/75 xl:text-base">
            Monitor competitor movements, uncover strategic changes, and turn
            market intelligence into smarter decisions.
          </p>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-beige/80 pt-4 text-xs font-medium text-text/75">
            <span className="inline-flex items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-primary" />
              Automated Page Monitoring
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-primary" />
              Evidence-Verified AI Briefs
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-primary" />
              Founder-Approved Reporting
            </span>
          </div>
        </div>
      </section>

      {/* Right 45%: Balanced Authentication Card */}
      <section className="flex items-center justify-center bg-primary-bg px-4 py-10 sm:px-8 lg:min-h-screen lg:px-10">
        <div className="animate-card-enter auth-card-shadow w-full max-w-[420px] rounded-2xl border border-beige bg-secondary-bg p-6 sm:p-8">
          <div className="space-y-1">
            <h2 className="text-xl font-bold tracking-tight text-dark">
              {mode === "login" ? "Welcome back" : "Create your account"}
            </h2>
            <p className="text-xs leading-relaxed text-text/70 sm:text-sm">
              {mode === "login"
                ? "Sign in to access your SignalDesk AI workspace."
                : "Set up your private competitor intelligence workspace."}
            </p>
          </div>

          <div className="mt-6 grid grid-cols-2 rounded-xl border border-beige bg-light-sand/65 p-1">
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setError("");
              }}
              className={`rounded-lg py-2 text-xs font-semibold transition ${
                mode === "login"
                  ? "bg-primary text-secondary-bg shadow-xs"
                  : "text-text/75 hover:bg-light-sand hover:text-dark"
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("register");
                setError("");
              }}
              className={`rounded-lg py-2 text-xs font-semibold transition ${
                mode === "register"
                  ? "bg-primary text-secondary-bg shadow-xs"
                  : "text-text/75 hover:bg-light-sand hover:text-dark"
              }`}
            >
              Create account
            </button>
          </div>

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <ErrorBanner message={error} />

            {mode === "register" && (
              <div>
                <label
                  htmlFor="auth-fullname"
                  className="mb-1.5 block text-xs font-semibold text-text"
                >
                  Full name
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-text/55" />
                  <input
                    id="auth-fullname"
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Ada Lovelace"
                    className="w-full rounded-xl border border-beige bg-primary-bg py-2.5 pl-9 pr-3 text-sm text-text placeholder-text/50 transition focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                  />
                </div>
              </div>
            )}

            <div>
              <label
                htmlFor="auth-email"
                className="mb-1.5 block text-xs font-semibold text-text"
              >
                Email
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-text/55" />
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="founder@company.com"
                  className="w-full rounded-xl border border-beige bg-primary-bg py-2.5 pl-9 pr-3 text-sm text-text placeholder-text/50 transition focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="mb-1.5 block text-xs font-semibold text-text"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-text/55" />
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={mode === "register" ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    mode === "register" ? "At least 8 characters" : "••••••••"
                  }
                  className="w-full rounded-xl border border-beige bg-primary-bg py-2.5 pl-9 pr-3 text-sm text-text placeholder-text/50 transition focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="group flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-secondary-bg transition hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <>
                  <span>
                    {mode === "login" ? "Sign in" : "Create account"}
                  </span>
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                </>
              )}
            </button>
          </form>

          <p className="mt-5 border-t border-beige/70 pt-4 text-center text-[11px] text-text/65">
            Secured with JWT authentication · User-isolated workspaces
          </p>
        </div>
      </section>
    </div>
  );
}
