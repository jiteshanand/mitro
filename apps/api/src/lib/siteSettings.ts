import { SITE_SETTING_DEFAULTS, SITE_SETTING_KEYS, type SiteSettingKey, type SiteSettingsDTO } from "@predictor/shared";
import { prisma } from "./prisma.js";

const isKey = (key: string): key is SiteSettingKey => (SITE_SETTING_KEYS as string[]).includes(key);

/** Every setting, with the stored value where there is one and the default otherwise. */
export async function getSiteSettings(): Promise<SiteSettingsDTO> {
  const rows = await prisma.siteSetting.findMany();
  const settings: SiteSettingsDTO = { ...SITE_SETTING_DEFAULTS };
  for (const row of rows) {
    if (isKey(row.key) && typeof row.value === "boolean") settings[row.key] = row.value;
  }
  return settings;
}

export async function updateSiteSettings(patch: Partial<SiteSettingsDTO>, adminId: string): Promise<SiteSettingsDTO> {
  await prisma.$transaction(
    (Object.entries(patch) as [SiteSettingKey, boolean][]).map(([key, value]) =>
      prisma.siteSetting.upsert({
        where: { key },
        create: { key, value, updatedById: adminId },
        update: { value, updatedById: adminId },
      }),
    ),
  );
  return getSiteSettings();
}
