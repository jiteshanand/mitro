import path from "node:path";
import { env } from "./env.js";

export const questionImageDir = path.resolve(env.questionImageDir);

export function questionImageFile(id: string, version: number): string {
  return `${id}-${version}.jpg`;
}

/** API-relative URL of a question's cover photo, or null while there isn't one. */
export function questionImageUrl(q: { id: string; imageStatus: string; imageVersion: number }): string | null {
  return q.imageStatus === "READY" ? `/media/q/${questionImageFile(q.id, q.imageVersion)}` : null;
}
