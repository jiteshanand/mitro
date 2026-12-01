import type { FastifyInstance } from "fastify";
import { updateSiteSettingsSchema } from "@predictor/shared";
import { getSiteSettings, updateSiteSettings } from "../lib/siteSettings.js";

export async function settingsRoutes(app: FastifyInstance): Promise<void> {
  app.get("/settings", async () => getSiteSettings());

  app.patch("/admin/settings", { preHandler: [app.authenticate, app.requireAdmin] }, async (request) => {
    const patch = updateSiteSettingsSchema.parse(request.body);
    return updateSiteSettings(patch, request.authUser!.sub);
  });
}
