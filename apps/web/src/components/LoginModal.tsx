import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { AuthResponse } from "@mitro/shared";
import { api, ApiError } from "../lib/api.js";
import { consumeStoredReferralCode } from "../lib/apiBase.js";
import { useAuth } from "../lib/AuthContext.js";
import { useAuthConfig } from "../lib/useAuthConfig.js";
import { clearPendingCall, peekPendingCall } from "../lib/pendingCall.js";
import { trackEvent } from "../lib/analytics.js";
import { GoogleSignInButton } from "./OAuthButtons.js";
import { Turnstile } from "./Turnstile.js";
import { VerifyEmailStep } from "./VerifyEmailStep.js";

interface LoginModalProps {
  open: boolean;
  onClose: () => void;
  returnTo: string;
  initialMode?: "login" | "register";
  title?: string;
  subtitle?: string;
}

/** In-place login/signup modal so a guest on a shared question doesn't bounce off the page. */
export function LoginModal({ open, onClose, returnTo, initialMode = "login", title, subtitle }: LoginModalProps) {
  const { startSession } = useAuth();
  const config = useAuthConfig();
  const navigate = useNavigate();
  const [mode, setMode] = useState<"login" | "register">(initialMode);
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [website, setWebsite] = useState("");
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileKey, setTurnstileKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [verifying, setVerifying] = useState<{ email: string; wait: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setError(null);
    setVerifying(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, initialMode, onClose]);

  if (!open) return null;

  const needsBotCheck = mode === "register" && Boolean(config?.turnstileSiteKey);

  const complete = (res: AuthResponse) => {
    startSession(res);
    try {
      sessionStorage.setItem("mitro.justLoggedIn", "1");
    } catch {
      // Ignore storage errors.
    }
    trackEvent("login_success", { meta: { source: "modal", mode } });
    if (returnTo && returnTo !== "/") {
      trackEvent("login_success_return", { meta: { target: returnTo.slice(0, 80) } });
    }
    onClose();
    if (res.needsOnboarding) {
      navigate("/welcome", { replace: true, state: { from: { pathname: returnTo } } });
    } else if (returnTo.includes("#discussion")) {
      window.setTimeout(() => document.getElementById("discussion")?.scrollIntoView({ behavior: "smooth" }), 80);
    }
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      complete(await api.login({ email, password }));
    } catch (err) {
      if (err instanceof ApiError && err.body.verificationRequired && err.body.email) {
        setVerifying({ email: err.body.email, wait: err.body.retryAfter ?? 60 });
      } else {
        setError(err instanceof Error ? err.message : "Login failed");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await api.register({
        email,
        password,
        displayName,
        referredByCode: consumeStoredReferralCode(),
        turnstileToken: turnstileToken ?? undefined,
        website,
      });
      setVerifying({ email: res.email, wait: 60 });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-up failed");
      if (needsBotCheck) {
        setTurnstileToken(null);
        setTurnstileKey((k) => k + 1);
      }
      if (err instanceof ApiError && err.status === 409) setPassword("");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="csheet" role="presentation" onClick={onClose}>
      <div
        className="csheet__panel card auth-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" className="csheet__close" onClick={onClose} aria-label="Close">
          ×
        </button>

        {verifying ? (
          <VerifyEmailStep
            email={verifying.email}
            initialWait={verifying.wait}
            onVerified={complete}
            onBack={() => setVerifying(null)}
          />
        ) : (
          <>
            {(() => {
              const isDebate = returnTo.includes("#discussion");
              const rawPending = peekPendingCall();
              const pending = !isDebate && rawPending && returnTo.startsWith(`/questions/${rawPending.questionId}`) ? rawPending : null;
              if (rawPending && !pending) clearPendingCall();
              const heading =
                title ??
                (pending
                  ? `${mode === "login" ? "Log in" : "Sign up"} to lock in “${pending.label}”`
                  : isDebate
                    ? mode === "login"
                      ? "Log in to join the debate"
                      : "Sign up to join the debate"
                    : mode === "login"
                      ? "Log in to lock your call"
                      : "Join Mitro");
              const sub =
                subtitle ??
                (pending
                  ? `You'll stay on this question with “${pending.label}” pre-selected so you can set confidence and confirm.`
                  : isDebate
                    ? "You'll jump straight to the hot takes once you're in."
                    : "You'll stay right on this question once you're in.");
              return (
                <>
                  <h2 id="auth-modal-title">{heading}</h2>
                  <p className="muted-text auth-modal__sub">{sub}</p>
                </>
              );
            })()}

            <div className="auth-modal__tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={mode === "login"}
                className={mode === "login" ? "is-on" : ""}
                onClick={() => {
                  setMode("login");
                  setError(null);
                }}
              >
                Log in
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "register"}
                className={mode === "register" ? "is-on" : ""}
                onClick={() => {
                  setMode("register");
                  setError(null);
                }}
              >
                Sign up free
              </button>
            </div>

            {config?.google && (
              <>
                <GoogleSignInButton returnTo={returnTo} label={mode === "login" ? "Continue with Google" : "Sign up with Google"} />
                <div className="oauth-divider">
                  <span>or use email</span>
                </div>
              </>
            )}

            {mode === "login" ? (
              <form className="form-grid" onSubmit={handleLogin}>
                <input
                  type="email"
                  autoComplete="email"
                  placeholder="Email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
                <input
                  type="password"
                  autoComplete="current-password"
                  placeholder="Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <Link to="/forgot-password" state={{ email }} className="auth-forgot" onClick={onClose}>
                  Forgot password?
                </Link>
                {error && <div className="error-text">{error}</div>}
                <button className="btn" type="submit" disabled={submitting}>
                  {submitting ? "Logging in…" : "Log in"}
                </button>
              </form>
            ) : (
              <form className="form-grid" onSubmit={handleRegister}>
                <input
                  placeholder="Display name"
                  autoComplete="nickname"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  minLength={2}
                  maxLength={40}
                  required
                />
                <input
                  type="email"
                  autoComplete="email"
                  placeholder="Email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
                <input
                  type="password"
                  autoComplete="new-password"
                  placeholder="Password (min 8 characters)"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={8}
                />
                <input
                  className="hp-field"
                  tabIndex={-1}
                  autoComplete="off"
                  aria-hidden="true"
                  name="website"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                />
                {config?.turnstileSiteKey && (
                  <Turnstile key={turnstileKey} siteKey={config.turnstileSiteKey} onToken={setTurnstileToken} />
                )}
                {error && <div className="error-text">{error}</div>}
                <button className="btn" type="submit" disabled={submitting || (needsBotCheck && !turnstileToken)}>
                  {submitting ? "Creating account…" : "Create account"}
                </button>
                <p className="muted-text" style={{ margin: 0, fontSize: 12 }}>
                  By signing up you agree to our{" "}
                  <Link to="/terms" onClick={onClose}>
                    Terms
                  </Link>{" "}
                  and{" "}
                  <Link to="/privacy" onClick={onClose}>
                    Privacy Policy
                  </Link>
                  .
                </p>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}
