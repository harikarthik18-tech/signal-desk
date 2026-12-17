import React, { useState } from "react";
import { ArrowLeft, Eye, EyeOff, Loader2, PlayCircle } from "lucide-react";
import { extractErrorMessage } from "../api/client";
import { ErrorBanner } from "../components/StateViews";
import { Notice } from "../components/ui";
import { useAuth } from "../context/AuthContext";
import { AuthArtwork } from "../components/AuthArtwork";

function GoogleIcon() {
  // Google's brand mark must keep its official colours.
  return (
    <svg viewBox="0 0 48 48" className="h-4 w-4" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z" />
    </svg>
  );
}

// Google sign-in stays hidden until it is configured.
const GOOGLE_AUTH_ENABLED = import.meta.env.VITE_GOOGLE_AUTH_ENABLED === "true";

export function LoginPage({ initialMode = "login", onBack }) {
  const { login, register, enterDemo } = useAuth();
  const [demoLoading, setDemoLoading] = useState(false);
  const [mode, setMode] = useState(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const switchMode = (next) => {
    setMode(next);
    setError("");
    setNotice("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setNotice("");
    setSubmitting(true);
    try {
      if (mode === "login") {
        await login(email.trim(), password, rememberMe);
      } else {
        await register(email.trim(), password, fullName.trim(), rememberMe);
      }
    } catch (err) {
      setError(extractErrorMessage(err, "Authentication failed."));
    } finally {
      setSubmitting(false);
    }
  };

  const tryDemo = async () => {
    setError("");
    setDemoLoading(true);
    try {
      await enterDemo();
    } catch (err) {
      setError(extractErrorMessage(err, "The demo is unavailable right now."));
      setDemoLoading(false);
    }
  };

  return (
    <div className="grid min-h-dvh bg-surface text-fg lg:grid-cols-2">
      {/* Artwork + product statement */}
      <aside className="relative hidden min-h-[560px] lg:block">
        <AuthArtwork mode={mode} />
        <div className="absolute inset-x-0 top-0 flex flex-col gap-10 p-10 text-white">
          <span className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="flex h-6 w-6 items-center justify-center rounded-sm bg-white text-xs font-semibold text-[#111113]"
            >
              S
            </span>
            <span className="text-base font-semibold tracking-tight">SignalDesk</span>
          </span>
          <div className="max-w-md">
            <p className="text-2xl font-semibold tracking-tight">
              {mode === "login" ? "Your signals kept moving while you were away." : "Tell it about your startup once."}
            </p>
            <p className="mt-3 text-base leading-relaxed text-white/70">
              {mode === "login"
                ? "Pick up the conversation where you left off. Everything waiting for your decision is in one place."
                : "Just talk to it. SignalDesk remembers what matters, tracks your competitors, and never acts without your approval."}
            </p>
          </div>
        </div>
        <p className="absolute bottom-8 left-10 text-xs text-white/50">Competitor intelligence for founders.</p>
      </aside>

      {/* Compact artwork band on small screens */}
      <div className="relative h-36 overflow-hidden lg:hidden">
        <AuthArtwork mode={mode} />
      </div>

      {/* Auth form */}
      <div className="flex flex-col px-4 py-6 sm:px-8">
        {onBack && (
          <div>
            <button type="button" onClick={onBack} className="btn btn-ghost -ml-2" aria-label="Back to home">
              <ArrowLeft aria-hidden="true" />
              Back
            </button>
          </div>
        )}

        <div className="flex flex-1 items-center justify-center py-8">
          <div className="w-full max-w-sm">
            <h2 className="text-xl font-semibold tracking-tight">
              {mode === "login" ? "Log in to SignalDesk" : "Create your account"}
            </h2>
            <p className="mt-1 text-sm text-fg-muted">
              {mode === "login"
                ? "Enter your email and password to continue."
                : "Takes 20 seconds. Your name goes on the reports you export."}
            </p>

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <ErrorBanner message={error} />
              {notice && <Notice tone="warning">{notice}</Notice>}

              {mode === "register" && (
                <div>
                  <label htmlFor="auth-fullname" className="field-label">
                    Full name
                  </label>
                  <input
                    id="auth-fullname"
                    type="text"
                    autoComplete="name"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="input"
                  />
                </div>
              )}

              <div>
                <label htmlFor="auth-email" className="field-label">
                  Email
                </label>
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                  className="input"
                />
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label htmlFor="auth-password" className="text-sm font-medium text-fg">
                    Password
                  </label>
                  {mode === "login" && (
                    <button
                      type="button"
                      onClick={() =>
                        setNotice(
                          "Password reset isn't available yet. Please create a new account, or contact support if you are locked out."
                        )
                      }
                      className="link text-xs"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    id="auth-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete={mode === "login" ? "current-password" : "new-password"}
                    required
                    minLength={mode === "register" ? 8 : 1}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="input pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="btn btn-ghost btn-sm btn-icon absolute right-0.5 top-1/2 -translate-y-1/2"
                  >
                    {showPassword ? <EyeOff /> : <Eye />}
                  </button>
                </div>
                {mode === "register" && <p className="field-hint">At least 8 characters.</p>}
              </div>

              {mode === "login" && (
                <label className="flex cursor-pointer items-center gap-2 text-sm text-fg">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="checkbox"
                  />
                  Remember me
                </label>
              )}

              <button type="submit" disabled={submitting} className="btn btn-primary btn-block h-10">
                {submitting && <Loader2 className="animate-spin" aria-hidden="true" />}
                {mode === "login" ? "Log In" : "Sign Up"}
              </button>
            </form>

            <div className="my-6 flex items-center gap-3 text-xs text-fg-subtle">
              <span className="h-px flex-1 bg-line" />
              or
              <span className="h-px flex-1 bg-line" />
            </div>

            <button
              type="button"
              onClick={tryDemo}
              disabled={demoLoading}
              className="btn btn-secondary btn-block h-10"
            >
              {demoLoading ? <Loader2 className="animate-spin" aria-hidden="true" /> : <PlayCircle aria-hidden="true" />}
              Try the demo (no sign-up)
            </button>
            {GOOGLE_AUTH_ENABLED && (
              <button
                type="button"
                onClick={() => setNotice("Google sign-in isn't available yet. Please log in with your email instead.")}
                className="btn btn-secondary btn-block mt-2 h-10"
              >
                <GoogleIcon />
                Continue with Google
              </button>
            )}

            <p className="mt-6 text-center text-sm text-fg-muted">
              {mode === "login" ? (
                <>
                  Don&apos;t have an account?{" "}
                  <button type="button" onClick={() => switchMode("register")} className="link">
                    Sign Up
                  </button>
                </>
              ) : (
                <>
                  Already have an account?{" "}
                  <button type="button" onClick={() => switchMode("login")} className="link">
                    Log In
                  </button>
                </>
              )}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
