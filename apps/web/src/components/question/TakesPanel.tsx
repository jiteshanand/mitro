import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  initialsOf,
  outcomeLabel,
  type CommentDTO,
  type MyVote,
  type QuestionOutcomes,
  type VoteDirection,
} from "@mitro/shared";
import { api } from "../../lib/api.js";
import { useAuth } from "../../lib/AuthContext.js";
import { ReportModal } from "../ReportModal.js";
import { formatTimeAgo } from "../../lib/time.js";

interface TakesPanelProps {
  questionId: string;
  outcomes: QuestionOutcomes;
  myVote: MyVote | null;
  /** Off for private group questions — group content never goes to platform moderators. */
  allowReports: boolean;
  /** The group owner can delete anyone's comment on their group's questions. */
  canModerate: boolean;
  /** Upvotes add receipt points, so they lock once the question is resolved. */
  upvotesOpen: boolean;
  /** Bump to refetch, e.g. after the viewer's vote changed their hot take. */
  reloadKey: number;
  /** Picks behind takes are withheld by the API, so side filters have nothing to filter. */
  hiddenVotes?: boolean;
  /** Total takes count known from the question summary (used for guest count-only teaser). */
  initialCount?: number;
  onCountChange?: (count: number) => void;
  /** Opens the in-place login modal when a guest tries to join the debate. */
  onRequireLogin?: (trigger: string) => void;
}

type Filter = "all" | VoteDirection;

