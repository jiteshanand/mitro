// Generates question cover photos one at a time with the local image model.
// Runs as its own service (com.mitro.images) so a slow or crashed generation
// never touches the API. Newest open questions go first, so a just-published
// question gets its picture before the backlog of older ones.
import path from "node:path";
import { rm } from "node:fs/promises";
import { prisma } from "./lib/prisma.js";
import { questionImageDir, questionImageFile } from "./lib/questionImages.js";
import { renderJpeg, scenePromptFor } from "./lib/imageGen.js";

const IDLE_POLL_MS = 20_000;
const MAX_ATTEMPTS = 2;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function processNext(): Promise<boolean> {
  const q = await prisma.question.findFirst({
    where: { status: "OPEN", imageStatus: "PENDING" },
    orderBy: { createdAt: "desc" },
    select: { id: true, title: true, category: true, description: true, imageVersion: true },
  });
  if (!q) return false;

  const version = q.imageVersion + 1;
  const file = path.join(questionImageDir, questionImageFile(q.id, version));
  const started = Date.now();
  try {
    const prompt = await scenePromptFor(q);
    console.log(`images: ${q.id} "${q.title}"\n  prompt: ${prompt}`);
    await renderJpeg(prompt, file);
    // Only if nobody removed or re-queued it meanwhile.
    const { count } = await prisma.question.updateMany({
      where: { id: q.id, imageStatus: "PENDING", imageVersion: q.imageVersion },
      data: { imageStatus: "READY", imageVersion: version, imageAttempts: 0 },
    });
    if (count === 0) await rm(file, { force: true });
    else if (q.imageVersion > 0) await rm(path.join(questionImageDir, questionImageFile(q.id, q.imageVersion)), { force: true });
    console.log(`images: ${q.id} done in ${Math.round((Date.now() - started) / 1000)}s`);
  } catch (err) {
    console.error(`images: ${q.id} failed`, err);
    const updated = await prisma.question.update({ where: { id: q.id }, data: { imageAttempts: { increment: 1 } } });
    if (updated.imageAttempts >= MAX_ATTEMPTS) {
      await prisma.question.updateMany({ where: { id: q.id, imageStatus: "PENDING" }, data: { imageStatus: "FAILED" } });
    }
  }
  return true;
}

async function main() {
  console.log(`images: worker started, writing to ${questionImageDir}`);
  for (;;) {
    let worked = false;
    try {
      worked = await processNext();
    } catch (err) {
      console.error("images: loop error", err);
    }
    if (!worked) await sleep(IDLE_POLL_MS);
  }
}

main();
