import { useState } from "react";
import type { VoteDirection } from "@predictor/shared";

interface VoteWidgetProps {
  initialDirection?: VoteDirection | null;
  initialConfidence?: number;
  disabled?: boolean;
  onSubmit: (direction: VoteDirection, confidence: number) => Promise<void>;
}

export function VoteWidget({ initialDirection = null, initialConfidence = 60, disabled, onSubmit }: VoteWidgetProps) {
  const [direction, setDirection] = useState<VoteDirection | null>(initialDirection);
  const [confidence, setConfidence] = useState(initialConfidence);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async () => {
    if (!direction) {
      setError("Choose Yes or No first.");
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await onSubmit(direction, confidence);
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
          className={`direction-btn direction-btn--yes ${direction === "YES" ? "is-active" : ""}`}
          disabled={disabled}
          onClick={() => setDirection("YES")}
        >
          Yes
        </button>
        <button
          type="button"
          className={`direction-btn direction-btn--no ${direction === "NO" ? "is-active" : ""}`}
          disabled={disabled}
          onClick={() => setDirection("NO")}
        >
          No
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
      {error && <div className="error-text">{error}</div>}
      <button className="btn" onClick={handleSubmit} disabled={disabled || submitting}>
        {submitting ? "Submitting…" : initialDirection ? "Update vote" : "Cast vote"}
      </button>
    </div>
  );
}
