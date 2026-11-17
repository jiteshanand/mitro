import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../lib/api.js";
import { consumeStoredReferralCode } from "../lib/apiBase.js";
import { useAuthConfig } from "../lib/useAuthConfig.js";
import { useFinishSignIn, useReturnTo } from "../lib/useFinishSignIn.js";
import { GoogleSignInButton } from "../components/OAuthButtons.js";
import { Turnstile } from "../components/Turnstile.js";
import { VerifyEmailStep } from "../components/VerifyEmailStep.js";

export function RegisterPage() {
  const config = useAuthConfig();
  const finishSignIn = useFinishSignIn();
  const returnTo = useReturnTo();
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [website, setWebsite] = useState("");
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileKey, setTurnstileKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [verifying, setVerifying] = useState<{ email: string; wait: number } | null>(null);

  const needsBotCheck = Boolean(config?.turnstileSiteKey);

  const handleSubmit = async (e: FormEvent) => {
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
      // Turnstile tokens are single-use; get a fresh one for the retry.
      if (needsBotCheck) {
        setTurnstileToken(null);
        setTurnstileKey((k) => k + 1);
      }
      if (err instanceof ApiError && err.status === 409) setPassword("");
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

  return (
    <div className="card auth-card">
      <h2 className="auth-card__title">Join Mitro</h2>
      <p className="muted-text auth-card__sub">Make your calls, see how the country thinks, and climb the leaderboard.</p>
      {config?.google && (
        <>
          <GoogleSignInButton returnTo={returnTo} label="Sign up with Google" />
          <div className="oauth-divider">
            <span>or sign up with email</span>
          </div>
        </>
      )}
      <form className="form-grid" onSubmit={handleSubmit}>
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
        {/* Honeypot: hidden from people, filled in by naive bots. */}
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
        <p className="muted-text" style={{ margin: 0, fontSize: 13 }}>
          We'll email you a code to confirm the address. By signing up you agree to our{" "}
          <Link to="/terms">Terms</Link> and <Link to="/privacy">Privacy Policy</Link>.
        </p>
      </form>
      <p className="auth-card__switch">
        Already have an account?{" "}
        <Link to="/login" state={{ from: { pathname: returnTo } }}>
          Log in
        </Link>
      </p>
    </div>
  );
}
