import { initialsOf, type CircleChallengeDTO } from "@predictor/shared";

const pts = (n: number) => `${n > 0 ? "+" : ""}${n} pts`;

function endsIn(iso: string): string {
  const mins = Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 60_000));
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  if (d > 0) return `${d}d ${h}h left`;
  if (h > 0) return `${h}h ${mins % 60}m left`;
  return `${mins}m left`;
}

const MEDALS = ["🥇", "🥈", "🥉"];

/** "Best predictor this week": points from circle questions resolved Monday–Sunday IST. */
export function CircleChallenge({
  challenge,
  meId,
  onSeeAll,
}: {
  challenge: CircleChallengeDTO;
  meId?: string;
  onSeeAll: () => void;
}) {
  const top = challenge.standings.slice(0, 3);
  const me = challenge.standings.find((s) => s.userId === meId);
  const champ = challenge.lastWeek.champion;

  return (
    <section className="card cweek" aria-labelledby="cweek-title">
      <div className="cweek__head">
        <div>
          <span className="cweek__kicker">Weekly challenge</span>
          <h2 id="cweek-title">Best predictor this week</h2>
        </div>
        <span className="cweek__clock num">{endsIn(challenge.weekEndsAt)}</span>
      </div>

      {top.length === 0 ? (
        <p className="cweek__empty">
          Nobody's scored yet this week.{" "}
          {challenge.closingThisWeek > 0
            ? `${challenge.closingThisWeek} question${challenge.closingThisWeek === 1 ? " closes" : "s close"} before Sunday. Get your calls in.`
            : "Ask a question that settles before Sunday to get the race going."}
        </p>
      ) : (
        <ol className="cweek__podium">
          {top.map((s, i) => (
            <li key={s.userId} className={s.userId === meId ? "is-me" : ""}>
              <span className="cweek__medal" aria-hidden="true">
                {MEDALS[i]}
              </span>
              <span className="cstand__avatar" aria-hidden="true">
                {initialsOf(s.displayName)}
              </span>
              <span className="cweek__name">{s.userId === meId ? "You" : s.displayName}</span>
              <span className={`cweek__pts num${s.points < 0 ? " is-neg" : ""}`}>{pts(s.points)}</span>
            </li>
          ))}
        </ol>
      )}

      <div className="cweek__foot">
        {me && me.rank > 3 && (
          <span>
            You're <strong className="num">#{me.rank}</strong> with {pts(me.points)}
          </span>
        )}
        {top.length > 0 && challenge.closingThisWeek > 0 && (
          <span>
            <strong className="num">{challenge.closingThisWeek}</strong> still to settle this week
          </span>
        )}
        {champ && (
          <span>
            Last week's champion: <strong>👑 {champ.userId === meId ? "You" : champ.displayName}</strong> ({pts(champ.points)})
          </span>
        )}
        {challenge.standings.length > 3 && (
          <button type="button" className="cweek__all" onClick={onSeeAll}>
            Full table →
          </button>
        )}
      </div>
    </section>
  );
}
