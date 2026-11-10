import { useState } from "react";
import type { MyVote, VoteDirection } from "@predictor/shared";

interface InlineVoteControlProps {
  myVote: MyVote | null;
  onVote: (direction: VoteDirection, confidence: number) => Promise<void>;
}

const DEFAULT_CONFIDENCE = 70;

export function InlineVoteControl({ myVote, onVote }: InlineVoteControlProps) {
  const [open, setOpen] = useState(false);
  const [direction, setDirection] = useState<VoteDirection>("YES");
  const [confidence, setConfidence] = useState(DEFAULT_CONFIDENCE);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openFor = (dir: VoteDirection) => {
    setDirection(dir);
    setConfidence(myVote && myVote.direction === dir ? myVote.confidence : DEFAULT_CONFIDENCE);
    setError(null);
    setOpen(true);
  };

  const handleConfirm = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setSubmitting(true);
    setError(null);
    try {
      await onVote(direction, confidence);
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit vote.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setError(null);
    setOpen(false);
  };

  const stop = (e: React.MouseEvent) => e.stopPropagation();

  if (!open) {
    return (
      <div className="vote-pills" onClick={stop}>
        <button
          type="button"
          className={`vote-pill vote-pill--yes ${myVote?.direction === "YES" ? "is-voted" : ""}`}
          onClick={() => openFor("YES")}
        >
          Yes
          {myVote?.direction === "YES" && " ✓"}
        </button>
        <button
          type="button"
          className={`vote-pill vote-pill--no ${myVote?.direction === "NO" ? "is-voted" : ""}`}
          onClick={() => openFor("NO")}
        >
          No
          {myVote?.direction === "NO" && " ✓"}
        </button>
      </div>
    );
  }

  return (
    <div className="inline-vote inline-vote--open" onClick={stop}>
      <div className="inline-vote__directions">
        <button
          type="button"
          className={`direction-btn direction-btn--yes ${direction === "YES" ? "is-active" : ""}`}
          onClick={() => setDirection("YES")}
        >
          Yes
        </button>
        <button
          type="button"
          className={`direction-btn direction-btn--no ${direction === "NO" ? "is-active" : ""}`}
          onClick={() => setDirection("NO")}
        >
          No
        </button>
      </div>
      <div className="confidence-row">
        <input
          type="range"
          min={50}
          max={100}
          value={confidence}
          onChange={(e) => setConfidence(Number(e.target.value))}
        />
        <strong style={{ width: 36, textAlign: "right" }}>{confidence}%</strong>
      </div>
      {error && <div className="error-text">{error}</div>}
      <div className="inline-vote__actions">
        <button className="btn" onClick={handleConfirm} disabled={submitting}>
          {submitting ? "Saving…" : "Confirm"}
        </button>
        <button className="btn btn--ghost" onClick={handleCancel} disabled={submitting}>
          Cancel
        </button>
      </div>
    </div>
  );
}
