import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import type { AggregateSnapshotDTO, QuestionDetailDTO, VoteDirection } from "@predictor/shared";
import { api, getAccessToken } from "../lib/api.js";
import { getSocket } from "../lib/socket.js";
import { useAuth } from "../lib/AuthContext.js";
import { TrendChart } from "../components/TrendChart.js";
import { VoteWidget } from "../components/VoteWidget.js";
import { YesNoBadges } from "../components/YesNoBadges.js";
import { StarRating } from "../components/StarRating.js";
import { ConsensusGauge } from "../components/ConsensusGauge.js";
import { CategoryTag } from "../components/CategoryTag.js";
import { FollowButton } from "../components/FollowButton.js";
import { ShareButton } from "../components/ShareButton.js";
import { SharePredictionButton } from "../components/SharePredictionButton.js";
import { CalledItBanner } from "../components/CalledItBanner.js";
import { ChallengeButton } from "../components/ChallengeButton.js";
import { CommentsSection } from "../components/CommentsSection.js";
import { QuestionHistory } from "../components/QuestionHistory.js";
import { QuestionForm, type QuestionFormValues } from "../components/QuestionForm.js";
import { formatCloses } from "../lib/time.js";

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

  const handleVote = async (direction: VoteDirection, confidence: number) => {
    if (!id) return;
    await api.castVote(id, { direction, confidence });
    const refreshed = await api.getQuestion(id);
    setQuestion(refreshed);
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
  if (!user) {
    return (
      <div className="card">
        <div className="question-card__tags" style={{ marginBottom: 12 }}>
          <span className="status-pill">{question.status}</span>
          <CategoryTag category={question.category} />
          <span className="muted-text">{formatCloses(question.closesAt)}</span>
        </div>
        <h2 style={{ marginBottom: 12 }}>{question.title}</h2>
        <ConsensusGauge yesWeightedPct={question.aggregate.yesWeightedPct} />
        <div className="question-card__row">
          <YesNoBadges yesWeightedPct={question.aggregate.yesWeightedPct} />
          <span className="muted-text">
            {question.aggregate.totalVotes} vote{question.aggregate.totalVotes === 1 ? "" : "s"}
          </span>
        </div>
        <div className="card" style={{ marginTop: 16, background: "var(--page)", textAlign: "center" }}>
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
  const canWithdraw = (isOwnerOrAdmin || question.viewerIsGroupOwner) && WITHDRAWABLE_STATUSES.has(question.status);
  const wasEdited = new Date(question.updatedAt).getTime() - new Date(question.createdAt).getTime() > 2000;

  return (
    <div>
      <div className="card">
        <div className="question-card__row question-card__row--header" style={{ marginTop: 0 }}>
          <div className="question-card__tags">
            <span className="status-pill">{question.status}</span>
            {wasEdited && <span className="status-pill">Edited</span>}
            <CategoryTag category={question.category} />
            {question.groupName && <span className="group-pill">🔒 {question.groupName}</span>}
            <span className="muted-text">{formatCloses(question.closesAt)}</span>
          </div>
          <div className="question-card__actions">
            <StarRating readOnly avgRating={question.quality.avgRating} count={question.quality.ratingCount} />
            {!editing && !question.groupId && (
              <ShareButton
                questionId={question.id}
                title={question.title}
                summary={`${question.aggregate.yesWeightedPct.toFixed(0)}% say Yes · ${question.aggregate.totalVotes} votes`}
              />
            )}
            {user && !editing && (
              <FollowButton key={question.id} questionId={question.id} isFollowing={question.isFollowing} />
            )}
            {canEdit && !editing && (
              <button className="btn btn--ghost" onClick={() => setEditing(true)}>
                Edit
              </button>
            )}
            {canWithdraw && !editing && (
              <button className="btn btn--ghost" onClick={handleWithdraw}>
                Withdraw
              </button>
            )}
            {user && !editing && !reportSent && !question.groupId && (
              <button className="btn btn--ghost" onClick={() => setReporting((v) => !v)}>
                ⚑ Report
              </button>
            )}
            {reportSent && <span className="muted-text">Report sent — thanks</span>}
          </div>
        </div>

        {reporting && (
          <div className="card" style={{ marginTop: 12, background: "var(--page)" }}>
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

        {editing ? (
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
        ) : (
          <>
            <h2 style={{ marginBottom: 4 }}>{question.title}</h2>
            <p style={{ color: "var(--text-secondary)" }}>{question.description}</p>
            <p style={{ color: "var(--muted)", fontSize: 13 }}>
              <strong>Resolves by:</strong> {question.resolutionCriteria}
            </p>
            <ConsensusGauge yesWeightedPct={question.aggregate.yesWeightedPct} />
            <div className="question-card__row">
              <YesNoBadges yesWeightedPct={question.aggregate.yesWeightedPct} />
              <span className="muted-text">
                {question.aggregate.totalVotes} vote{question.aggregate.totalVotes === 1 ? "" : "s"} · asked by{" "}
                {question.author.displayName}
              </span>
            </div>
            <TrendChart snapshots={snapshots} range={range} onRangeChange={setRange} />
          </>
        )}
      </div>

      {question.status === "RESOLVED" && question.resolution && question.myVote && (
        <CalledItBanner
          questionId={question.id}
          title={question.title}
          myVote={question.myVote}
          resolution={question.resolution}
          outcome={question.outcome}
          shareable={!question.groupId}
        />
      )}

      {question.status === "RESOLVED" && (
        <div className="card">
          <strong>Resolved: {question.resolution}</strong>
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
        <div className="card">
          <div className="question-card__row" style={{ marginTop: 0 }}>
            <h3 style={{ margin: 0 }}>Your vote</h3>
            {question.myVote && !question.groupId && (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <ChallengeButton questionId={question.id} title={question.title} myVote={question.myVote} />
                <SharePredictionButton
                  questionId={question.id}
                  title={question.title}
                  direction={question.myVote.direction}
                  confidence={question.myVote.confidence}
                  resolution={question.resolution}
                />
              </div>
            )}
          </div>
          <VoteWidget
            initialDirection={question.myVote?.direction ?? null}
            initialConfidence={question.myVote?.confidence ?? 60}
            onSubmit={handleVote}
          />
        </div>
      )}
      {!canVote && question.myVote && !question.groupId && (question.status === "RESOLVED" || question.status === "CLOSED") && (
        <div className="card">
          <div className="question-card__row" style={{ marginTop: 0 }}>
            <h3 style={{ margin: 0 }}>Your prediction</h3>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <ChallengeButton questionId={question.id} title={question.title} myVote={question.myVote} />
              <SharePredictionButton
                questionId={question.id}
                title={question.title}
                direction={question.myVote.direction}
                confidence={question.myVote.confidence}
                resolution={question.resolution}
              />
            </div>
          </div>
          <p className="muted-text" style={{ marginTop: -4 }}>
            You predicted <strong>{question.myVote.direction}</strong> at {question.myVote.confidence}% confidence.
          </p>
        </div>
      )}
      {!user && question.status === "OPEN" && (
        <p>
          <Link to="/login" state={{ from: location }}>
            Log in
          </Link>{" "}
          to vote on this question — you'll come right back here.
        </p>
      )}

      {user && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Rate this question</h3>
          <p className="muted-text" style={{ marginTop: -8, marginBottom: 12 }}>
            Is this question clear and well-specified? Your rating helps surface good questions in the feed.
          </p>
          <StarRating value={question.myRating} onRate={handleRate} />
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
              Resolve YES
            </button>
            <button
              className="btn btn--ghost"
              onClick={() => handleResolveOwn("NO")}
              disabled={!resolveSourceUrl.trim() && !resolveNote.trim()}
            >
              Resolve NO
            </button>
          </div>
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
              Resolve YES
            </button>
            <button
              className="btn btn--ghost"
              onClick={() => handleResolve("NO")}
              disabled={!resolveSourceUrl.trim() && !resolveNote.trim()}
            >
              Resolve NO
            </button>
          </div>
        </div>
      )}

      <QuestionHistory questionId={question.id} />

      <div id="discussion">
        <CommentsSection
          questionId={question.id}
          allowReports={!question.groupId}
          canModerate={question.viewerIsGroupOwner}
        />
      </div>
    </div>
  );
}