export function TakesPanel({
  questionId,
  outcomes,
  myVote,
  allowReports,
  canModerate,
  upvotesOpen,
  reloadKey,
  hiddenVotes = false,
  initialCount = 0,
  onCountChange,
  onRequireLogin,
}: TakesPanelProps) {
  const { user } = useAuth();
  const location = useLocation();
  const [comments, setComments] = useState<CommentDTO[]>([]);
  const [reportingCommentId, setReportingCommentId] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [draft, setDraft] = useState("");
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reported, setReported] = useState<Set<string>>(new Set());

  const load = () => {
    if (!user) return;
    api
      .getComments(questionId)
      .then((list) => {
        setComments(list);
        onCountChange?.(list.length);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load the debate"));
  };
  useEffect(load, [questionId, reloadKey, user?.id]);

  // Newest first, but the best-backed take for each side heads the clash.
  const ordered = useMemo(() => [...comments].reverse(), [comments]);
  const topFor = (d: VoteDirection) =>
    comments.filter((c) => c.hotTake?.direction === d).sort((a, b) => b.upvotes - a.upvotes || b.createdAt.localeCompare(a.createdAt))[0];
  const topYes = topFor("YES");
  const topNo = topFor("NO");
  const shown = filter === "all" ? ordered : ordered.filter((c) => c.hotTake?.direction === filter);
  const ab = outcomes.type === "AB" ? " is-ab" : "";

  if (!user) {
    const count = initialCount;
    return (
      <div className="takes">
        <div className="takes__gate" style={{ marginTop: 0 }}>
          <div>
            <strong>
              {count > 0
                ? `${count} hot ${count === 1 ? "take" : "takes"} — log in to join`
                : "No hot takes yet — log in to start the debate"}
            </strong>
            <p className="muted-text">
              Read everyone's reasoning, upvote the best calls, and put your own take on record.
            </p>
          </div>
          {onRequireLogin ? (
            <button type="button" className="btn" onClick={() => onRequireLogin("comment")}>
              Log in to join the debate
            </button>
          ) : (
            <Link to="/login" state={{ from: location }} className="btn">
              Log in to join the debate
            </Link>
          )}
        </div>
      </div>
    );
  }

  const post = async (e: FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    setPosting(true);
    setError(null);
    try {
      await api.postComment(questionId, draft.trim());
      setDraft("");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to post");
    } finally {
      setPosting(false);
    }
  };

  const upvote = async (c: CommentDTO) => {
    if (!user) return;
    const flip = (up: boolean, n: number) =>
      setComments((prev) => prev.map((x) => (x.id === c.id ? { ...x, myUpvoted: up, upvotes: n } : x)));
    flip(!c.myUpvoted, c.upvotes + (c.myUpvoted ? -1 : 1));
    try {
      const res = await api.toggleCommentUpvote(questionId, c.id);
      flip(res.myUpvoted, res.upvotes);
    } catch (err) {
      flip(c.myUpvoted, c.upvotes);
      setError(err instanceof Error ? err.message : "Couldn't upvote");
    }
  };

  const remove = async (id: string) => {
    try {
      await api.deleteComment(questionId, id);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete");
    }
  };

  const report = async (id: string) => {
    try {
      await api.submitReport("COMMENT", id, "Reported from discussion");
      setReported((prev) => new Set(prev).add(id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to report");
    }
  };

  return (
    <div className="takes">
      {user && topYes && topNo && (
        <div className={`takes__clash${ab}`}>
          {[topYes, topNo].map((c) => (
            <div key={c.id} className={`takes__case takes__case--${c.hotTake!.direction.toLowerCase()}`}>
              <div className="takes__case-head">
                <span>Case for {outcomeLabel(outcomes, c.hotTake!.direction)}</span>
                <span className="num">
                  {c.author.displayName} · {c.hotTake!.confidence}%
                </span>
              </div>
              <p>“{c.body}”</p>
            </div>
          ))}
        </div>
      )}

      {user && (
        <form onSubmit={post} className="takes__composer">
          <label htmlFor="takes-draft" className="sr-only">
            Drop your take
          </label>
          <textarea
            id="takes-draft"
            rows={3}
            maxLength={1000}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Drop your hot take, receipt, or reasoning…"
          />
          <div className="takes__composer-row">
            <span className="muted-text">
              Posting as <strong>{user.displayName}</strong>
              {myVote && (
                <>
                  {" "}
                  · Pick: {outcomeLabel(outcomes, myVote.direction)} ({myVote.confidence}%)
                  {hiddenVotes && ", only you see it"}
                </>
              )}
            </span>
            <button type="submit" className="takes__post" disabled={posting || !draft.trim()}>
              {posting ? "Posting…" : "Post take"}
            </button>
          </div>
        </form>
      )}
      {error && <p className="error-text">{error}</p>}

      <div className="takes__bar">
        <span className="muted-text">
          {shown.length} {shown.length === 1 ? "take" : "takes"}
        </span>
        {!hiddenVotes && (
          <div className="seg" role="group" aria-label="Filter takes by side">
            {(["all", "YES", "NO"] as const).map((f) => (
              <button key={f} type="button" className={filter === f ? "is-on" : ""} onClick={() => setFilter(f)}>
                {f === "all" ? "All" : outcomeLabel(outcomes, f)}
              </button>
            ))}
          </div>
        )}
      </div>

      {shown.length === 0 ? (
        <div className="takes__empty">
          <strong>No {filter === "all" ? "" : `${outcomeLabel(outcomes, filter)} `}takes yet</strong>
          <p className="muted-text">Be the first to put your reasoning on record.</p>
        </div>
      ) : (
        <ul className="takes__list">
          {shown.map((c) => {
            const mine = user?.id === c.author.id;
            const canDelete = Boolean(user) && (mine || user!.role === "ADMIN" || canModerate);
            return (
              <li key={c.id} className="take">
                <div className="take__top">
                  <span className="take__av" aria-hidden="true">
                    {initialsOf(c.author.displayName)}
                  </span>
                  <div className="take__who">
                  {c.author.profileVisible === false ? (
                    <span className="take__name">{c.author.displayName}</span>
                  ) : (
                    <Link to={`/u/${c.author.username ?? c.author.id}`} className="take__name">
                      {c.author.displayName}
                    </Link>
                  )}
                    <div className="take__meta">
                      {c.hotTake && (
                        <>
                          <span className={`take__side take__side--${c.hotTake.direction.toLowerCase()}${ab}`}>
                            Called {outcomeLabel(outcomes, c.hotTake.direction)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="num">{c.hotTake.confidence}% confidence</span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      <span>{formatTimeAgo(c.createdAt)}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`take__up num${c.myUpvoted ? " is-on" : ""}`}
                    aria-pressed={c.myUpvoted}
                    aria-label={`Upvote (${c.upvotes})`}
                    disabled={Boolean(user) && (mine || !upvotesOpen)}
                    title={
                      !user
                        ? "Log in to upvote"
                        : mine
                          ? "You can't upvote your own take"
                          : !upvotesOpen
                            ? "Upvotes lock once the question resolves"
                            : "Upvote"
                    }
                    onClick={() => (user ? upvote(c) : onRequireLogin?.("comment"))}
                  >
                    ▲ {c.upvotes}
                  </button>
                </div>
                <p className="take__body">{c.body}</p>
                <div className="take__tools">
                  {user && !mine && !reported.has(c.id) && (
                    <button type="button" onClick={() => setReportingCommentId(c.id)}>
                      Report
                    </button>
                  )}
                  {reported.has(c.id) && <span className="muted-text">Reported</span>}
                  {canDelete && (
                    <button type="button" onClick={() => remove(c.id)}>
                      Delete
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {reportingCommentId && (
        <ReportModal
          targetType="COMMENT"
          targetId={reportingCommentId}
          targetLabel="comment / hot take"
          onSubmitted={() => {
            setReported((prev) => new Set(prev).add(reportingCommentId));
          }}
          onClose={() => {
            setReportingCommentId(null);
          }}
        />
      )}
    </div>
  );
}
