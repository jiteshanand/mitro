import { useEffect, useState, type FormEvent } from "react";
import type { AuthResponse } from "@predictor/shared";
import { api, ApiError } from "../lib/api.js";

/** "Check your inbox" step: 6-digit code entry with a resend countdown. */
export function VerifyEmailStep({
  email,
  initialWait = 60,
  onVerified,
  onBack,
}: {
  email: string;
  initialWait?: number;
  onVerified: (res: AuthResponse) => void;
  onBack: () => void;
}) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [wait, setWait] = useState(initialWait);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      onVerified(await api.verifyEmail({ email, code }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Verification failed");
    } finally {
      setSubmitting(false);
    }
  };

  const resend = async () => {
    setError(null);
    setNotice(null);
    try {
      await api.resendVerification(email);
      setNotice("New code sent.");
      setWait(60);
    } catch (err) {
      if (err instanceof ApiError && err.body.retryAfter) setWait(err.body.retryAfter);
      setError(err instanceof Error ? err.message : "Couldn't resend the code");
    }
  };

  return (
    <form className="form-grid" onSubmit={submit}>
      <h2 style={{ margin: 0 }}>Check your inbox</h2>
      <p className="muted-text" style={{ margin: 0 }}>
        We sent a 6-digit code to <strong>{email}</strong>. It expires in 15 minutes.
      </p>
      <input
        className="code-input"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="\d{6}"
        maxLength={6}
        placeholder="••••••"
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
        aria-label="Verification code"
        autoFocus
        required
      />
      {error && <div className="error-text">{error}</div>}
      {notice && <div className="muted-text">{notice}</div>}
      <button className="btn" type="submit" disabled={submitting || code.length !== 6}>
        {submitting ? "Verifying…" : "Verify email"}
      </button>
      <div className="auth-links">
        <button type="button" className="ask-link" onClick={resend} disabled={wait > 0}>
          {wait > 0 ? `Resend code in ${wait}s` : "Resend code"}
        </button>
        <button type="button" className="ask-link" onClick={onBack}>
          Use a different email
        </button>
      </div>
      <p className="muted-text" style={{ margin: 0, fontSize: 13 }}>
        Can't find it? Check your spam or promotions folder.
      </p>
    </form>
  );
}
