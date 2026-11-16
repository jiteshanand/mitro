import { useState } from "react";
import { outcomeLabel, type CastVoteInput, type MyVote, type QuestionOutcomes, type VoteDirection } from "@predictor/shared";
import { HotTakeInput } from "./HotTakeInput.js";

interface InlineVoteControlProps {
  myVote: MyVote | null;
  outcomes: QuestionOutcomes;
  onVote: (input: CastVoteInput) => Promise<void>;
}

const DEFAULT_CONFIDENCE = 70;

export function InlineVoteControl({ myVote, outcomes, onVote }: InlineVoteControlProps) {
  const [open, setOpen] = useState(false);
  const ab = outcomes.type === "AB" ? " is-ab" : "";
  const [direction, setDirection] = useState<VoteDirection>("YES");
  const [confidence, setConfidence] = useState(DEFAULT_CONFIDENCE);
  const [hotTake, setHotTake] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openFor = (dir: VoteDirection) => {
    setDirection(dir);
    setConfidence(myVote && myVote.direction === dir ? myVote.confidence : DEFAULT_CONFIDENCE);
    setHotTake(myVote?.hotTake ?? "");
    setError(null);
    setOpen(true);
  };

  const handleConfirm = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setSubmitting(true);
    setError(null);
    try {
      await onVote({ direction, confidence, hotTake: hotTake.trim() });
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
      <div onClick={stop}>
        <div className="vote-pills">
          <button
            type="button"
            className={`vote-pill vote-pill--yes${ab} ${myVote?.direction === "YES" ? "is-voted" : ""}`}
            onClick={() => openFor("YES")}
          >
            {outcomeLabel(outcomes, "YES")}
            {myVote?.direction === "YES" && " ✓"}
          </button>
          <button
            type="button"
            className={`vote-pill vote-pill--no${ab} ${myVote?.direction === "NO" ? "is-voted" : ""}`}
            onClick={() => openFor("NO")}
          >
            {outcomeLabel(outcomes, "NO")}
            {myVote?.direction === "NO" && " ✓"}
          </button>
        </div>
        {myVote?.hotTake && (
          <p className="my-hot-take" title="Your hot take">
            🔥 “{myVote.hotTake}”
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="inline-vote inline-vote--open" onClick={stop}>
      <div className="inline-vote__directions">
        <button
          type="button"
          className={`direction-btn direction-btn--yes${ab} ${direction === "YES" ? "is-active" : ""}`}
          onClick={() => setDirection("YES")}
        >
          {outcomeLabel(outcomes, "YES")}
        </button>
        <button
          type="button"
          className={`direction-btn direction-btn--no${ab} ${direction === "NO" ? "is-active" : ""}`}
          onClick={() => setDirection("NO")}
        >
          {outcomeLabel(outcomes, "NO")}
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
      <HotTakeInput value={hotTake} onChange={setHotTake} />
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
