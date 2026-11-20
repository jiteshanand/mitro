import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { aiEnabled, generateJson } from "./ai.js";
import { env } from "./env.js";

const run = promisify(execFile);

// About 2 minutes per image on an M1 Pro; the ceiling covers a cold model load on a busy machine.
const GENERATE_TIMEOUT_MS = 10 * 60 * 1000;

const STYLE =
  "Photorealistic editorial news photograph, natural light, shallow depth of field, landscape composition. " +
  "No text, no letters, no numbers, no captions, no logos, no watermark.";

const SCENE_SYSTEM = `You write prompts for a photorealistic image model that makes cover photos for prediction questions on an Indian website.
Describe one concrete scene in 40-70 words that a reader would instantly connect with this specific question, not just its category.
- Set it in India unless the question is clearly about somewhere else.
- For a contest between two sides (teams, parties, companies, films), show both sides facing each other in a balanced composition, described only by each side's well-known colours (e.g. "a batter in red and black", "a bowler in bright yellow"). Capture rivalry and anticipation, and never suggest who wins.
- Never write any team, brand, party or person's name in the scene: the image model paints names it reads as lettering.
- Never mention interface elements (cards, gauges, buttons, headlines, percentages); the image model draws them. If space is needed, say "an open, softly lit centre".
- Never depict a specific real person. For questions about a named person, show their context instead (the venue, the crowd, the objects) or an anonymous figure seen from behind.
- Clothing, shirts and jerseys must be plain: no names, numbers or brand marks. Boundary boards, hoardings, banners, signs and screens must be plain and empty. No party symbols, no national emblems other than flags.
- No violence, gore, or anything sad about real victims.
- Describe only what is visible: subject, setting, light, mood. No camera brands, no text in the image.`;

const sceneOutput = z.object({ scene: z.string().min(20).transform((s) => s.trim().slice(0, 600)) });

/** The image prompt for a question: a scene from Gemini when it's configured, else a plain template. */
export async function scenePromptFor(q: { title: string; category: string; description?: string }): Promise<string> {
  if (aiEnabled()) {
    try {
      const { scene } = await generateJson({
        system: SCENE_SYSTEM,
        prompt: `Category: ${q.category}\nQuestion: ${q.title}\nContext: ${(q.description ?? "").slice(0, 600) || "(none)"}`,
        schema: { type: "OBJECT", properties: { scene: { type: "STRING" } }, required: ["scene"] },
        parse: sceneOutput,
        temperature: 0.8,
      });
      return `${scene} ${STYLE}`;
    } catch {
      // Fall through to the template; a plainer picture beats no picture.
    }
  }
  return `A scene in India that illustrates this ${q.category.toLowerCase()} news topic: ${q.title}. Anonymous people only. ${STYLE}`;
}

/** Renders `prompt` to a JPEG at `outFile` with the local mflux model. */
export async function renderJpeg(prompt: string, outFile: string, opts: { width?: number; height?: number; seed?: number } = {}): Promise<void> {
  await mkdir(path.dirname(outFile), { recursive: true });
  const png = `${outFile}.png`;
  const tmpJpg = `${outFile}.tmp.jpg`;
  try {
    // nice: the site and API share this machine and must stay responsive.
    await run(
      "/usr/bin/nice",
      [
        "-n", "10",
        env.mfluxCommand,
        "--model", env.mfluxModel,
        "--base-model", "z-image-turbo",
        "--prompt", prompt,
        "--width", String(opts.width ?? 1024),
        "--height", String(opts.height ?? 576),
        "--steps", "9",
        "--seed", String(opts.seed ?? Math.floor(Math.random() * 2 ** 31)),
        "--battery-percentage-stop-limit", String(env.mfluxBatteryStop),
        "--no-exif",
        "--output", png,
      ],
      { timeout: GENERATE_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024 },
    );
    // mflux exits 0 without writing anything when it stops for low battery.
    if (!existsSync(png)) {
      throw new Error(`mflux produced no image (battery below ${env.mfluxBatteryStop}%? plug the Mac in)`);
    }
    await run("/usr/bin/sips", ["-s", "format", "jpeg", "-s", "formatOptions", "82", png, "--out", tmpJpg]);
    if (!existsSync(tmpJpg)) throw new Error("sips could not convert the image to JPEG");
    await rename(tmpJpg, outFile);
  } finally {
    await rm(png, { force: true });
    await rm(tmpJpg, { force: true });
  }
}
