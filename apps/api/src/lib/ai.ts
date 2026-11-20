import type { z } from "zod";
import { env } from "./env.js";

export const aiEnabled = () => Boolean(env.geminiApiKey);

export class AiUnavailableError extends Error {
  readonly statusCode = 503;
  constructor() {
    super("AI help isn't available right now. Please try again in a bit.");
  }
}

/** Gemini's response-schema dialect (an OpenAPI subset). */
export type GeminiSchema =
  | { type: "STRING"; enum?: string[]; nullable?: boolean }
  | { type: "ARRAY"; items: GeminiSchema; maxItems?: number }
  | { type: "OBJECT"; properties: Record<string, GeminiSchema>; required?: string[] };

/**
 * One structured call: the model must answer with JSON matching `schema`,
 * which is then validated again with `parse` before anything reaches a user.
 */
export async function generateJson<T>(opts: {
  system: string;
  prompt: string;
  schema: GeminiSchema;
  parse: z.ZodType<T>;
  temperature?: number;
}): Promise<T> {
  if (!env.geminiApiKey) throw new AiUnavailableError();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${env.geminiModel}:generateContent`;
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: opts.system }] },
    contents: [{ role: "user", parts: [{ text: opts.prompt }] }],
    generationConfig: {
      temperature: opts.temperature ?? 0.6,
      responseMimeType: "application/json",
      responseSchema: opts.schema,
    },
  });
  let res: Response | null = null;
  // Gemini's free tier sheds load with 429/503; one quick retry usually lands.
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 1200));
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": env.geminiApiKey },
        signal: AbortSignal.timeout(20_000),
        body,
      });
    } catch (err) {
      console.error("ai: request failed", err);
      throw new AiUnavailableError();
    }
    if (res.status !== 429 && res.status !== 503) break;
  }
  if (!res) throw new AiUnavailableError();
  if (!res.ok) {
    console.error(`ai: Gemini ${res.status}`, (await res.text()).slice(0, 500));
    throw new AiUnavailableError();
  }
  const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
  try {
    return opts.parse.parse(JSON.parse(text));
  } catch (err) {
    console.error("ai: unusable response", text.slice(0, 500), err);
    throw new AiUnavailableError();
  }
}
