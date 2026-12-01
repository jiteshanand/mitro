import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { outcomeLabel, type CastVoteInput, type QuestionSummaryDTO, type VoteDirection } from "@predictor/shared";
import { VoteTray } from "./VoteTray.js";

/** The current time, re-read every second while mounted. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

function hms(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map((n) => String(n).padStart(2, "0")).join(":");
}

export const isLiveFlashRoom = (q: QuestionSummaryDTO, now = Date.now()) =>
  q.flashMinutes !== null && q.status === "OPEN" && new Date(q.closesAt).getTime() > now;

/** "⚡ 00:42:13 left", or "Closed" once the clock runs out. */
export function FlashCountdown({ closesAt }: { closesAt: string }) {
  const left = new Date(closesAt).getTime() - useNow();
  return (
    <span className={`flash-clock num${left <= 0 ? " is-closed" : ""}`} role="timer" aria-label={left > 0 ? `${hms(left)} left` : "Closed"}>
      <span aria-hidden="true">⚡</span> {left > 0 ? `${hms(left)} left` : "Closed"}
    </span>
  );
}

interface FlashRoomsProps {
  questions: QuestionSummaryDTO[];
  loggedIn: boolean;
  onVote: (id: string, input: CastVoteInput) => Promise<void>;
}

/** Live 1–3 hour questions with a ticking clock and an inline quick call. */
export function FlashRooms({ questions, loggedIn, onVote }: FlashRoomsProps) {
  return (
    <section className="flash" aria-labelledby="flash-heading">
      <div className="home__head">
        <div className="flash__title">
          <span className="flash__live">
            <span className="flash__dot" aria-hidden="true" /> Live flash rooms
          </span>
          <h2 id="flash-heading">1–3 hour live-moment calls</h2>
          <span>Powerplays, opening days and breaking news</span>
        </div>
        <Link to={loggedIn ? "/new?flash=1" : "/login"} className="flash__new">
          + New flash room
        </Link>
      </div>
      {questions.length === 0 ? (
        <p className="flash__empty">No rooms live right now. Start one for the match or launch you're watching.</p>
      ) : (
        <div className="flash__grid">
          {questions.map((q) => (
            <FlashRoomCard key={q.id} question={q} loggedIn={loggedIn} onVote={(input) => onVote(q.id, input)} />
          ))}
        </div>
      )}
    </section>
  );
}

function FlashRoomCard({
  question: q,
  loggedIn,
  onVote,
}: {
  question: QuestionSummaryDTO;
  loggedIn: boolean;
  onVote: (input: CastVoteInput) => Promise<void>;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const now = useNow();
  const [draft, setDraft] = useState<VoteDirection | null>(null);
  const live = new Date(q.closesAt).getTime() > now;
  const yes = Math.round(q.aggregate.yesWeightedPct);
  const share = (d: VoteDirection) => (q.aggregate.splitHidden ? "–" : `${d === "YES" ? yes : 100 - yes}%`);
  const picked = draft ?? q.myVote?.direction ?? null;
  const href = `/questions/${q.id}`;

  const choose = (direction: VoteDirection) => {
    if (!loggedIn) return navigate("/login", { state: { from: location } });
    setDraft(direction);
  };

  return (
    <article className={`froom${q.type === "AB" ? " is-ab" : ""}${draft ? " is-voting" : ""}`}>
      <div className="froom__meta">
        <span className="froom__cat">{q.groupName ? `🔒 ${q.groupName}` : q.category}</span>
        <span aria-hidden="true">·</span>
        <span className="num">{q.aggregate.totalVotes} in room</span>
        <FlashCountdown closesAt={q.closesAt} />
      </div>

      <Link to={href} className="froom__title">
        <h3>{q.title}</h3>
      </Link>

      <div className="froom__split">
        <div className="froom__split-labels num">
          <span className="is-yes">
            {outcomeLabel(q, "YES")} {share("YES")}
          </span>
          <span className="is-no">
            {outcomeLabel(q, "NO")} {share("NO")}
          </span>
        </div>
        {!q.aggregate.splitHidden && (
          <div className="froom__bar" aria-hidden="true">
            <span className="is-yes" style={{ width: `${yes}%` }} />
            <span className="is-no" style={{ width: `${100 - yes}%` }} />
          </div>
        )}
      </div>

      {live ? (
        <>
          <div className="fcard__options froom__options">
            {(["YES", "NO"] as const).map((d) => {
              const on = picked === d;
              return (
                <button
                  key={d}
                  type="button"
                  className={`fopt fopt--${d === "YES" ? "yes" : "no"}${on ? " is-on" : ""}`}
                  aria-pressed={on}
                  onClick={() => choose(d)}
                >
                  <span className="fopt__label">
                    {on && <span aria-hidden="true">✓</span>}
                    <span>{outcomeLabel(q, d)}</span>
                  </span>
                  <span className="num">{share(d)}</span>
                </button>
              );
            })}
          </div>
          {draft && (
            <VoteTray
              idPrefix={`flash-${q.id}`}
              direction={draft}
              yesWeightedPct={q.aggregate.yesWeightedPct}
              initialConfidence={q.myVote?.confidence ?? 80}
              initialHotTake={q.myVote?.hotTake ?? ""}
              isUpdate={Boolean(q.myVote)}
              confirmLabel={q.myVote ? undefined : "Lock flash call"}
              compact
              onCancel={() => setDraft(null)}
              onConfirm={async (input) => {
                await onVote(input);
                setDraft(null);
              }}
            />
          )}
        </>
      ) : (
        <Link to={href} className="froom__closed">
          Room closed{q.myVote ? ` · you called ${outcomeLabel(q, q.myVote.direction)}` : ""}. See the result →
        </Link>
      )}
    </article>
  );
}
