import { initialsOf, type CircleChallengeDTO } from "@mitro/shared";
import { ShareMenu } from "./ShareMenu.js";
import { WhatsAppIcon } from "./ShareIcons.js";

const pts = (n: number) => `${n > 0 ? "+" : ""}${n} pts`;

function endsIn(iso: string): string {
  const mins = Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 60_000));
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  if (d > 0) return `${d}d ${h}h left`;
  if (h > 0) return `${h}h ${mins % 60}m left`;
  return `${mins}m left`;
}

function waHref(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/** Builds the aggregates-only public weekly standings share link & copy.
 * Separate from the circle join invite — forwarding it NEVER grants join access. */
export function buildStandingsShare(challenge: CircleChallengeDTO | null, groupId?: string) {
  const top = challenge?.standings.slice(0, 3) ?? [];
  const leadMargin = top.length >= 2 ? top[0].points - top[1].points : null;
  const url =
    groupId && challenge?.shareToken
      ? `${window.location.origin}/standings/${groupId}?sig=${encodeURIComponent(challenge.shareToken)}`
      : `${window.location.origin}/`;
  const closing = challenge?.closingThisWeek ?? 0;
  const summary =
    top.length > 0
      ? `Weekly circle standings on Mitro: ${challenge!.standings.length} players on the board${leadMargin !== null && leadMargin > 0 ? `, #1 leads by ${leadMargin} pts` : ""}${closing > 0 ? `, ${closing} calls left before Sunday IST` : ""}. Member names stay private inside the circle.`
      : `Weekly circle race is live on Mitro${closing > 0 ? ` (${closing} calls closing before Sunday IST)` : ""}. Member names stay private inside the circle.`;
  return { url, summary, whatsappText: `🏆 ${summary} 👇` };
}

const MEDALS = ["🥇", "🥈", "🥉"];

/** "Best predictor this week": points from circle questions resolved Monday–Sunday IST. */
export function CircleChallenge({
  challenge,
  groupId,
  meId,
  openCount = 0,
  closingSoonCount = 0,
  recentlyResolvedCount = 0,
  onSeeAll,
}: {
  challenge: CircleChallengeDTO;
  groupId?: string;
  meId?: string;
  openCount?: number;
  closingSoonCount?: number;
  recentlyResolvedCount?: number;
  onSeeAll: () => void;
}) {
  const top = challenge.standings.slice(0, 3);
  const me = challenge.standings.find((s) => s.userId === meId);
  const above = me && me.rank > 1 ? challenge.standings[me.rank - 2] : null;
  const gapToAbove = me && above ? Math.max(1, above.points - me.points) : null;
  const callsBehind = gapToAbove !== null ? Math.max(1, Math.ceil(gapToAbove / 15)) : null;
  const champ = challenge.lastWeek.champion;

  const share = buildStandingsShare(challenge, groupId);
  // Nudges are for existing members in the group chat — link directly to the circle so
  // they can vote immediately (still never carries an invite code; non-members stay gated).
  const nudgeUrl = groupId ? `${window.location.origin}/groups/${groupId}` : `${window.location.origin}/groups`;

  // Real, actionable WhatsApp nudges (zero voter identity or individual vote leakage,
  // and never carrying the join invite link).
  const nudges: { id: string; kind: "rank" | "soon" | "result" | "open"; label: string; waText: string }[] = [];
  if (me && callsBehind !== null) {
    const behindText = callsBehind === 1 ? "one call" : `${callsBehind} calls`;
    nudges.push({
      id: "rank",
      kind: "rank",
      label: `🔥 You're #${me.rank} — ${behindText} behind #${me.rank - 1} (${gapToAbove} pts)`,
      waText: `🔥 Tight race on our Mitro circle table this week — #${me.rank} is just ${behindText} behind #${me.rank - 1}! Open the circle to lock in your calls before Sunday IST:\n${nudgeUrl}`,
    });
  }
  if (closingSoonCount > 0) {
    nudges.push({
      id: "soon",
      kind: "soon",
      label: `⏰ ${closingSoonCount} ${closingSoonCount === 1 ? "call" : "calls"} closing within 6h`,
      waText: `⏰ Heads up! ${closingSoonCount} ${closingSoonCount === 1 ? "call" : "calls"} in our Mitro circle ${closingSoonCount === 1 ? "closes" : "close"} within 6 hours — open the circle and lock yours in before votes reveal!\n${nudgeUrl}`,
    });
  }
  if (recentlyResolvedCount > 0) {
    nudges.push({
      id: "result",
      kind: "result",
      label: `✓ ${recentlyResolvedCount} ${recentlyResolvedCount === 1 ? "result" : "results"} revealed in the last 24h`,
      waText: `✅ ${recentlyResolvedCount === 1 ? "A call just settled" : `${recentlyResolvedCount} calls just settled`} in our Mitro circle! Open the circle to see the result and updated weekly table:\n${nudgeUrl}`,
    });
  }
  if (nudges.length === 0 && openCount > 0) {
    nudges.push({
      id: "open",
      kind: "open",
      label: `📣 ${openCount} open ${openCount === 1 ? "call" : "calls"} waiting for the crew`,
      waText: `📣 ${openCount} open ${openCount === 1 ? "call is" : "calls are"} live in our Mitro circle! Open the circle to lock in your picks before Sunday IST:\n${nudgeUrl}`,
    });
  }

  return (
    <section className="card cweek" aria-labelledby="cweek-title">
      <div className="cweek__head">
        <div>
          <span className="cweek__kicker">Weekly challenge</span>
          <h2 id="cweek-title">Best predictor this week</h2>
        </div>
        <div className="cweek__head-right">
          <span className="cweek__clock num">{endsIn(challenge.weekEndsAt)}</span>
          <ShareMenu
            url={share.url}
            title="Weekly circle standings on Mitro"
            summary={share.summary}
            whatsappText={share.whatsappText}
            label="Share table"
            note="Shares an aggregates-only link — never reveals names or lets strangers join your circle."
            pill
          />
        </div>
      </div>

      {nudges.length > 0 && (
        <div className="cweek__nudges" aria-label="Circle nudges">
          {nudges.map((n) => (
            <div key={n.id} className={`cweek__nudge cweek__nudge--${n.kind}`}>
              <span>{n.label}</span>
              <a
                className="cweek__nudge-send"
                href={waHref(n.waText)}
                target="_blank"
                rel="noopener noreferrer"
              >
                <WhatsAppIcon size={13} /> Send nudge
              </a>
            </div>
          ))}
        </div>
      )}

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
        {me && (
          <a
            className="cweek__share-rank"
            href={waHref(
              `🏆 Weekly Mitro circle table is out — I'm #${me.rank} this week (${pts(me.points)})!\n${share.url}`,
            )}
            target="_blank"
            rel="noopener noreferrer"
          >
            <WhatsAppIcon size={13} /> Share my rank
          </a>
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
