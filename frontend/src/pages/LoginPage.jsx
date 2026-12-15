import React, { useState } from "react";
import { Loader2, Lock, Mail, Radar, User } from "lucide-react";
import { extractErrorMessage } from "../api/client";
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
    <div className="flex min-h-screen items-center justify-center bg-primary-bg px-4 py-10 text-text">
      <div className="w-full max-w-md rounded-2xl border border-beige bg-secondary-bg p-6 shadow-xl sm:p-8">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-secondary-bg shadow-sm">
            <Radar className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-dark">SignalDesk AI</h1>
            <p className="text-xs text-text/70">
              Competitor intelligence for founders
            </p>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-2 rounded-lg border border-beige bg-light-sand/60 p-1">
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setError("");
            }}
            className={`rounded-md py-2 text-xs font-semibold transition ${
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
            className={`rounded-md py-2 text-xs font-semibold transition ${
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
                className="mb-1.5 block text-xs font-medium text-text"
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
                  className="w-full rounded-lg border border-beige bg-primary-bg py-2 pl-9 pr-3 text-sm text-text placeholder-text/50 focus:border-primary focus:outline-none"
                />
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="auth-email"
              className="mb-1.5 block text-xs font-medium text-text"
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
                className="w-full rounded-lg border border-beige bg-primary-bg py-2 pl-9 pr-3 text-sm text-text placeholder-text/50 focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="auth-password"
              className="mb-1.5 block text-xs font-medium text-text"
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
                placeholder={mode === "register" ? "At least 8 characters" : "••••••••"}
                className="w-full rounded-lg border border-beige bg-primary-bg py-2 pl-9 pr-3 text-sm text-text placeholder-text/50 focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-secondary-bg transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {mode === "login" ? "Sign in" : "Create account"}
          </button>
        </form>
      </div>
    </div>
  );
}
