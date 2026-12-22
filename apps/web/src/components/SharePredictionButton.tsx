import { outcomeLabel, type QuestionOutcomes, type Resolution, type VoteDirection } from "@mitro/shared";
import { usePredictionShareUrl } from "../lib/usePredictionShareUrl.js";
import { ShareMenu } from "./ShareMenu.js";

interface SharePredictionButtonProps {
  questionId: string;
  title: string;
  direction: VoteDirection;
  confidence: number;
  status?: string;
  resolution?: Resolution | null;
  outcomes: QuestionOutcomes;
  compact?: boolean;
}

export function SharePredictionButton({
  questionId,
  title,
  direction,
  confidence,
  status,
  resolution,
  outcomes,
  compact,
}: SharePredictionButtonProps) {
  const url = usePredictionShareUrl(questionId);
  if (!url) return null;

  const isVoid = status === "WITHDRAWN";
  const isDisputed = status === "DISPUTED";
  const resolved = !isVoid && !isDisputed && Boolean(resolution);
  const correct = resolved ? direction === resolution : null;
  const summary = isVoid
    ? `Voided · points returned on Mitro`
    : isDisputed
      ? `Result under dispute on Mitro`
      : resolved
        ? `I predicted ${outcomeLabel(outcomes, direction)} at ${confidence}% — ${correct ? "✅ I called it" : "❌ I got it wrong"}`
        : `I predicted ${outcomeLabel(outcomes, direction)} at ${confidence}% confidence. Let's see who gets it right.`;

  return <ShareMenu url={url} title={title} summary={summary} questionId={questionId} compact={compact} label="Share my prediction" />;
}
