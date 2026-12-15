import React, { useState } from "react";
import {
  ArrowRight,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  TrendingUp,
  User,
} from "lucide-react";
import { extractErrorMessage } from "../api/client";
import { ErrorBanner } from "../components/StateViews";
import { useAuth } from "../context/AuthContext";

const inputClass =
  "w-full rounded-xl border border-[#ddc9ae] bg-[#fdfaf3] py-3 pl-11 pr-11 text-sm text-[#241a12] placeholder-[#9b8a76] transition focus:border-[#67132b] focus:outline-none focus:ring-2 focus:ring-[#67132b]/15";

function GoogleIcon() {
  return (
    <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z" />
    </svg>
  );
}

export function LoginPage({ initialMode = "login", onBack }) {
  const { login, register } = useAuth();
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

  return (
    <div className="auth-page relative flex items-center justify-center overflow-hidden bg-[#f7f0e6] px-5 py-6 text-[#241a12] sm:px-8">
      {/* Plain cream background (the photo is only for the landing page) */}

      {/* Top-left brand */}
      <button
        type="button"
        onClick={onBack}
        className="absolute left-5 top-5 z-20 flex items-center gap-2.5 sm:left-10 sm:top-7"
        aria-label={onBack ? "SignalDesk AI — back to home" : "SignalDesk AI"}
      >
        <TrendingUp className="h-8 w-8 text-[#67132b]" strokeWidth={2.6} />
        <span className="font-display-serif text-2xl font-bold text-[#67132b]">
          SignalDesk AI
        </span>
      </button>

      <div className="relative z-10 grid h-full w-full max-w-7xl items-center gap-10 lg:grid-cols-[1.15fr_1fr]">
        {/* Left headline */}
        <div className="hidden min-h-0 flex-col justify-center lg:flex">
          <h1 className="font-display-serif text-7xl font-bold leading-none tracking-tight text-[#5c1126] xl:text-8xl">
            SignalDesk AI<span className="text-[#8e1f3f]">.</span>
          </h1>
          <p className="font-display-serif mt-6 text-3xl italic text-[#5c1126]">
            Turn competitor moves into clear signals.
          </p>
          <p className="mt-5 max-w-md text-lg leading-relaxed text-[#4a3b2c]">
            Monitor. Analyze. Stay Ahead. — with AI-powered insights
            for smarter decisions.
          </p>
          <p className="mt-16 flex items-center gap-4 text-sm font-semibold tracking-[0.14em] text-[#67132b]">
            <span className="h-px w-16 bg-[#67132b]/70" />
            Built for Founders. Powered by Intelligence.
            <span className="h-px w-16 bg-[#67132b]/70" />
          </p>
        </div>

        {/* Auth card */}
        <div className="auth-card mx-auto max-h-full w-full max-w-md overflow-y-auto rounded-2xl border border-[#ecdcc8] bg-[#fffaf2]/95 p-8 text-center shadow-2xl shadow-[#67132b]/10 backdrop-blur sm:p-9">
          <h2 className="font-display-serif text-3xl font-bold text-[#67132b]">
            {mode === "login" ? "Welcome Back" : "Create Account"}
          </h2>
          <p className="mt-2 text-sm text-[#4a3b2c]">
            {mode === "login"
              ? "Sign in to access your SignalDesk account"
              : "Start tracking competitors with SignalDesk AI"}
          </p>

          <form onSubmit={handleSubmit} className="mt-7 space-y-4 text-left">
            <ErrorBanner message={error} />
            {notice && (
              <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                {notice}
              </p>
            )}

            {mode === "register" && (
              <div className="relative">
                <User className="pointer-events-none absolute left-3.5 top-1/2 h-4.5 w-4.5 -translate-y-1/2 text-[#67132b]" />
                <input
                  id="auth-fullname"
                  aria-label="Full name"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Full Name"
                  className={inputClass}
                />
              </div>
            )}

            <div className="relative">
              <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4.5 w-4.5 -translate-y-1/2 text-[#67132b]" />
              <input
                id="auth-email"
                aria-label="Email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email Address"
                className={inputClass}
              />
            </div>

            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4.5 w-4.5 -translate-y-1/2 text-[#67132b]" />
              <input
                id="auth-password"
                aria-label="Password"
                type={showPassword ? "text" : "password"}
                required
                minLength={mode === "register" ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
                className={inputClass}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#67132b] transition hover:opacity-70"
              >
                {showPassword ? <EyeOff className="h-4.5 w-4.5" /> : <Eye className="h-4.5 w-4.5" />}
              </button>
            </div>

            {mode === "login" && (
              <div className="flex items-center justify-between pt-1 text-sm">
                <label className="flex cursor-pointer items-center gap-2 font-medium text-[#67132b]">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="h-4 w-4 rounded border-[#67132b] accent-[#67132b]"
                  />
                  Remember me
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setNotice(
                      "Password reset isn't available yet. Please create a new account, or contact support if you are locked out."
                    )
                  }
                  className="font-semibold text-[#67132b] transition hover:underline"
                >
                  Forgot Password?
                </button>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2.5 rounded-full bg-[#67132b] px-4 py-3.5 text-[15px] font-bold text-white shadow-lg shadow-[#67132b]/25 transition hover:bg-[#7d1a36] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting && <Loader2 className="h-4.5 w-4.5 animate-spin" />}
              {mode === "login" ? "Log In" : "Sign Up"}
              {!submitting && <ArrowRight className="h-4.5 w-4.5" />}
            </button>
          </form>

          <div className="mt-6 flex items-center gap-3 text-sm text-[#6b5844]">
            <span className="h-px flex-1 bg-[#ddc9ae]" />
            Or continue with
            <span className="h-px flex-1 bg-[#ddc9ae]" />
          </div>

          <button
            type="button"
            onClick={() =>
              setNotice("Google sign-in isn't available yet. Please log in with your email instead.")
            }
            className="mt-4 flex w-full items-center justify-center gap-3 rounded-full border border-[#ddc9ae] bg-white/70 px-4 py-3 text-sm font-semibold text-[#241a12] transition hover:border-[#67132b] hover:shadow-sm"
          >
            <GoogleIcon />
            Continue with Google
          </button>

          <p className="mt-6 text-sm text-[#4a3b2c]">
            {mode === "login" ? (
              <>
                Don&apos;t have an account?{" "}
                <button
                  type="button"
                  onClick={() => switchMode("register")}
                  className="font-bold text-[#67132b] transition hover:underline"
                >
                  Sign Up
                </button>
              </>
            ) : (
              <>
                Already have an account?{" "}
                <button
                  type="button"
                  onClick={() => switchMode("login")}
                  className="font-bold text-[#67132b] transition hover:underline"
                >
                  Log In
                </button>
              </>
            )}
          </p>
        </div>
      </div>
    </div>
  );
}
