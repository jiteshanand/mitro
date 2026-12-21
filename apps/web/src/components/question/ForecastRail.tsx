import { useEffect, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  crowdShareFor,
  forecastPoints,
  outcomeLabel,
  HIDDEN_SPLIT_MIN_VOTES,
  type CastVoteInput,
  type QuestionDetailDTO,
  type VoteDirection,
} from "@mitro/shared";
import { consumePendingCall, rememberPendingCall } from "../../lib/pendingCall.js";

const PRESETS = [60, 75, 90, 100];

interface ForecastFormProps {
  question: QuestionDetailDTO;
  onVote: (input: CastVoteInput) => Promise<void>;
}

/** Pick a side, set confidence, see what's at stake, add an optional hot take. */
export function ForecastForm({ question: q, onVote }: ForecastFormProps) {
  const mine = q.myVote;
  const [direction, setDirection] = useState<VoteDirection | null>(() => mine?.direction ?? consumePendingCall(q.id));
  const [confidence, setConfidence] = useState(mine?.confidence ?? 75);
  const [hotTake, setHotTake] = useState(mine?.hotTake ?? "");
  const [showTake, setShowTake] = useState(Boolean(mine?.hotTake));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setDirection(mine?.direction ?? consumePendingCall(q.id));
    setConfidence(mine?.confidence ?? 75);
    setHotTake(mine?.hotTake ?? "");
    setShowTake(Boolean(mine?.hotTake));
  }, [q.id, mine?.direction, mine?.confidence, mine?.hotTake]);

  const ab = q.type === "AB";
  const labelA = outcomeLabel(q, "YES");
  const labelB = outcomeLabel(q, "NO");
  const stacked = labelA.length > 14 || labelB.length > 14;

  // Staying on your side keeps the crowd share you locked in; a switch is scored against today's crowd.
  const crowdPct =
    direction === null
      ? 50
      : mine && mine.direction === direction && q.myCrowdPct !== null
        ? q.myCrowdPct
        : crowdShareFor(direction, othersYesPct(q));
  const pts = forecastPoints({ confidence, crowdPct });
  const splitHidden = Boolean(q.aggregate.splitHidden);
  const projectedYes = direction && !splitHidden ? projectYes(q, direction, confidence) : null;
  const fill = ((confidence - 50) / 50) * 100;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!direction) {
      setError(`Pick ${labelA} or ${labelB} first.`);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onVote({ direction, confidence, hotTake: hotTake.trim() });
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2200);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save your forecast");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="frail__form">
      <div className="frail__head">
        <h2>Your forecast</h2>
        {mine && (
          <span className="num frail__saved">
            Saved · {outcomeLabel(q, mine.direction)} {mine.confidence}%
          </span>
        )}
      </div>

      <div role="radiogroup" aria-label="Choose your prediction" className={`frail__sides${stacked ? " is-stacked" : ""}${ab ? " is-ab" : ""}`}>
        {(["YES", "NO"] as const).map((d) => (
          <button
            key={d}
            type="button"
            role="radio"
            aria-checked={direction === d}
            className={`frail__side frail__side--${d.toLowerCase()}${direction === d ? " is-on" : ""}`}
            onClick={() => setDirection(d)}
          >
            {direction === d && <span aria-hidden="true">✓</span>}
            <span>{outcomeLabel(q, d)}</span>
          </button>
        ))}
      </div>

      <div className="frail__conf">
        <label htmlFor="frail-conf">Confidence level</label>
        <span className="num">{confidence}%</span>
      </div>
      <input
        id="frail-conf"
        type="range"
        min={50}
        max={100}
        step={1}
        value={confidence}
        onChange={(e) => setConfidence(Number(e.target.value))}
        className="calm-slider"
        style={{ "--fill": `${fill}%` } as CSSProperties}
      />
      <div className="frail__presets">
        {PRESETS.map((p) => (
          <button key={p} type="button" className={`num${confidence === p ? " is-on" : ""}`} onClick={() => setConfidence(p)}>
            {p}%
          </button>
        ))}
      </div>

      <div className="frail__take">
        {showTake ? (
          <>
            <div className="frail__take-head">
              <label htmlFor="frail-take">🔥 Hot take (optional)</label>
              {!hotTake && (
                <button type="button" onClick={() => setShowTake(false)}>
                  Hide
                </button>
              )}
            </div>
            <textarea
              id="frail-take"
              rows={2}
              maxLength={280}
              value={hotTake}
              onChange={(e) => setHotTake(e.target.value)}
              placeholder="Why are you leaning this way? Posted to the debate."
            />
          </>
        ) : (
          <button type="button" className="frail__take-open" onClick={() => setShowTake(true)}>
            + Add reasoning or hot take (optional)
          </button>
        )}
      </div>

      <div className="frail__stakes">
        <div className="frail__stakes-head">
          <span>Mitro stakes (no money)</span>
          {direction && pts.crowdMultiplier > 1.05 ? (
            <span className="frail__mult num">{pts.crowdMultiplier}× beat-the-crowd</span>
          ) : (
            <span className="num frail__mult-quiet">1.0× consensus</span>
          )}
        </div>
        <div className="frail__stakes-grid">
          <div>
            <span>{direction ? `If it's ${outcomeLabel(q, direction)} (you're right)` : "If you're right"}</span>
            <strong className="num is-good">+{pts.ifRight} pts</strong>
          </div>
          <div>
            <span>{direction ? `If it's ${outcomeLabel(q, direction === "YES" ? "NO" : "YES")} (you're wrong)` : "If you're wrong"}</span>
            <strong className="num is-bad">{pts.ifWrong} pts</strong>
          </div>
        </div>
        {projectedYes !== null && (
          <p className="frail__proj">
            Moves the crowd to about{" "}
            <strong className="num">
              {projectedYes}% {labelA}
            </strong>{" "}
            / {100 - projectedYes}% {labelB}.
          </p>
        )}
        {splitHidden && (
          <p className="frail__proj">
            Estimate against an even crowd. The real split stays hidden until {HIDDEN_SPLIT_MIN_VOTES} people call, and your points
            use it.
          </p>
        )}
      </div>

      {error && <p className="error-text">{error}</p>}
      <button type="submit" className="frail__submit" disabled={saving}>
        {saving ? "Saving…" : saved ? "Saved ✓" : mine ? "Update forecast" : "Submit forecast"}
      </button>
    </form>
  );
}

