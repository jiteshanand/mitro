import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import {
  consensusSummary,
  outcomeLabel,
  type AggregateSnapshotDTO,
  type QuestionDetailDTO,
  type CastVoteInput,
} from "@predictor/shared";
import { api, getAccessToken } from "../lib/api.js";
import { getSocket } from "../lib/socket.js";
import { useAuth } from "../lib/AuthContext.js";
import { TrendChart } from "../components/TrendChart.js";
import { VoteWidget } from "../components/VoteWidget.js";
import { OutcomeRows } from "../components/OutcomeRows.js";
import { StarRating } from "../components/StarRating.js";
import { CategoryTag } from "../components/CategoryTag.js";
import { FollowButton } from "../components/FollowButton.js";
import { ShareButton } from "../components/ShareButton.js";
import { SharePredictionButton } from "../components/SharePredictionButton.js";
import { CalledItBanner } from "../components/CalledItBanner.js";
import { ChallengeButton } from "../components/ChallengeButton.js";
import { CommentsSection } from "../components/CommentsSection.js";
import { QuestionHistory } from "../components/QuestionHistory.js";
import { QuestionForm, type QuestionFormValues } from "../components/QuestionForm.js";
import { QuestionHero } from "../components/QuestionHero.js";
import { CriteriaList } from "../components/CriteriaList.js";
import { RelatedQuestions } from "../components/RelatedQuestions.js";

const EDITABLE_STATUSES = new Set(["PENDING", "OPEN", "CLOSED"]);
const WITHDRAWABLE_STATUSES = new Set(["PENDING", "OPEN", "CLOSED"]);
const DISPUTE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const REPORT_REASONS = ["Spam", "Misinformation", "Abuse or harassment", "Duplicate", "Other"];

