import type { FastifyInstance } from "fastify";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { questionImageDir } from "../lib/questionImages.js";

const FILE_NAME = /^[0-9a-f-]{36}-\d+\.jpg$/;

export async function mediaRoutes(app: FastifyInstance): Promise<void> {
  app.get("/media/q/:file", async (request, reply) => {
    const { file } = request.params as { file: string };
    if (!FILE_NAME.test(file)) return reply.code(404).send({ error: "Not found" });
    try {
      const body = await readFile(path.join(questionImageDir, file));
      // Each version has its own file name, so a URL's bytes never change.
      return reply.type("image/jpeg").header("cache-control", "public, max-age=31536000, immutable").send(body);
    } catch {
      return reply.code(404).send({ error: "Not found" });
    }
  });
}
