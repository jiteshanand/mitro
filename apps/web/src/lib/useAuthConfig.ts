import { useEffect, useState } from "react";
import type { AuthConfigDTO } from "@predictor/shared";
import { api } from "./api.js";

let cached: Promise<AuthConfigDTO> | null = null;

/** Which sign-in options the server has configured (fetched once per page load). */
export function useAuthConfig(): AuthConfigDTO | null {
  const [config, setConfig] = useState<AuthConfigDTO | null>(null);
  useEffect(() => {
    cached ??= api.getAuthConfig().catch(() => ({ google: false, turnstileSiteKey: null, ai: false }));
    cached.then(setConfig);
  }, []);
  return config;
}