export function QuestionDetailPage() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const { user } = useAuth();
  const [question, setQuestion] = useState<QuestionDetailDTO | null>(null);
  const [snapshots, setSnapshots] = useState<AggregateSnapshotDTO[]>([]);
  const [commentsVersion, setCommentsVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0]);
  const [reportNote, setReportNote] = useState("");
  const [reportSent, setReportSent] = useState(false);
  const [disputing, setDisputing] = useState(false);
  const [disputeReason, setDisputeReason] = useState("");
  const [resolveSourceUrl, setResolveSourceUrl] = useState("");
  const [resolveNote, setResolveNote] = useState("");
  const [range, setRange] = useState<"1h" | "24h" | "7d" | "all">("all");
  const [imageNote, setImageNote] = useState<string | null>(null);
  const [tab, setTab] = useState<"about" | "discussion" | "history">(location.hash === "#discussion" ? "discussion" : "about");

  const load = useCallback(async () => {
    if (!id) return;
    const detail = await api.getQuestion(id);
    setQuestion(detail);
  }, [id]);

  useEffect(() => {
    load().catch((err) => setError(err instanceof Error ? err.message : "Failed to load question"));
  }, [load]);

  useEffect(() => {
    if (!id) return;
    // Defaults to "all" so a question's trend is visible even if its last vote
    // was more than a day ago — a 24h-only window was hiding real history.
    api.getHistory(id, range).then(setSnapshots).catch(() => {});
  }, [id, range]);

  useEffect(() => {
    // React Router doesn't auto-scroll to a URL hash, so the feed's comment-count
    // link (/questions/:id#discussion) needs a manual nudge once content has rendered.
    if (location.hash === "#discussion" && question) {
      setTab("discussion");
      document.getElementById("discussion")?.scrollIntoView({ behavior: "smooth" });
    }
  }, [location.hash, question]);

  // Joined only once the question has loaded, so the access token sent along
  // has already been refreshed by that request if it had expired.
  const questionLoaded = question !== null;
  useEffect(() => {
    if (!id || !questionLoaded) return;
    const socket = getSocket();
    socket.emit("question:join", id, getAccessToken());

    const onUpdate = (payload: { questionId: string; yesWeightedPct: number; totalVotes: number; snapshot: AggregateSnapshotDTO }) => {
      if (payload.questionId !== id) return;
      setQuestion((prev) => (prev ? { ...prev, aggregate: { yesWeightedPct: payload.yesWeightedPct, totalVotes: payload.totalVotes } } : prev));
      setSnapshots((prev) => [...prev, payload.snapshot]);
    };
    const onResolved = (payload: { questionId: string; resolution: "YES" | "NO"; resolvedAt: string }) => {
      if (payload.questionId !== id) return;
      setQuestion((prev) => (prev ? { ...prev, status: "RESOLVED", resolution: payload.resolution, resolvedAt: payload.resolvedAt } : prev));
      // Pull the full detail too, so the "x% got it right" outcome is filled in.
      api.getQuestion(id).then(setQuestion).catch(() => {});
    };

    socket.on("question:update", onUpdate);
    socket.on("question:resolved", onResolved);
    return () => {
      socket.emit("question:leave", id);
      socket.off("question:update", onUpdate);
      socket.off("question:resolved", onResolved);
    };
  }, [id, questionLoaded]);

  const handleVote = async (input: CastVoteInput) => {
    if (!id) return;
    await api.castVote(id, input);
    const refreshed = await api.getQuestion(id);
    setQuestion(refreshed);
    setCommentsVersion((v) => v + 1);
  };

  const handleResolve = async (resolution: "YES" | "NO") => {
    if (!id) return;
    await api.resolveQuestion(id, resolution, resolveSourceUrl.trim() || undefined, resolveNote.trim() || undefined);
    setResolveSourceUrl("");
    setResolveNote("");
    await load();
  };

  const handleResolveOwn = async (resolution: "YES" | "NO") => {
    if (!id) return;
    await api.resolveOwnQuestion(id, resolution, resolveSourceUrl.trim() || undefined, resolveNote.trim() || undefined);
    setResolveSourceUrl("");
    setResolveNote("");
    await load();
  };

  const handleReportSubmit = async () => {
    if (!id) return;
    const reason = reportReason === "Other" ? reportNote.trim() || "Other" : `${reportReason}${reportNote.trim() ? `: ${reportNote.trim()}` : ""}`;
    await api.submitReport("QUESTION", id, reason);
    setReporting(false);
    setReportNote("");
    setReportSent(true);
  };

  const handleDisputeSubmit = async () => {
    if (!id || !disputeReason.trim()) return;
    await api.disputeQuestion(id, disputeReason.trim());
    setDisputing(false);
    setDisputeReason("");
    await load();
  };

  const handleRate = async (rating: number) => {
    if (!id) return;
    const { quality } = await api.rateQuestion(id, rating);
    setQuestion((prev) => (prev ? { ...prev, quality, myRating: rating } : prev));
  };

  const handleUpdate = async (values: QuestionFormValues) => {
    if (!id || !question) return;
    const locked = question.aggregate.totalVotes > 0;
    const wordingLocked = locked && user?.role !== "ADMIN";
    const updated = await api.updateQuestion(id, {
      ...(wordingLocked ? {} : { title: values.title, description: values.description }),
      category: values.category,
      // Locked fields are disabled in the form (see lockCriteriaAndClose below) — omit
      // them entirely rather than resubmit the pre-filled values, since the API treats
      // their mere presence in the request as an attempt to change them.
      ...(locked ? {} : { resolutionCriteria: values.resolutionCriteria, closesAt: new Date(values.closesAt).toISOString() }),
    });
    setQuestion(updated);
    setEditing(false);
  };

  const handleWithdraw = async () => {
    if (!id) return;
    if (!window.confirm("Withdraw this question? It will be removed from the feed and can't be reopened.")) return;
    try {
      await api.withdrawQuestion(id);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : "Could not withdraw this question.");
      return;
    }
    await load();
  };

  if (error) return <p className="error-text">{error}</p>;
  if (!question) return <p>Loading…</p>;

  // Logged-out visitors (whether they clicked a home-page card or opened a
  // shared link) only ever see what a card already shows — title, category,
  // consensus, vote count, closing date. Discussion, who asked it, and
  // resolution evidence stay behind a sign-up/login wall, consistent
  // regardless of how they arrived here.
  const backLink = (
    <Link to="/" className="qpage__back">
      ← Back to Home
    </Link>
  );

  if (!user) {
    return (
      <div className="qpage">
        {backLink}
        <QuestionHero question={question} />
        {question.status === "OPEN" && (
          <div className="card qvote">
            <h3>Your vote</h3>
            <OutcomeRows outcomes={question} yesWeightedPct={question.aggregate.yesWeightedPct} to="/login" />
          </div>
        )}
        <div className="card" style={{ background: "var(--page)", textAlign: "center" }}>
          <p style={{ marginTop: 0 }}>
            <strong>Log in or sign up</strong> to see who asked this, join the discussion, and cast your vote.
          </p>
          <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
            <Link className="btn" to="/login" state={{ from: location }}>
              Log in
            </Link>
            <Link className="btn btn--ghost" to="/register" state={{ from: location }}>
              Sign up
            </Link>
          </div>
        </div>
        {!question.groupId && <RelatedQuestions questionId={question.id} category={question.category} />}
      </div>
    );
  }

  const canVote = Boolean(user) && question.status === "OPEN";
  const resolvableStatus = question.status === "OPEN" || question.status === "CLOSED";
  const isAuthor = Boolean(user) && user!.id === question.author.id;
  const canResolve = user?.role === "ADMIN" && !question.groupId && resolvableStatus;
  const canSelfResolve = Boolean(question.groupId) && (isAuthor || question.viewerIsGroupOwner) && resolvableStatus;
  const isOwnerOrAdmin = isAuthor || user?.role === "ADMIN";
  const canEdit = isOwnerOrAdmin && EDITABLE_STATUSES.has(question.status);
  const voidHint =
    question.type === "AB" ? (
      <p className="muted-text" style={{ marginBottom: 0 }}>
        Neither option happened (e.g. a draw or abandoned match)? Use <strong>Withdraw</strong> at the top instead
        — it voids every prediction, so nobody's rating changes.
      </p>
    ) : null;
  const canWithdraw = (isOwnerOrAdmin || question.viewerIsGroupOwner) && WITHDRAWABLE_STATUSES.has(question.status);
  const wasEdited = new Date(question.updatedAt).getTime() - new Date(question.createdAt).getTime() > 2000;

  const handleImage = async (action: "regenerate" | "remove") => {
    try {
      if (action === "regenerate") {
        await api.regenerateQuestionImage(question.id);
        setImageNote("New image queued. It usually takes a few minutes; refresh to see it.");
      } else {
        await api.removeQuestionImage(question.id);
        setQuestion({ ...question, imageUrl: null });
        setImageNote("Image removed. The category photo shows instead.");
      }
    } catch (err) {
      setImageNote(err instanceof Error ? err.message : "Could not update the image.");
    }
  };

  const shareable = !question.groupId || Boolean(question.groupInviteCode);
  const menuItems = [
    canEdit && { label: "Edit question", onClick: () => setEditing(true) },
    canWithdraw && { label: "Withdraw", onClick: handleWithdraw },
    !reportSent && !question.groupId && { label: "⚑ Report", onClick: () => setReporting((v) => !v) },
    user.role === "ADMIN" && { label: "New image", onClick: () => handleImage("regenerate") },
    user.role === "ADMIN" && question.imageUrl && { label: "Remove image", onClick: () => handleImage("remove") },
  ].filter((item): item is { label: string; onClick: () => void } => Boolean(item));

  const heroActions = (
    <>
      <FollowButton key={question.id} questionId={question.id} isFollowing={question.isFollowing} />
      {shareable && (
        <ShareButton
          questionId={question.id}
          title={question.title}
          summary={`${consensusSummary(question, question.aggregate.yesWeightedPct)} · ${question.aggregate.totalVotes} votes`}
          groupInvite={
            question.groupId && question.groupInviteCode
              ? { inviteCode: question.groupInviteCode, groupName: question.groupName ?? "the group" }
              : null
          }
        />
      )}
      {menuItems.length > 0 && (
        <details className="qmenu">
          <summary aria-label="More actions">⋯</summary>
          <div className="qmenu__list">
            {menuItems.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={(e) => {
                  (e.currentTarget.closest("details") as HTMLDetailsElement).open = false;
                  item.onClick();
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
        </details>
      )}
    </>
  );

  return (
    <div className="qpage">
      {backLink}
      <QuestionHero
        question={question}
        description={question.description}
        edited={wasEdited}
        actions={editing ? undefined : heroActions}
      />
      {(imageNote || reportSent) && (
        <p className="muted-text qpage__note">{reportSent ? "Report sent. Thanks for flagging it." : imageNote}</p>
      )}

      {(reporting || editing) && (
        <div className="card">
        {reporting && (
          <div className="card" style={{ marginTop: 0, background: "var(--page)" }}>
            <label>
              Reason
              <select value={reportReason} onChange={(e) => setReportReason(e.target.value)}>
                {REPORT_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
            <textarea
              placeholder="Optional details"
              value={reportNote}
              onChange={(e) => setReportNote(e.target.value)}
              style={{ width: "100%", marginTop: 8 }}
            />
            <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
              <button className="btn" onClick={handleReportSubmit}>
                Submit report
              </button>
              <button className="btn btn--ghost" onClick={() => setReporting(false)}>
                Cancel
              </button>
            </div>
          </div>
        )}

        {editing && (
          <QuestionForm
            initial={{
              title: question.title,
              description: question.description,
              resolutionCriteria: question.resolutionCriteria,
              category: question.category,
              closesAtIso: question.closesAt,
            }}
            lockCriteriaAndClose={question.aggregate.totalVotes > 0}
            lockTitleAndDescription={question.aggregate.totalVotes > 0 && user?.role !== "ADMIN"}
            submitLabel="Save changes"
            submittingLabel="Saving…"
            onSubmit={handleUpdate}
            onCancel={() => setEditing(false)}
          />
        )}
        </div>
      )}

      {question.status === "RESOLVED" && question.resolution && question.myVote && (
        <CalledItBanner
          questionId={question.id}
          title={question.title}
          myVote={question.myVote}
          outcomes={question}
          resolution={question.resolution}
          outcome={question.outcome}
          score={question.myScore}
          shareable={!question.groupId}
        />
      )}

      {question.status === "RESOLVED" && (
        <div className="card">
          <strong>Resolved: {question.resolution && outcomeLabel(question, question.resolution)}</strong>
          {question.resolutionNote && <p style={{ color: "var(--text-secondary)" }}>{question.resolutionNote}</p>}
          {question.resolutionSourceUrl && (
            <p>
              <a href={question.resolutionSourceUrl} target="_blank" rel="noreferrer">
                Source
              </a>
            </p>
          )}
          {user &&
            question.resolvedAt &&
            Date.now() - new Date(question.resolvedAt).getTime() <= DISPUTE_WINDOW_MS &&
            !disputing && (
              <button className="btn btn--ghost" onClick={() => setDisputing(true)}>
                Dispute this resolution
              </button>
            )}
          {disputing && (
            <div style={{ marginTop: 8 }}>
              <textarea
                placeholder="Why do you think this resolution is wrong?"
                value={disputeReason}
                onChange={(e) => setDisputeReason(e.target.value)}
                style={{ width: "100%" }}
              />
              <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                <button className="btn" onClick={handleDisputeSubmit}>
                  Submit dispute
                </button>
                <button className="btn btn--ghost" onClick={() => setDisputing(false)}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {question.status === "DISPUTED" && (
        <div className="card">
          <strong>Under review — a member disputed this resolution.</strong>
          <p className="muted-text">An admin will review the evidence and either confirm or change the outcome.</p>
        </div>
      )}
      {question.status === "REJECTED" && question.rejectionReason && (
        <div className="card">
          <strong>Rejected:</strong> <span className="muted-text">{question.rejectionReason}</span>
        </div>
      )}
      {question.status === "WITHDRAWN" && (
        <div className="card">
          <strong>This question was withdrawn and is no longer open for voting.</strong>
        </div>
      )}

      {canVote && (
        <div className="card qvote">
          <div className="question-card__row" style={{ marginTop: 0 }}>
            <h3 style={{ margin: 0 }}>Your vote</h3>
            {question.myVote && !question.groupId && (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <ChallengeButton questionId={question.id} title={question.title} myVote={question.myVote} outcomes={question} />
                <SharePredictionButton
                  questionId={question.id}
                  title={question.title}
                  direction={question.myVote.direction}
                  confidence={question.myVote.confidence}
                  resolution={question.resolution}
                  outcomes={question}
                />
              </div>
            )}
          </div>
          <VoteWidget
            outcomes={question}
            initialDirection={question.myVote?.direction ?? null}
            initialConfidence={question.myVote?.confidence ?? 60}
            initialHotTake={question.myVote?.hotTake}
            onSubmit={handleVote}
          />
        </div>
      )}
      {!canVote && question.myVote && !question.groupId && (question.status === "RESOLVED" || question.status === "CLOSED") && (
        <div className="card">
          <div className="question-card__row" style={{ marginTop: 0 }}>
            <h3 style={{ margin: 0 }}>Your prediction</h3>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <ChallengeButton questionId={question.id} title={question.title} myVote={question.myVote} outcomes={question} />
              <SharePredictionButton
                questionId={question.id}
                title={question.title}
                direction={question.myVote.direction}
                confidence={question.myVote.confidence}
                resolution={question.resolution}
                outcomes={question}
              />
            </div>
          </div>
          <p className="muted-text" style={{ marginTop: -4 }}>
            You predicted <strong>{outcomeLabel(question, question.myVote.direction)}</strong> at {question.myVote.confidence}% confidence.
          </p>
        </div>
      )}
      {canSelfResolve && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Resolve this question</h3>
          <p className="muted-text" style={{ marginTop: -8, marginBottom: 12 }}>
            Group questions resolve directly — no admin review needed. You must provide a source URL or a note
            explaining the evidence, so anyone looking back can see why it was decided this way.
          </p>
          <label>
            Source URL
            <input
              type="url"
              placeholder="https://…"
              value={resolveSourceUrl}
              onChange={(e) => setResolveSourceUrl(e.target.value)}
              style={{ width: "100%" }}
            />
          </label>
          <label style={{ display: "block", marginTop: 8 }}>
            Note {!resolveSourceUrl.trim() && "(required if no source URL)"}
            <textarea
              placeholder="Evidence or context for this resolution"
              value={resolveNote}
              onChange={(e) => setResolveNote(e.target.value)}
              style={{ width: "100%" }}
            />
          </label>
          <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
            <button
              className="btn"
              onClick={() => handleResolveOwn("YES")}
              disabled={!resolveSourceUrl.trim() && !resolveNote.trim()}
            >
              Resolve: {outcomeLabel(question, "YES")}
            </button>
            <button
              className="btn btn--ghost"
              onClick={() => handleResolveOwn("NO")}
              disabled={!resolveSourceUrl.trim() && !resolveNote.trim()}
            >
              Resolve: {outcomeLabel(question, "NO")}
            </button>
          </div>
          {voidHint}
        </div>
      )}

      {canResolve && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Admin: resolve this question</h3>
          <p className="muted-text" style={{ marginTop: -8, marginBottom: 12 }}>
            A source URL or a note is required — every resolution needs recorded evidence.
          </p>
          <label>
            Source URL
            <input
              type="url"
              placeholder="https://…"
              value={resolveSourceUrl}
              onChange={(e) => setResolveSourceUrl(e.target.value)}
              style={{ width: "100%" }}
            />
          </label>
          <label style={{ display: "block", marginTop: 8 }}>
            Note {!resolveSourceUrl.trim() && "(required if no source URL)"}
            <textarea
              placeholder="Evidence or context for this resolution"
              value={resolveNote}
              onChange={(e) => setResolveNote(e.target.value)}
              style={{ width: "100%" }}
            />
          </label>
          <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
            <button
              className="btn"
              onClick={() => handleResolve("YES")}
              disabled={!resolveSourceUrl.trim() && !resolveNote.trim()}
            >
              Resolve: {outcomeLabel(question, "YES")}
            </button>
            <button
              className="btn btn--ghost"
              onClick={() => handleResolve("NO")}
              disabled={!resolveSourceUrl.trim() && !resolveNote.trim()}
            >
              Resolve: {outcomeLabel(question, "NO")}
            </button>
          </div>
          {voidHint}
        </div>
      )}

      <div className="qbody">
        <div className="card qtabs" id="discussion">
          <div className="qtabs__bar" role="tablist">
            {(
              [
                ["about", "About this question"],
                ["discussion", `Discussion (${question.commentCount})`],
                ["history", "History"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                className={`qtabs__tab${tab === key ? " is-active" : ""}`}
                onClick={() => setTab(key)}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === "about" && (
            <div className="qtabs__panel">
              <h3 className="qabout__head">How this resolves</h3>
              <CriteriaList criteria={question.resolutionCriteria} />
              <h3 className="qabout__head">How the crowd moved</h3>
              <TrendChart snapshots={snapshots} range={range} onRangeChange={setRange} outcomes={question} />
              <h3 className="qabout__head">Rate this question</h3>
              <p className="muted-text" style={{ marginTop: -4, marginBottom: 10 }}>
                Is it clear and well-specified? Ratings help good questions surface in the feed.
              </p>
              <StarRating value={question.myRating} onRate={handleRate} />
            </div>
          )}
          {tab === "discussion" && (
            <div className="qtabs__panel">
              <CommentsSection
                questionId={question.id}
                allowReports={!question.groupId}
                canModerate={question.viewerIsGroupOwner}
                outcomes={question}
                reloadKey={commentsVersion}
              />
            </div>
          )}
          {tab === "history" && (
            <div className="qtabs__panel">
              <QuestionHistory questionId={question.id} />
            </div>
          )}
        </div>

        <aside className="card qdetails">
          <h3>Details</h3>
          <dl>
            <dt>Closes</dt>
            <dd>{formatIst(question.closesAt)}</dd>
            <dt>Category</dt>
            <dd>
              <CategoryTag category={question.category} />
            </dd>
            {question.groupName && (
              <>
                <dt>Group</dt>
                <dd>🔒 {question.groupName}</dd>
              </>
            )}
            <dt>Asked by</dt>
            <dd>
              <Link to={`/u/${question.author.id}`}>{question.author.displayName}</Link>
            </dd>
            <dt>Asked on</dt>
            <dd>{formatIst(question.createdAt, false)}</dd>
            <dt>Rating</dt>
            <dd>
              <StarRating readOnly avgRating={question.quality.avgRating} count={question.quality.ratingCount} />
            </dd>
          </dl>
        </aside>
      </div>

      {!question.groupId && <RelatedQuestions questionId={question.id} category={question.category} />}
    </div>
  );
}

function formatIst(iso: string, withTime = true): string {
  return new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}),
  }) + (withTime ? " IST" : "");
}
