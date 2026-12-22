import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import type { PublicCircleStandingsDTO } from "@mitro/shared";
import { api } from "../lib/api.js";
import { useAuth } from "../lib/AuthContext.js";

function endsIn(iso: string): string {
  const mins = Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 60_000));
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  if (d > 0) return `${d}d ${h}h left`;
  if (h > 0) return `${h}h ${mins % 60}m left`;
  return `${mins}m left`;
}

/** Public aggregates-only weekly standings page. Never exposes circle name,
 * member names, individual scores, or an invite link — cannot be used to join. */
export function CircleStandingsSharePage() {
  const { groupId } = useParams<{ groupId: string }>();
  const [searchParams] = useSearchParams();
  const sig = searchParams.get("sig") ?? "";
  const { user } = useAuth();
  const [data, setData] = useState<PublicCircleStandingsDTO | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!groupId || !sig) {
      setError("This standings link is invalid or incomplete.");
      return;
    }
    api
      .getPublicCircleStandings(groupId, sig)
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : "This standings link is invalid or has expired."));
  }, [groupId, sig]);

  if (error) {
    return (
      <div className="card cjoin">
        <div className="cjoin__badge">🏆 Weekly standings</div>
        <h1>Standings link unavailable</h1>
        <p className="muted-text">{error}</p>
        <Link className="btn cjoin__cta" to="/">
          Explore Mitro
        </Link>
      </div>
    );
  }

  if (!data) return <p className="muted-text">Loading weekly standings…</p>;

  const headline =
    data.activePlayers > 0
      ? data.leadMargin !== null && data.leadMargin > 0
        ? `#1 leads by +${data.leadMargin} pts this week`
        : data.leadMargin === 0
          ? "Tied at the top this week"
          : "Weekly race is underway"
      : "This week's race is open";

  const fourthCount = data.closingThisWeek > 0 ? data.closingThisWeek : (data.openQuestions ?? 0);
  const fourthLabel = data.closingThisWeek > 0 ? "Closing before Sunday IST" : "Open calls live";

  return (
    <div className="card cstand-pub">
      <div className="cstand-pub__top">
        <span className="cjoin__badge">🏆 Private circle · Weekly race</span>
        <span className="cweek__clock num">{endsIn(data.weekEndsAt)}</span>
      </div>
      <h1>{headline}</h1>
      <p className="muted-text">
        {data.activePlayers > 0
          ? "Aggregates-only snapshot for a private circle on Mitro. Member names, individual scores, and questions stay inside the circle."
          : "No calls have settled yet this week — the first resolved call sets the board. Member names and questions stay private inside the circle."}
      </p>

      <div className="cstand-pub__grid">
        <div className="cstand-pub__stat">
          <span className="cstand-pub__num num">{data.activePlayers > 0 ? data.activePlayers : data.totalMembers}</span>
          <span className="cstand-pub__label">{data.activePlayers > 0 ? "Players on the board" : "Members in circle"}</span>
        </div>
        <div className="cstand-pub__stat">
          <span className="cstand-pub__num num">
            {data.leadMargin !== null ? (data.leadMargin === 0 ? "Tied" : `+${data.leadMargin} pts`) : "Open"}
          </span>
          <span className="cstand-pub__label">#1 lead margin</span>
        </div>
        <div className="cstand-pub__stat">
          <span className="cstand-pub__num num">{data.resolvedThisWeek}</span>
          <span className="cstand-pub__label">Calls settled this week</span>
        </div>
        <div className="cstand-pub__stat">
          <span className="cstand-pub__num num">{fourthCount}</span>
          <span className="cstand-pub__label">{fourthLabel}</span>
        </div>
      </div>

      <p className="cstand-pub__privacy">
        🔒 Forwarding this standings snapshot never grants access to the private circle. To join a circle, ask a member for an invite link.
      </p>

      <div className="cstand-pub__actions">
        <Link className="btn" to={user ? "/groups#create" : "/register"}>
          {user ? "Start your own circle" : "Start a circle on Mitro"}
        </Link>
        <Link className="btn btn--ghost" to="/">
          Explore public calls
        </Link>
      </div>
    </div>
  );
}
