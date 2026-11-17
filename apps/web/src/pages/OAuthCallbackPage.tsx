import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../lib/api.js";
import { takeRememberedReturnTo, useFinishSignIn } from "../lib/useFinishSignIn.js";

export function OAuthCallbackPage() {
  const finishSignIn = useFinishSignIn();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  const exchanged = useRef(false);

  useEffect(() => {
    if (exchanged.current) return;
    exchanged.current = true;

    const code = searchParams.get("code");
    if (!code) {
      setError("Missing sign-in code.");
      return;
    }

    api
      .exchangeOAuthCode(code)
      .then((res) => finishSignIn(res, takeRememberedReturnTo()))
      .catch((err) => setError(err instanceof Error ? err.message : "Sign-in failed"));
  }, [searchParams, finishSignIn]);

  if (error) {
    return (
      <div className="card auth-card" style={{ textAlign: "center" }}>
        <p className="error-text">{error}</p>
        <button className="btn" onClick={() => navigate("/login", { replace: true })}>
          Back to log in
        </button>
      </div>
    );
  }

  return (
    <div className="card auth-card" style={{ textAlign: "center" }}>
      <p>Signing you in…</p>
    </div>
  );
}
