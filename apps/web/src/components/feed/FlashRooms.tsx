import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  outcomeLabel,
  type CastVoteInput,
  type QuestionSummaryDTO,
  type QuestionUpdateEvent,
  type VoteDirection,
} from "@mitro/shared";
import { api, getAccessToken } from "../../lib/api.js";
import { trackEvent } from "../../lib/analytics.js";
import { getSocket } from "../../lib/socket.js";
import { rememberPendingCall } from "../../lib/pendingCall.js";
import { formatTimeIst } from "../../lib/time.js";
import { VoteTray } from "./VoteTray.js";

const AMBER_MS = 30 * 60_000;
const RED_MS = 10 * 60_000;
const FINAL_MS = 60_000;
const BUMP_MS = 900;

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

/** "1:54:07" for long rooms, "23:41" once under an hour. */
function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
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

/**
 * The room's split as votes land, from the question's socket room. `swing` and `newCalls`
 * are measured from when the card mounted, so they only ever describe real movement.
 */
function useLiveAggregate(q: QuestionSummaryDTO) {
  const [live, setLive] = useState<QuestionSummaryDTO["aggregate"]>(q.aggregate);
  const [bumped, setBumped] = useState(false);
  const start = useRef({ yes: q.aggregate.yesWeightedPct, total: q.aggregate.totalVotes });
  const bumpTimer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => setLive(q.aggregate), [q.aggregate]);

  useEffect(() => {
    const socket = getSocket();
    socket.emit("question:join", q.id, getAccessToken());
    const onUpdate = (payload: QuestionUpdateEvent) => {
      if (payload.questionId !== q.id) return;
      const { yesWeightedPct, totalVotes, splitHidden } = payload;
      setLive({ yesWeightedPct, totalVotes, splitHidden });
      setBumped(true);
      clearTimeout(bumpTimer.current);
      bumpTimer.current = setTimeout(() => setBumped(false), BUMP_MS);
    };
    socket.on("question:update", onUpdate);
    return () => {
      socket.emit("question:leave", q.id);
      socket.off("question:update", onUpdate);
      clearTimeout(bumpTimer.current);
    };
  }, [q.id]);

  return {
    live,
    bumped,
    newCalls: Math.max(0, live.totalVotes - start.current.total),
    swing: live.splitHidden ? 0 : Math.round(live.yesWeightedPct - start.current.yes),
  };
}

interface FlashRoomsProps {
  questions: QuestionSummaryDTO[];
  loggedIn: boolean;
  onVote: (id: string, input: CastVoteInput) => Promise<void>;
  heading?: string;
  sub?: string;
  newHref?: string;
  /** Shown when nothing is live; leave out to hide the whole strip instead. */
  empty?: string;
  limit?: number;
}

