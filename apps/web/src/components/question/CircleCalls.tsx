import { useEffect, useState } from "react";
import { initialsOf, outcomeLabel, type CircleCallDTO, type QuestionDetailDTO } from "@predictor/shared";
import { api } from "../../lib/api.js";
import { useAuth } from "../../lib/AuthContext.js";

/** Circle questions: everyone's pick once voting is over, or a note on when they'll show. */
export function CircleCalls({ question: q }: { question: QuestionDetailDTO }) {
  const { user } = useAuth();
  const [calls, setCalls] = useState<CircleCallDTO[] | null>(null);
  const votingOver = q.status !== "OPEN" || new Date(q.closesAt).getTime() <= Date.now();
  const canList = votingOver && !q.hiddenVotes;

  useEffect(() => {
    if (!canList) return;
    api
      .getCircleCalls(q.id)
      .then(setCalls)
      .catch(() => setCalls([]));
  }, [q.id, canList]);

  if (!q.groupId) return null;

  if (!canList) {
    if (!q.hiddenVotes) return null;
    return (
      <section className="card ccalls ccalls--locked">
        <h3>Who called what</h3>
        <p>
          {q.revealVotesAtClose
            ? `🔒 Sealed until voting closes. Then everyone's pick and confidence is revealed here.`
            : "🔒 Secret votes: picks stay private, even after this resolves."}
        </p>
        <p className="ccalls__count num">
          {q.aggregate.totalVotes} {q.aggregate.totalVotes === 1 ? "member has" : "members have"} called
        </p>
      </section>
    );
  }

  if (calls === null || calls.length === 0) return null;
  const sides = (["YES", "NO"] as const).map((d) => ({ d, list: calls.filter((c) => c.direction === d) }));

  return (
    <section className="card ccalls">
      <h3>{q.votesRevealed ? "The reveal: who called what" : "Who called what"}</h3>
      <div className="ccalls__sides">
        {sides.map(({ d, list }) => (
          <div key={d} className={`ccalls__side ccalls__side--${d.toLowerCase()}`}>
            <h4>
              {outcomeLabel(q, d)} <span className="num">{list.length}</span>
            </h4>
            {list.length === 0 ? (
              <p className="muted-text">Nobody</p>
            ) : (
              <ul>
                {list.map((c) => (
                  <li key={c.userId} className={c.userId === user?.id ? "is-me" : ""}>
                    <span className="cstand__avatar" aria-hidden="true">
                      {initialsOf(c.displayName)}
                    </span>
                    <span className="ccalls__name">{c.userId === user?.id ? "You" : c.displayName}</span>
                    <span className="ccalls__conf num">{c.confidence}%</span>
                    {c.correct !== null && <span className={`ccalls__mark${c.correct ? " is-right" : ""}`}>{c.correct ? "✓" : "✗"}</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