/** For logged-out visitors: the two sides and a CTA that opens the login modal right on the question. */
export function ForecastGuest({
  question: q,
  onRequireLogin,
}: {
  question: QuestionDetailDTO;
  onRequireLogin?: (trigger: string) => void;
}) {
  const location = useLocation();
  const yes = Math.round(q.aggregate.yesWeightedPct);
  return (
    <div className="frail__form">
      <div className="frail__head">
        <h2>Your forecast</h2>
      </div>
      <div className={`frail__sides${q.type === "AB" ? " is-ab" : ""}`}>
        {(["YES", "NO"] as const).map((d) =>
          onRequireLogin ? (
            <button
              key={d}
              type="button"
              className={`frail__side frail__side--${d.toLowerCase()}`}
              onClick={() => {
                rememberPendingCall(q.id, d, outcomeLabel(q, d));
                onRequireLogin("vote");
              }}
            >
              <span>{outcomeLabel(q, d)}</span>
              <span className="num frail__side-pct">{q.aggregate.splitHidden ? "–" : `${d === "YES" ? yes : 100 - yes}%`}</span>
            </button>
          ) : (
            <Link
              key={d}
              to="/login"
              state={{ from: location }}
              className={`frail__side frail__side--${d.toLowerCase()}`}
              onClick={() => rememberPendingCall(q.id, d, outcomeLabel(q, d))}
            >
              <span>{outcomeLabel(q, d)}</span>
              <span className="num frail__side-pct">{q.aggregate.splitHidden ? "–" : `${d === "YES" ? yes : 100 - yes}%`}</span>
            </Link>
          ),
        )}
      </div>
      <p className="frail__guest">Pick your side, set your confidence, and put your call on record.</p>
      {onRequireLogin ? (
        <button type="button" className="frail__submit" onClick={() => onRequireLogin("cta")}>
          Log in to lock your call
        </button>
      ) : (
        <Link to="/login" state={{ from: location }} className="frail__submit">
          Log in to lock your call
        </Link>
      )}
    </div>
  );
}

