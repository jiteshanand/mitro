import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { SITE_SETTING_DEFAULTS, type SiteSettingsDTO, type UpdateSiteSettingsInput } from "@predictor/shared";
import { api } from "./api.js";

interface SiteSettingsContextValue {
  settings: SiteSettingsDTO;
  /** Admin only: saves the change and applies it here straight away. */
  update: (patch: UpdateSiteSettingsInput) => Promise<void>;
}

const SiteSettingsContext = createContext<SiteSettingsContextValue | null>(null);

export function SiteSettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<SiteSettingsDTO>(SITE_SETTING_DEFAULTS);

  useEffect(() => {
    api.getSiteSettings().then(setSettings).catch(() => {});
  }, []);

  useEffect(() => {
    document.documentElement.toggleAttribute("data-hide-photos", !settings.showQuestionPhotos);
  }, [settings.showQuestionPhotos]);

  const value = useMemo<SiteSettingsContextValue>(
    () => ({
      settings,
      update: async (patch) => setSettings(await api.updateSiteSettings(patch)),
    }),
    [settings],
  );

  return <SiteSettingsContext.Provider value={value}>{children}</SiteSettingsContext.Provider>;
}

export function useSiteSettings(): SiteSettingsContextValue {
  const ctx = useContext(SiteSettingsContext);
  if (!ctx) throw new Error("useSiteSettings must be used inside SiteSettingsProvider");
  return ctx;
}
