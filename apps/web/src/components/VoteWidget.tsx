import { useState } from "react";
import { outcomeLabel, type CastVoteInput, type QuestionOutcomes, type VoteDirection } from "@predictor/shared";
import { HotTakeInput } from "./HotTakeInput.js";

interface VoteWidgetProps {
  outcomes: QuestionOutcomes;
  initialDirection?: VoteDirection | null;
  initialConfidence?: number;
  initialHotTake?: string | null;
  disabled?: boolean;
  onSubmit: (input: CastVoteInput) => Promise<void>;
}

export function VoteWidget({
  outcomes,
  initialDirection = null,
  initialConfidence = 60,
  initialHotTake = null,
  disabled,
  onSubmit,
}: VoteWidgetProps) {
  const [direction, setDirection] = useState<VoteDirection | null>(initialDirection);
  const [confidence, setConfidence] = useState(initialConfidence);
  const [hotTake, setHotTake] = useState(initialHotTake ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ab = outcomes.type === "AB" ? " is-ab" : "";

  const handleSubmit = async () => {
    if (!direction) {
      setError(`Choose ${outcomeLabel(outcomes, "YES")} or ${outcomeLabel(outcomes, "NO")} first.`);
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await onSubmit({ direction, confidence, hotTake: hotTake.trim() });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit vote.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="vote-widget">
      <div className="vote-widget__directions">
        <button
          type="button"
          className={`direction-btn direction-btn--yes${ab} ${direction === "YES" ? "is-active" : ""}`}
          disabled={disabled}
          onClick={() => setDirection("YES")}
        >
          {outcomeLabel(outcomes, "YES")}
        </button>
        <button
          type="button"
          className={`direction-btn direction-btn--no${ab} ${direction === "NO" ? "is-active" : ""}`}
          disabled={disabled}
          onClick={() => setDirection("NO")}
        >
          {outcomeLabel(outcomes, "NO")}
        </button>
      </div>
      <div className="confidence-row">
        <span>Confidence</span>
        <input
          type="range"
          min={50}
          max={100}
          value={confidence}
          disabled={disabled}
          onChange={(e) => setConfidence(Number(e.target.value))}
        />
        <strong style={{ width: 36, textAlign: "right" }}>{confidence}%</strong>
      </div>
      <HotTakeInput value={hotTake} onChange={setHotTake} disabled={disabled} />
      {error && <div className="error-text">{error}</div>}
      <button className="btn" onClick={handleSubmit} disabled={disabled || submitting}>
        {submitting ? "Submitting…" : initialDirection ? "Update vote" : "Cast vote"}
      </button>
    </div>
  );
}