interface ForecastResultProps {
  question: QuestionDetailDTO;
  /** "Who called it" summary is shown only for logged-in/circle viewers. */
  showWhoCalledIt?: boolean;
  children?: ReactNode;
}

/** After resolution: the outcome, the evidence, and the viewer's points. */
export function ForecastResult({ question: q, showWhoCalledIt = false, children }: ForecastResultProps) {
  const won = q.myVote && q.resolution ? q.myVote.direction === q.resolution : null;
  return (
    <div className="frail__form">
      <div className="frail__head">
        <h2>Final outcome</h2>
        {q.resolvedAt && <span className="num frail__saved">{new Date(q.resolvedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</span>}
      </div>
      {q.resolution && (
        <span className={`frail__outcome frail__outcome--${q.resolution.toLowerCase()}${q.type === "AB" ? " is-ab" : ""}`}>
          ✓ Resolved: {outcomeLabel(q, q.resolution)}
        </span>
      )}
      {q.status === "RESOLVED" && (
        <p className="muted-text" style={{ margin: 0, fontSize: 12 }}>
          {!q.groupId || q.resolvedByAdmin ? "Resolved by Mitro moderator" : "Resolved by circle owner"}
        </p>
      )}
      {q.status === "DISPUTED" && <p className="frail__note">Under review: a member disputed this outcome.</p>}
      <p className="frail__note">
        {q.resolutionNote || "Resolved against the question's published resolution rule and source policy."}
      </p>
      {(() => {
        const criteriaUrl = q.resolutionCriteria.match(/https?:\/\/[^\s)<>]+/)?.[0]?.replace(/[.,;!?]+$/, "");
        const href = q.resolutionSourceUrl || criteriaUrl;
        if (href) {
          return (
            <a className="frail__source" href={href} target="_blank" rel="noreferrer">
              {q.resolutionSourceUrl ? "View resolution source ↗" : "View official source policy ↗"}
            </a>
          );
        }
        return q.status === "RESOLVED" ? (
          <p className="muted-text" style={{ margin: 0, fontSize: 12 }}>
            No external evidence URL recorded for this resolution.
          </p>
        ) : null;
      })()}
      {showWhoCalledIt && q.outcome && q.outcome.totalCount > 0 && (
        <div className="frail__who">
          <span className="frail__who-label">Who called it</span>
          <strong className="num">
            {Math.round((q.outcome.correctCount / q.outcome.totalCount) * 100)}% got it right
          </strong>
          <span className="muted-text num">
            {q.outcome.correctCount} of {q.outcome.totalCount} {q.outcome.totalCount === 1 ? "caller" : "callers"}
          </span>
        </div>
      )}
      {q.myVote && (
        <div className={`frail__mine${won ? " is-won" : " is-lost"}`}>
          <span>
            You called {outcomeLabel(q, q.myVote.direction)} at {q.myVote.confidence}%
          </span>
          {q.myPoints !== null && (
            <strong className="num">
              {q.myPoints >= 0 ? "+" : ""}
              {q.myPoints} pts
            </strong>
          )}
        </div>
      )}
      {children}
    </div>
  );
}

/** Everyone else's confidence-weighted Yes share, approximated by backing the viewer's vote out of the aggregate. */
function othersYesPct(q: QuestionDetailDTO): number {
  const n = q.aggregate.totalVotes;
  const mine = q.myVote;
  if (q.aggregate.splitHidden) return 50;
  if (!mine || n <= 1) return mine ? 50 : q.aggregate.yesWeightedPct;
  const myYes = mine.direction === "YES" ? mine.confidence : 100 - mine.confidence;
  return Math.min(100, Math.max(0, (q.aggregate.yesWeightedPct * n - myYes) / (n - 1)));
}

function projectYes(q: QuestionDetailDTO, direction: VoteDirection, confidence: number): number {
  const others = q.aggregate.totalVotes - (q.myVote ? 1 : 0);
  const myYes = direction === "YES" ? confidence : 100 - confidence;
  if (others <= 0) return Math.round(myYes);
  return Math.round((othersYesPct(q) * others + myYes) / (others + 1));
}
