import { useEffect, useState } from "react";
import { api } from "../lib/api.js";
import { getOAuthStartUrl } from "../lib/apiBase.js";

export function OAuthButtons() {
  const [providers, setProviders] = useState<{ google: boolean; x: boolean } | null>(null);

  useEffect(() => {
    api
      .getOAuthProviders()
      .then(setProviders)
      .catch(() => setProviders({ google: false, x: false }));
  }, []);

  if (!providers || (!providers.google && !providers.x)) return null;

  return (
    <div className="oauth-block">
      <div className="oauth-divider">
        <span>or</span>
      </div>
      <div className="oauth-row">
        {providers.google && (
          <a className="oauth-btn oauth-btn--google" href={getOAuthStartUrl("google")}>
            <span className="oauth-btn__icon" aria-hidden="true">
              G
            </span>
            Continue with Google
          </a>
        )}
        {providers.x && (
          <a className="oauth-btn oauth-btn--x" href={getOAuthStartUrl("x")}>
            <span className="oauth-btn__icon" aria-hidden="true">
              𝕏
            </span>
            Continue with X
          </a>
        )}
      </div>
    </div>
  );
}
