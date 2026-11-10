import type { Resolution, VoteDirection } from "@predictor/shared";
import { usePredictionShareUrl } from "../lib/usePredictionShareUrl.js";
import { ShareMenu } from "./ShareMenu.js";

interface SharePredictionButtonProps {
  questionId: string;
  title: string;
  direction: VoteDirection;
  confidence: number;
  resolution?: Resolution | null;
  compact?: boolean;
}

export function SharePredictionButton({
  questionId,
  title,
  direction,
  confidence,
  resolution,
  compact,
}: SharePredictionButtonProps) {
  const url = usePredictionShareUrl(questionId);
  if (!url) return null;

  const resolved = Boolean(resolution);
  const correct = resolved ? direction === resolution : null;
  const summary = resolved
    ? `I predicted ${direction} at ${confidence}% — ${correct ? "✅ Correct" : "❌ Incorrect"}`
    : `I predicted ${direction} at ${confidence}% confidence. Let's see who gets it right.`;

  return <ShareMenu url={url} title={title} summary={summary} compact={compact} label="Share my prediction" />;
}
