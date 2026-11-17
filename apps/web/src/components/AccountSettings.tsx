import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import type { AccountDTO } from "@predictor/shared";
import { api } from "../lib/api.js";
import { getOAuthStartUrl } from "../lib/apiBase.js";
import { useAuthConfig } from "../lib/useAuthConfig.js";
import { GoogleIcon } from "./OAuthButtons.js";

const LINK_MESSAGES: Record<string, string> = {
  taken: "That Google account is already linked to a different Mitro account.",
  already: "A Google account is already linked. Unlink it first to link a different one.",
  expired: "The link request expired. Please try again.",
  failed: "Google didn't complete the link. Please try again.",
};

/** Profile section: verified email, sign-in methods (link/unlink Google, set/change password), profile details. */
export function AccountSettings() {
  const config = useAuthConfig();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [account, setAccount] = useState<AccountDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.getAccount().then(setAccount).catch((err) => setError(err instanceof Error ? err.message : "Couldn't load account"));
  }, []);

  useEffect(() => {
    const linked = searchParams.get("linked");
    const linkError = searchParams.get("linkError");
    if (!linked && !linkError) return;
    if (linked) setNotice("Google account linked. You can now sign in with it.");
    if (linkError) setError(LINK_MESSAGES[linkError] ?? LINK_MESSAGES.failed);
    setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams]);

  if (!account) return error ? <p className="error-text">{error}</p> : null;

  const google = account.providers.find((p) => p.provider === "google");

  const run = async (action: () => Promise<void>) => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  };

  const linkGoogle = () =>
    run(async () => {
      const { link } = await api.startGoogleLink();
      window.location.href = getOAuthStartUrl("google", link);
    });

  const unlinkGoogle = () =>
    run(async () => {
      if (!window.confirm("Unlink Google? You'll sign in with your email and password instead.")) return;
      setAccount(await api.unlinkProvider("google"));
      setNotice("Google unlinked.");
    });

  const passwordCode = () =>
    run(async () => {
      const { email } = await api.sendPasswordCode();
      navigate("/forgot-password", { state: { email, codeSent: true } });
    });

  const details = [
    account.preferredLanguage,
    [account.region, account.country].filter(Boolean).join(", ") || null,
  ].filter(Boolean);

  return (
    <div className="card">
      <h3 style={{ marginTop: 0, marginBottom: 4 }}>Sign-in & account</h3>
      <p className="muted-text" style={{ marginTop: 0, marginBottom: 12 }}>
        {account.email}{" "}
        {account.emailVerified && <span className="welcome__verified-badge">✓ Verified</span>}
      </p>

      <div className="account-methods">
        <div className="account-method">
          <span aria-hidden="true" style={{ fontSize: 20 }}>
            🔑
          </span>
          <div className="account-method__body">
            <div className="account-method__name">Password</div>
            <div className="account-method__detail">
              {account.hasPassword ? "Set. Log in with your email and password." : "Not set. You sign in with Google only."}
            </div>
          </div>
          <button className="btn btn--ghost" onClick={passwordCode} disabled={busy}>
            {account.hasPassword ? "Change" : "Set password"}
          </button>
        </div>

        {(google || config?.google) && (
          <div className="account-method">
            <GoogleIcon />
            <div className="account-method__body">
              <div className="account-method__name">Google</div>
              <div className="account-method__detail">{google ? `Linked: ${google.email ?? "Google account"}` : "Not linked"}</div>
            </div>
            {google ? (
              <button
                className="btn btn--ghost"
                onClick={unlinkGoogle}
                disabled={busy || !account.hasPassword}
                title={account.hasPassword ? undefined : "Set a password first so you can still log in"}
              >
                Unlink
              </button>
            ) : (
              <button className="btn btn--ghost" onClick={linkGoogle} disabled={busy}>
                Link Google
              </button>
            )}
          </div>
        )}
        {google && !account.hasPassword && (
          <p className="muted-text" style={{ margin: 0, fontSize: 13 }}>
            To unlink Google, set a password first so you can still log in.
          </p>
        )}
      </div>

      {error && <p className="error-text">{error}</p>}
      {notice && <p className="muted-text">{notice}</p>}

      <div className="question-card__row" style={{ marginTop: 14 }}>
        <span className="muted-text">
          {details.length ? details.join(" · ") : "No language or location set"}
          {account.interests.length > 0 && ` · Into ${account.interests.join(", ")}`}
        </span>
        <Link to="/welcome" className="ask-link">
          Edit details
        </Link>
      </div>
    </div>
  );
}
