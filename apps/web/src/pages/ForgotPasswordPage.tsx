import { useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { api } from "../lib/api.js";
import { useAuthConfig } from "../lib/useAuthConfig.js";
import { useFinishSignIn } from "../lib/useFinishSignIn.js";
import { Turnstile } from "../components/Turnstile.js";

interface ForgotState {
  email?: string;
  /** Set when arriving from the profile page, which has already sent the code. */
  codeSent?: boolean;
}

/** Account recovery: email a code, then set a new password with it. Also how
 * a Google-only account adds a password. */
export function ForgotPasswordPage() {
  const config = useAuthConfig();
  const finishSignIn = useFinishSignIn();
  const initial = (useLocation().state as ForgotState | null) ?? {};
  const [step, setStep] = useState<"request" | "reset">(initial.codeSent ? "reset" : "request");
  const [email, setEmail] = useState(initial.email ?? "");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const requestCode = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await api.forgotPassword({ email, turnstileToken: turnstileToken ?? undefined });
      setStep("reset");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't send the code");
    } finally {
      setSubmitting(false);
    }
  };

  const reset = async (e: FormEvent) => {
    e.preventDefault();
    if (password !== confirm) {
      setError("The two passwords don't match.");
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      finishSignIn(await api.resetPassword({ email, code, password }), initial.codeSent ? "/me" : "/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't reset the password");
    } finally {
      setSubmitting(false);
    }
  };

  if (step === "request") {
    return (
      <div className="card auth-card">
        <h2 className="auth-card__title">Reset your password</h2>
        <p className="muted-text auth-card__sub">Enter your account email and we'll send you a 6-digit code.</p>
        <form className="form-grid" onSubmit={requestCode}>
          <input
            type="email"
            autoComplete="email"
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          {config?.turnstileSiteKey && <Turnstile siteKey={config.turnstileSiteKey} onToken={setTurnstileToken} />}
          {error && <div className="error-text">{error}</div>}
          <button
            className="btn"
            type="submit"
            disabled={submitting || (Boolean(config?.turnstileSiteKey) && !turnstileToken)}
          >
            {submitting ? "Sending…" : "Send code"}
          </button>
        </form>
        <p className="auth-card__switch">
          Remembered it? <Link to="/login">Log in</Link>
        </p>
      </div>
    );
  }

  return (
    <div className="card auth-card">
      <h2 className="auth-card__title">{initial.codeSent ? "Set a new password" : "Check your inbox"}</h2>
      <p className="muted-text auth-card__sub">
        If <strong>{email}</strong> has a Mitro account, we've sent it a 6-digit code. It expires in 15 minutes.
      </p>
      <form className="form-grid" onSubmit={reset}>
        <input
          className="code-input"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          placeholder="••••••"
          aria-label="Code from the email"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          autoFocus
          required
        />
        <input
          type="password"
          autoComplete="new-password"
          placeholder="New password (min 8 characters)"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          minLength={8}
          required
        />
        <input
          type="password"
          autoComplete="new-password"
          placeholder="Confirm new password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          minLength={8}
          required
        />
        {error && <div className="error-text">{error}</div>}
        <button className="btn" type="submit" disabled={submitting || code.length !== 6}>
          {submitting ? "Saving…" : "Save password and log in"}
        </button>
        <p className="muted-text" style={{ margin: 0, fontSize: 13 }}>
          This signs you out on every other device.
        </p>
      </form>
      <div className="auth-links">
        <button type="button" className="ask-link" onClick={() => setStep("request")}>
          Send a new code
        </button>
      </div>
    </div>
  );
}