/** Live 1–3 hour questions as scoreboards: draining clock, moving split, one-tap call. */
export function FlashRooms({
  questions,
  loggedIn,
  onVote,
  heading = "Live now",
  sub,
  newHref = "/new?flash=1",
  empty,
  limit,
}: FlashRoomsProps) {
  if (questions.length === 0 && !empty) return null;
  const rooms = limit ? questions.slice(0, limit) : questions;
  const inRooms = rooms.reduce((n, q) => n + q.aggregate.totalVotes, 0);

  return (
    <section className="flash" aria-labelledby="flash-heading">
      <div className="home__head flash__head">
        <div className="flash__title">
          <span className="flash__dot" aria-hidden="true" />
          <h2 id="flash-heading">{heading}</h2>
          <span className="num">
            {sub ??
              (rooms.length > 0
                ? `${rooms.length} ${rooms.length === 1 ? "room" : "rooms"} · ${inRooms} ${inRooms === 1 ? "call" : "calls"} in`
                : "")}
          </span>
        </div>
        <Link to={loggedIn ? newHref : "/login"} className="flash__new">
          + New flash room
        </Link>
      </div>
      {rooms.length === 0 ? (
        <p className="flash__empty">{empty}</p>
      ) : (
        <div className="flash__grid">
          {rooms.map((q) => (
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
  const { live: agg, bumped, newCalls, swing: liveSwing } = useLiveAggregate(q);
  const [draft, setDraft] = useState<VoteDirection | null>(null);
  const [following, setFollowing] = useState(Boolean(q.isFollowing));
  const [shareNote, setShareNote] = useState<string | null>(null);
  const trackedView = useRef(false);

  useEffect(() => {
    if (trackedView.current) return;
    trackedView.current = true;
    trackEvent("flash_view", { questionId: q.id, meta: { flashMinutes: q.flashMinutes ?? 60 } });
  }, [q.id, q.flashMinutes]);

  const left = new Date(q.closesAt).getTime() - now;
  const open = left > 0;
  const urgency: "closed" | "final" | "red" | "amber" | "normal" = !open
    ? "closed"
    : left <= FINAL_MS
      ? "final"
      : left <= RED_MS
        ? "red"
        : left <= AMBER_MS
          ? "amber"
          : "normal";
  const windowMs = (q.flashMinutes ?? 60) * 60_000;
  const drain = open ? Math.max(0.02, Math.min(1, left / windowMs)) : 0;
  const hidden = Boolean(agg.splitHidden);
  const yes = Math.round(agg.yesWeightedPct);
  const noCallsYet = agg.totalVotes === 0;
  const pct = (d: VoteDirection) => (hidden || noCallsYet ? "–" : `${d === "YES" ? yes : 100 - yes}%`);
  const picked = draft ?? q.myVote?.direction ?? null;
  const href = `/questions/${q.id}`;
  const tag = q.groupName ? `🔒 ${q.groupName}` : q.league?.shortName ?? q.category;
  const calls5m = (q.flashPulse?.callsLast5m ?? 0) + newCalls;
  const totalSwing = (q.flashPulse?.swingSinceOpen ?? 0) + liveSwing;

  const badgeLabel =
    urgency === "closed"
      ? "Calls locked"
      : urgency === "final"
        ? "Final calls"
        : urgency === "red"
          ? "<10m · Closing"
          : urgency === "amber"
            ? "Closing soon"
            : "FLASH LIVE";

  const choose = (direction: VoteDirection) => {
    if (!loggedIn) {
      rememberPendingCall(q.id, direction, outcomeLabel(q, direction));
      return navigate("/login", { state: { from: { pathname: `/questions/${q.id}` } } });
    }
    setDraft(direction);
  };

  const handleToggleNotify = async () => {
    const next = !following;
    setFollowing(next);
    try {
      if (next) await api.followQuestion(q.id);
      else await api.unfollowQuestion(q.id);
    } catch {
      setFollowing(!next);
    }
  };

  const handleShareChallenge = async () => {
    const url = `${window.location.origin}/questions/${q.id}`;
    const text = q.groupName
      ? `⚡ Live flash in our circle — make your call before it locks!`
      : `⚡ Live flash on Mitro: "${q.title}" — ${agg.totalVotes} calls in, closes ${formatTimeIst(q.closesAt)}. Make your call:`;
    trackEvent("share_click", { questionId: q.id, meta: { channel: "flash_card", kind: "challenge" } });
    try {
      await navigator.clipboard.writeText(`${text} ${url}`);
      setShareNote("Link copied");
      setTimeout(() => setShareNote(null), 1800);
    } catch {
      window.open(`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`, "_blank", "noopener,noreferrer");
    }
  };

  return (
    <article
      className={`froom froom--${urgency}${q.type === "AB" ? " is-ab" : ""}${draft ? " is-voting" : ""}${urgency === "red" || urgency === "final" ? " is-urgent" : ""}${bumped ? " is-bumped" : ""}`}
    >
      <div className="froom__drain" aria-hidden="true">
        <span style={{ width: `${drain * 100}%` }} />
      </div>

      <div className="froom__top">
        <div className="froom__tag">
          <span className="froom__live">{badgeLabel}</span>
          <span className="froom__cat">{tag}</span>
        </div>
        <div className="froom__clock" role="timer" aria-label={open ? `${hms(left)} left` : "Closed"}>
          <strong className="num">{open ? clock(left) : "—"}</strong>
          <span>{open ? `Closes ${formatTimeIst(q.closesAt)}` : "locked"}</span>
        </div>
      </div>

      <Link to={href} className="froom__title">
        <h3>{q.title}</h3>
      </Link>

      <div className="froom__split">
        {hidden ? (
          <p className="froom__hidden">Votes stay hidden until the room locks. Make your call blind.</p>
        ) : noCallsYet ? (
          <p className="froom__hidden">No calls yet — make the first live call before the clock runs down.</p>
        ) : (
          <>
            <div className="froom__scores">
              <span className="is-yes">
                <strong className="num">{yes}%</strong> {outcomeLabel(q, "YES")}
              </span>
              <span className="is-no">
                {outcomeLabel(q, "NO")} <strong className="num">{100 - yes}%</strong>
              </span>
            </div>
            <div className="froom__bar" aria-hidden="true">
              <span className="is-yes" style={{ width: `${yes}%` }} />
              <span className="is-no" />
            </div>
          </>
        )}
        <div className="froom__pulse num">
          <span>
            {agg.totalVotes} {agg.totalVotes === 1 ? "call" : "calls"} in
            {calls5m > 0 && <b> · +{calls5m} in 5m</b>}
          </span>
          {totalSwing !== 0 && !hidden && (
            <span className={totalSwing > 0 ? "is-yes" : "is-no"}>
              {totalSwing > 0 ? "▲" : "▼"} {Math.abs(totalSwing)}% since open
            </span>
          )}
        </div>
      </div>

      {open ? (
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
                    {on ? <span aria-hidden="true">✓</span> : <i className="fopt__dot" aria-hidden="true" />}
                    <span>{outcomeLabel(q, d)}</span>
                  </span>
                  <span className="num">{pct(d)}</span>
                </button>
              );
            })}
          </div>
          {draft && (
            <VoteTray
              idPrefix={`flash-${q.id}`}
              direction={draft}
              yesWeightedPct={agg.yesWeightedPct}
              initialConfidence={q.myVote?.confidence ?? 80}
              initialHotTake={q.myVote?.hotTake ?? ""}
              isUpdate={Boolean(q.myVote)}
              confirmLabel={q.myVote ? undefined : "Lock flash call"}
              compact
              onCancel={() => setDraft(null)}
              onConfirm={async (input) => {
                const secsLeft = Math.max(0, Math.round((new Date(q.closesAt).getTime() - Date.now()) / 1000));
                await onVote(input);
                trackEvent("flash_call", { questionId: q.id, meta: { direction: input.direction, confidence: input.confidence } });
                trackEvent("time_to_close_at_call", { questionId: q.id, meta: { secondsLeft: secsLeft } });
                setDraft(null);
              }}
            />
          )}
          {q.myVote && !draft && (
            <div className="froom__post-call">
              <span className="froom__locked-pick">
                ✓ Locked: <strong>{outcomeLabel(q, q.myVote.direction)}</strong> ({q.myVote.confidence}%)
              </span>
              <div className="froom__post-actions">
                <button type="button" className="froom__mini-btn" onClick={handleShareChallenge}>
                  {shareNote ?? "Share challenge"}
                </button>
                <button type="button" className="froom__mini-btn" onClick={handleToggleNotify}>
                  {following ? "🔔 Result alert on" : "🔕 Notify result"}
                </button>
              </div>
            </div>
          )}
        </>
      ) : (
        <Link to={href} className="froom__closed">
          Calls locked{q.myVote ? ` · you called ${outcomeLabel(q, q.myVote.direction)}` : ""} · Resolving soon →
        </Link>
      )}
    </article>
  );
}
