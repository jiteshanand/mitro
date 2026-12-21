import { useEffect, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import type { CircleChallengeDTO, GroupSummaryDTO, QuestionSummaryDTO } from "@mitro/shared";
import { api } from "../lib/api.js";
import { useAuth } from "../lib/AuthContext.js";
import { closesInLabel } from "../lib/time.js";
import { isLiveFlashRoom } from "./feed/FlashRooms.js";
import { CircleInviteSheet } from "./CircleInvite.js";
import { ShareIcon } from "./ShareIcons.js";

const SHOWN = 3;
const DAY_MS = 86_400_000;

export interface CircleSnapshot {
  challenge: CircleChallengeDTO | null;
  questions: QuestionSummaryDTO[];
}

/** The week's race and open questions for the circles home shows, plus a way to fold a vote back in. */
export function useCircleSnapshots(groups: GroupSummaryDTO[] | null) {
  const [snaps, setSnaps] = useState<Record<string, CircleSnapshot>>({});
  const ids = (groups ?? []).slice(0, SHOWN).map((g) => g.id).join(",");

  useEffect(() => {
    let cancelled = false;
    for (const id of ids ? ids.split(",") : []) {
      Promise.all([api.getCircleChallenge(id).catch(() => null), api.getGroupQuestions(id).catch(() => [])]).then(
        ([challenge, questions]) => !cancelled && setSnaps((prev) => ({ ...prev, [id]: { challenge, questions } })),
      );
    }
    return () => {
      cancelled = true;
    };
  }, [ids]);

  const patchQuestion = (id: string, change: Partial<QuestionSummaryDTO>) =>
    setSnaps((prev) =>
      Object.fromEntries(
        Object.entries(prev).map(([gid, snap]) => [
          gid,
          { ...snap, questions: snap.questions.map((q) => (q.id === id ? { ...q, ...change } : q)) },
        ]),
      ),
    );

  return { snaps, patchQuestion };
}

function endsIn(iso: string): string {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return "Week closed";
  return ms >= DAY_MS ? `Ends in ${Math.floor(ms / DAY_MS)}d` : `Ends in ${Math.max(1, Math.round(ms / 3_600_000))}h`;
}

/** Each circle keeps the same header colour everywhere it's drawn. */
function circleHue(name: string): number {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

/** Home's circle band: the week's race and the call waiting on you, per circle. */
export function HomeCircles({ groups, snaps }: { groups: GroupSummaryDTO[] | null; snaps: Record<string, CircleSnapshot> }) {
  const { user } = useAuth();
  const [inviting, setInviting] = useState<GroupSummaryDTO | null>(null);
  const shown = (groups ?? []).slice(0, SHOWN);

  if (!user || (groups && groups.length === 0)) return <CirclesPitch loggedIn={Boolean(user)} />;
  if (!groups) return null;

  return (
    <section className="hcircles" aria-labelledby="circles-heading">
      <div className="home__head">
        <div>
          <h2 id="circles-heading">Your circles</h2>
          <span>Private calls with your people. Votes stay hidden until close.</span>
        </div>
        <Link to="/groups" className="home__link">
          {groups.length > SHOWN ? `All ${groups.length} circles →` : "+ New circle"}
        </Link>
      </div>
      <div className="hcircles__grid">
        {shown.map((g) => (
          <CircleCard key={g.id} group={g} snap={snaps[g.id]} meId={user.id} onInvite={() => setInviting(g)} />
        ))}
        <Link to="/groups" className="hcircle hcircle--new">
          <span className="hcircle__plus" aria-hidden="true">
            +
          </span>
          <strong>Start a circle</strong>
          <span>Office, college gang, family. Invite them on WhatsApp, Instagram, X or LinkedIn.</span>
        </Link>
      </div>
      {inviting && <CircleInviteSheet group={inviting} justCreated={false} onClose={() => setInviting(null)} />}
    </section>
  );
}

function CircleCard({
  group: g,
  snap,
  meId,
  onInvite,
}: {
  group: GroupSummaryDTO;
  snap?: CircleSnapshot;
  meId: string;
  onInvite: () => void;
}) {
  const open = (snap?.questions ?? []).filter((q) => q.status === "OPEN" && new Date(q.closesAt).getTime() > Date.now());
  const waiting = open.filter((q) => !q.myVote).sort((a, b) => new Date(a.closesAt).getTime() - new Date(b.closesAt).getTime());
  const liveFlash = open.find((q) => isLiveFlashRoom(q));
  const closingSoon = waiting.find((q) => new Date(q.closesAt).getTime() - Date.now() <= 6 * 3600_000);
  const recentResult = (snap?.questions ?? []).find(
    (q) => q.status === "RESOLVED" && q.resolvedAt && Date.now() - new Date(q.resolvedAt).getTime() <= 24 * 3600_000,
  );
  const nextUp = waiting.find((q) => isLiveFlashRoom(q)) ?? waiting[0];
  const hiddenVotes = open.some((q) => q.hiddenVotes);

  const standings = snap?.challenge?.standings ?? [];
  const top = standings.slice(0, 3);
  const maxPts = Math.max(1, ...top.map((s) => s.points));
  const me = standings.find((s) => s.userId === meId);
  const above = me && me.rank > 1 ? standings[me.rank - 2] : null;
  const callsBehind = me && above ? Math.max(1, Math.ceil(Math.max(1, above.points - me.points) / 15)) : null;
  const leader = standings[0];
  const race = !snap?.challenge
    ? null
    : !leader
    ? "No points yet this week. First correct call takes the lead."
    : me?.rank === 1
    ? standings[1]
      ? `You lead by ${me.points - standings[1].points} pts`
      : "You lead this week"
    : me && callsBehind !== null
    ? `You're #${me.rank} · ${callsBehind === 1 ? "one call" : `${callsBehind} calls`} behind #${me.rank - 1}`
    : `${leader.displayName} leads this week`;

  return (
    <article className="hcircle" style={{ "--circle-hue": circleHue(g.name) } as CSSProperties}>
      <Link to={`/groups/${g.id}`} className="hcircle__band">
        <span className="hcircle__kicker">
          <span>🔒 Private · {g.memberCount} {g.memberCount === 1 ? "member" : "members"}</span>
          {liveFlash ? (
            <span className="hcircle__badge is-live">⚡ Flash live</span>
          ) : closingSoon ? (
            <span className="hcircle__badge is-live">⏰ Closing soon</span>
          ) : recentResult ? (
            <span className="hcircle__badge">✓ Result revealed</span>
          ) : (
            hiddenVotes && <span className="hcircle__badge">Hidden votes</span>
          )}
        </span>
        <span className="hcircle__name-row">
          <span className="hcircle__name">{g.name}</span>
          <span className="hcircle__faces" aria-hidden="true">
            {g.memberInitials.slice(0, 4).map((ini, i) => (
              <span key={`${ini}-${i}`}>{ini}</span>
            ))}
          </span>
        </span>
      </Link>

      <div className="hcircle__body">
        {snap ? (
          <>
            <div className="hcircle__race">
              <div className="hcircle__race-head">
                <strong>{race}</strong>
                {snap.challenge && <span className="num">{endsIn(snap.challenge.weekEndsAt)}</span>}
              </div>
              {top.length > 0 && (
                <ol>
                  {top.map((s) => {
                    const mine = s.userId === meId;
                    return (
                      <li key={s.userId} className={mine ? "is-me" : s.rank === 1 ? "is-top" : ""}>
                        <span className="num">{s.rank}</span>
                        <span className="hcircle__who">{mine ? "You" : s.displayName}</span>
                        <span className="hcircle__track">
                          <span style={{ width: `${(Math.max(0, s.points) / maxPts) * 100}%` }} />
                        </span>
                        <span className="num">{s.points}</span>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>

            {nextUp ? (
              <Link to={`/questions/${nextUp.id}`} className="hcircle__next">
                <span className="hcircle__next-kicker">
                  {isLiveFlashRoom(nextUp)
                    ? "⚡ Flash call · waiting on you"
                    : waiting.length > 1
                    ? `${waiting.length} calls waiting on you`
                    : "Waiting on your call"}
                </span>
                <span className="hcircle__next-title">{nextUp.title}</span>
                <span className="hcircle__next-go">
                  Make your call → <span className="num">{closesInLabel(nextUp.closesAt)}</span>
                </span>
              </Link>
            ) : (
              <Link to={`/new?groupId=${g.id}`} className="hcircle__next is-done">
                <span className="hcircle__next-title">
                  {open.length > 0 ? `You've called all ${open.length} open.` : "Nothing open right now."} Ask the circle the next one →
                </span>
              </Link>
            )}
          </>
        ) : (
          <div className="hcircle__loading" aria-hidden="true" />
        )}

        <div className="hcircle__actions">
          <button type="button" className="btn" onClick={onInvite}>
            <ShareIcon /> Invite
          </button>
          <Link to={`/groups/${g.id}`} className="btn btn--ghost">
            Open circle
          </Link>
        </div>
      </div>
    </article>
  );
}

const SAMPLE_RACE = [
  { name: "Ananya", pts: 52 },
  { name: "You", pts: 47, me: true },
  { name: "Rohan", pts: 24 },
];

function CirclesPitch({ loggedIn }: { loggedIn: boolean }) {
  return (
    <section className="hpitch" aria-labelledby="circles-pitch-heading">
      <div>
        <span className="hpitch__kicker">🔒 Circles</span>
        <h2 id="circles-pitch-heading">Predict with your people.</h2>
        <p>
          Make a private circle for the office, the college gang or family. Everyone calls it blind, votes reveal at close,
          and the weekly table settles who actually knows.
        </p>
        <div className="hpitch__cta">
          <Link
            to={loggedIn ? "/groups" : "/register"}
            state={loggedIn ? undefined : { from: { pathname: "/groups" } }}
            className="btn"
          >
            {loggedIn ? "Start a circle" : "Sign up free to start one"}
          </Link>
          <span>Invite on WhatsApp, Instagram, X or LinkedIn</span>
        </div>
      </div>
      <div className="hpitch__demo" aria-hidden="true">
        <div className="hpitch__demo-head">
          <strong>Office League · this week</strong>
          <span className="num">Ends in 3d</span>
        </div>
        <ol>
          {SAMPLE_RACE.map((m, i) => (
            <li key={m.name} className={m.me ? "is-me" : ""}>
              <span className="num">{i + 1}</span>
              <span>{m.name}</span>
              <span className="hpitch__track">
                <span style={{ width: `${(m.pts / SAMPLE_RACE[0].pts) * 100}%` }} />
              </span>
              <span className="num">{m.pts}</span>
            </li>
          ))}
        </ol>
        <div className="hpitch__q">
          <strong>Will the Friday release cross ₹20 Cr on day one?</strong>
          <span>4 of 6 have called · votes hidden until close</span>
        </div>
      </div>
    </section>
  );
}
