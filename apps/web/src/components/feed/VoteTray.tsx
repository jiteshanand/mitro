import { useState } from "react";
import { crowdShareFor, forecastPoints, type CastVoteInput, type VoteDirection } from "@predictor/shared";

interface VoteTrayProps {
  direction: VoteDirection;
  yesWeightedPct: number;
  initialConfidence: number;
  initialHotTake: string;
  isUpdate: boolean;
  onConfirm: (input: CastVoteInput) => Promise<void>;
  onCancel: () => void;
  dark?: boolean;
  /** A one-line input instead of a textarea, for the spotlight. */
  compact?: boolean;
  idPrefix: string;
  confirmLabel?: string;
}

/** Confidence, the points at stake, an optional hot take, and confirm. */
export function VoteTray({
  direction,
  yesWeightedPct,
  initialConfidence,
  initialHotTake,
  isUpdate,
  onConfirm,
  onCancel,
  dark,
  compact,
  idPrefix,
  confirmLabel,
}: VoteTrayProps) {
  const [confidence, setConfidence] = useState(initialConfidence);
  const [hotTake, setHotTake] = useState(initialHotTake);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pts = forecastPoints({ confidence, crowdPct: crowdShareFor(direction, yesWeightedPct) });
  const fill = ((confidence - 50) / 50) * 100;

  const confirm = async () => {
    setSaving(true);
    setError(null);
    try {
      await onConfirm({ direction, confidence, hotTake: hotTake.trim() });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save your call");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={`vtray${dark ? " is-dark" : ""}${compact ? " is-compact" : ""}`}>
      <div className="vtray__conf">
        <label htmlFor={`${idPrefix}-conf`}>Confidence</label>
        {!compact && <span className="num vtray__conf-val">{confidence}%</span>}
      </div>
      <div className="vtray__slider-row">
        <input
          id={`${idPrefix}-conf`}
          type="range"
          min={50}
          max={100}
          step={1}
          value={confidence}
          onChange={(e) => setConfidence(Number(e.target.value))}
          className="calm-slider"
          style={{ "--fill": `${fill}%` } as React.CSSProperties}
        />
        {compact && <span className="num vtray__conf-val">{confidence}%</span>}
      </div>

      <div className="vtray__pts num">
        <span>
          Right: <strong className="is-good">+{pts.ifRight}</strong> · Wrong:{" "}
          <strong className="is-bad">{pts.ifWrong}</strong> pts
        </span>
        {pts.crowdMultiplier > 1.05 && <span className="vtray__mult">{pts.crowdMultiplier}× beat-the-crowd</span>}
      </div>

      {compact ? (
        <input
          type="text"
          className="vtray__take-input"
          value={hotTake}
          maxLength={280}
          onChange={(e) => setHotTake(e.target.value)}
          placeholder="Drop a quick hot take (optional, posted to the debate)…"
        />
      ) : (
        <div>
          <label htmlFor={`${idPrefix}-take`} className="vtray__take-label">
            🔥 Hot take <span>(optional)</span>
          </label>
          <textarea
            id={`${idPrefix}-take`}
            rows={2}
            maxLength={280}
            value={hotTake}
            onChange={(e) => setHotTake(e.target.value)}
            placeholder="Share why you're making this call…"
          />
          <p className="vtray__hint">Posted in the discussion with your pick</p>
        </div>
      )}

      {error && <p className="error-text">{error}</p>}

      <div className={`vtray__actions${compact ? " is-row" : ""}`}>
        <button type="button" className="vtray__confirm" onClick={confirm} disabled={saving}>
          {saving ? "Saving…" : (confirmLabel ?? (isUpdate ? "Confirm update" : "Confirm"))}
        </button>
        <button type="button" className="vtray__cancel" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
      </div>
    </div>
  );
}
