import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { outcomeLabel, type CastVoteInput, type QuestionSummaryDTO, type VoteDirection } from "@mitro/shared";
import { closesInLabel } from "../../lib/time.js";
import { rememberPendingCall } from "../../lib/pendingCall.js";
import { SentimentGauge } from "./SentimentGauge.js";

const QUICK_CONFIDENCE = 75;
const FEEDBACK_MS = 950;

interface RapidFireDeckProps {
  questions: QuestionSummaryDTO[];
  loggedIn: boolean;
  weeklyCalls: number | null;
  weeklyTarget: number;
  onVote: (questionId: string, input: CastVoteInput) => Promise<void>;
}

/** One question at a time, a one-tap call at 75% confidence, then the next. */
export function RapidFireDeck({ questions, loggedIn, weeklyCalls, weeklyTarget, onVote }: RapidFireDeckProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const [index, setIndex] = useState(0);
  const [feedback, setFeedback] = useState<{ text: string; contrarian: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const total = questions.length;
  const card = total > 0 ? questions[index % total] : null;
  const next = () => {
    setFeedback(null);
    setIndex((i) => (i + 1) % Math.max(total, 1));
  };

  const pick = async (direction: VoteDirection) => {
    if (!card || busy) return;
    if (!loggedIn) {
      rememberPendingCall(card.id, direction, outcomeLabel(card, direction));
      return navigate("/login", { state: { from: { pathname: `/questions/${card.id}` } } });
    }
    const yes = Math.round(card.aggregate.yesWeightedPct);
    const share = direction === "YES" ? yes : 100 - yes;
    setBusy(true);
    try {
      await onVote(card.id, { direction, confidence: QUICK_CONFIDENCE });
      const contrarian = card.aggregate.totalVotes > 0 && share < 35;
      setFeedback({
        contrarian,
        text: contrarian
          ? `Bold contrarian call (${QUICK_CONFIDENCE}% conf). Only ${share}% agree`
          : `Locked in at ${QUICK_CONFIDENCE}% confidence, with ${share}% of the crowd`,
      });
      setTimeout(next, FEEDBACK_MS);
    } catch (err) {
      setFeedback({ contrarian: true, text: err instanceof Error ? err.message : "Couldn't save that call" });
    } finally {
      setBusy(false);
    }
  };

  const done = weeklyCalls ?? 0;
  const qualified = done >= weeklyTarget;
  const pct = Math.min(100, Math.round((done / weeklyTarget) * 100));

  return (
    <aside className="rapid">
      <div className="rapid__head">
        <div>
          <span className="rapid__kicker">Rapid-fire calls</span>
          <h2>Test your gut in 10 seconds</h2>
        </div>
        {total > 0 && (
          <span className="num rapid__pos">
            {(index % total) + 1} / {total}
          </span>
        )}
      </div>

      <div className="rapid__card">
        {card ? (
          <div className="rapid__in" key={card.id}>
            <div className="rapid__meta">
              <span>{card.category}</span>
              <span className="num">{closesInLabel(card.closesAt)}</span>
            </div>
            <Link to={`/questions/${card.id}`} className="rapid__title">
              <h3>{card.title}</h3>
            </Link>
            <div className="rapid__gauge">
              <SentimentGauge
                yesWeightedPct={card.aggregate.yesWeightedPct}
                outcomes={card}
                totalVotes={card.aggregate.totalVotes}
                size="sm"
              />
            </div>
            {feedback ? (
              <div className={`rapid__feedback${feedback.contrarian ? " is-bold" : ""}`}>{feedback.text}</div>
            ) : (
              <div className={`rapid__options${card.type === "AB" ? " is-ab" : ""}`}>
                {(["YES", "NO"] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    className={`ropt ropt--${d === "YES" ? "yes" : "no"}`}
                    onClick={() => pick(d)}
                    disabled={busy}
                  >
                    <span>{outcomeLabel(card, d)}</span>
                    <span className="num">
                      {d === "YES" ? Math.round(card.aggregate.yesWeightedPct) : 100 - Math.round(card.aggregate.yesWeightedPct)}%
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <p className="rapid__empty">You’ve called everything open. Check back soon, or ask the next one.</p>
        )}
      </div>

      <div className="rapid__controls">
        {card ? (
          <Link to={`/questions/${card.id}#discussion`}>Read context & takes →</Link>
        ) : (
          <Link to="/new">Ask a question →</Link>
        )}
        {total > 1 && (
          <button type="button" onClick={next}>
            Skip ⏭
          </button>
        )}
      </div>

      <div className="rapid__week">
        {loggedIn && weeklyCalls !== null ? (
          <>
            <div className="rapid__week-row">
              <span>
                {qualified
                  ? "Weekly rank unlocked"
                  : `Make ${weeklyTarget - done} more call${weeklyTarget - done === 1 ? "" : "s"} to rank this week`}
              </span>
              <span className="num">
                {Math.min(done, weeklyTarget)}/{weeklyTarget}
              </span>
            </div>
            <div className="rapid__bar">
              <div className={qualified ? "is-done" : ""} style={{ width: `${pct}%` }} />
            </div>
          </>
        ) : (
          <div className="rapid__week-row">
            <span>Log in to track your weekly calls</span>
          </div>
        )}
      </div>
    </aside>
  );
}
