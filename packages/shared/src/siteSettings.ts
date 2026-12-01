import { z } from "zod";

/** Site-wide switches an admin can flip without a deploy. Stored in the SiteSetting table; these are the defaults. */
export const SITE_SETTING_DEFAULTS = {
  /** Question photos on the spotlight, feed cards and question header. */
  showQuestionPhotos: true,
  /** "Pro: Coming soon" button and the Mitro Pro waitlist. */
  proWaitlist: false,
  /** Sponsored "Promoted" brand cards in the feed. */
  promotedCards: false,
  /** Cash and partner prizes for league contest winners, including the claim form. */
  leaguePrizes: false,
};

export type SiteSettingKey = keyof typeof SITE_SETTING_DEFAULTS;
export type SiteSettingsDTO = { [K in SiteSettingKey]: boolean };

export const SITE_SETTING_KEYS = Object.keys(SITE_SETTING_DEFAULTS) as SiteSettingKey[];

export const updateSiteSettingsSchema = z
  .object({
    showQuestionPhotos: z.boolean(),
    proWaitlist: z.boolean(),
    promotedCards: z.boolean(),
    leaguePrizes: z.boolean(),
  } satisfies Record<SiteSettingKey, z.ZodBoolean>)
  .partial()
  .strict();
export type UpdateSiteSettingsInput = z.infer<typeof updateSiteSettingsSchema>;
