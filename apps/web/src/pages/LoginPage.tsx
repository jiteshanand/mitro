import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, ApiError } from "../lib/api.js";
import { useAuthConfig } from "../lib/useAuthConfig.js";
import { useFinishSignIn, useReturnTo } from "../lib/useFinishSignIn.js";
import { clearPendingCall, peekPendingCall } from "../lib/pendingCall.js";
import { GoogleSignInButton } from "../components/OAuthButtons.js";
import { VerifyEmailStep } from "../components/VerifyEmailStep.js";

export function LoginPage() {
  const config = useAuthConfig();
  const finishSignIn = useFinishSignIn();
  const returnTo = useReturnTo();
  const [searchParams] = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(
    searchParams.get("oauthError") ? "Google sign-in didn't complete. Please try again." : null,
  );
  const [submitting, setSubmitting] = useState(false);
  const [verifying, setVerifying] = useState<{ email: string; wait: number } | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      finishSignIn(await api.login({ email, password }), returnTo);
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

  if (verifying) {
    return (
      <div className="card auth-card">
        <VerifyEmailStep
          email={verifying.email}
          initialWait={verifying.wait}
          onVerified={(res) => finishSignIn(res, returnTo)}
          onBack={() => setVerifying(null)}
        />
      </div>
    );
  }

  const rawPending = peekPendingCall();
  // Only apply a pending Yes/No intent if we're actually returning to that exact question (not Ask, Circles, or Debate).
  const pendingCall =
    rawPending && returnTo === `/questions/${rawPending.questionId}` ? rawPending : null;
  if (rawPending && !pendingCall) clearPendingCall();

  const heading = pendingCall
    ? `Log in to lock in “${pendingCall.label}”`
    : returnTo === "/new"
      ? "Log in to ask a question"
      : returnTo.startsWith("/groups")
        ? "Log in to open your circle"
        : returnTo.includes("#discussion")
          ? "Log in to join the debate"
          : "Log in to Mitro";

  const sub = pendingCall
    ? `You'll return to the question with “${pendingCall.label}” pre-selected so you can set your confidence and confirm.`
    : returnTo === "/new"
      ? "You'll go straight to the question form once you're in."
      : returnTo.startsWith("/groups")
        ? "You'll return right to your circle once you're in."
        : returnTo.includes("#discussion")
          ? "You'll return straight to the debate section once you're in."
          : null;

  return (
    <div className="card auth-card">
      <h2 className="auth-card__title">{heading}</h2>
      {sub && <p className="muted-text auth-card__sub">{sub}</p>}
      {config?.google && (
        <>
          <GoogleSignInButton returnTo={returnTo} />
          <div className="oauth-divider">
            <span>or log in with email</span>
          </div>
        </>
      )}
      <form className="form-grid" onSubmit={handleSubmit}>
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
        <Link to="/forgot-password" state={{ email }} className="auth-forgot">
          Forgot password?
        </Link>
        {error && <div className="error-text">{error}</div>}
        <button className="btn" type="submit" disabled={submitting}>
          {submitting ? "Logging in…" : "Log in"}
        </button>
      </form>
      <p className="auth-card__switch">
        New to Mitro?{" "}
        <Link to="/register" state={{ from: { pathname: returnTo } }}>
          Create an account
        </Link>
      </p>
    </div>
  );
}
