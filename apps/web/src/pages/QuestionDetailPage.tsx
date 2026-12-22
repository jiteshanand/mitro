import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import {
  consensusSummary,
  shortConsensus,
  outcomeLabel,
  HIDDEN_SPLIT_MIN_VOTES,
  type AggregateSnapshotDTO,
  type QuestionUpdateEvent,
  type QuestionDetailDTO,
  type CastVoteInput,
} from "@mitro/shared";
import { api, getAccessToken } from "../lib/api.js";
import { getPublicLifecycleState } from "../lib/questionState.js";
import { getSocket } from "../lib/socket.js";
import { useAuth } from "../lib/AuthContext.js";
import type { TrendRange } from "../components/TrendChart.js";
import { StarRating } from "../components/StarRating.js";
import { FollowButton } from "../components/FollowButton.js";
import { ShareButton } from "../components/ShareButton.js";
import { SharePredictionButton } from "../components/SharePredictionButton.js";
import { CalledItBanner } from "../components/CalledItBanner.js";
import { ReportModal } from "../components/ReportModal.js";
import { ChallengeButton } from "../components/ChallengeButton.js";
import { QuestionForm, type QuestionFormValues } from "../components/QuestionForm.js";
import { CriteriaList } from "../components/CriteriaList.js";
import { RelatedQuestions } from "../components/RelatedQuestions.js";
import { CategoryTag } from "../components/CategoryTag.js";
import { QuestionHeader } from "../components/question/QuestionHeader.js";
import { CrowdCard } from "../components/question/CrowdCard.js";
import { ForecastForm, ForecastGuest, ForecastResult } from "../components/question/ForecastRail.js";
import { TakesPanel } from "../components/question/TakesPanel.js";
import { ActivityPanel } from "../components/question/ActivityPanel.js";
import { CircleCalls } from "../components/question/CircleCalls.js";
import { LoginModal } from "../components/LoginModal.js";
import { recordGuestDetailView, trackEvent } from "../lib/analytics.js";
import { clearPendingCall } from "../lib/pendingCall.js";

const EDITABLE_STATUSES = new Set(["PENDING", "OPEN", "CLOSED"]);
const WITHDRAWABLE_STATUSES = new Set(["PENDING", "OPEN", "CLOSED"]);
const DISPUTE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const REPORT_REASONS = ["Spam", "Misinformation", "Abuse or harassment", "Duplicate", "Other"];

type Tab = "discussion" | "rules" | "activity";

export function QuestionDetailPage() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const { user } = useAuth();
  const [question, setQuestion] = useState<QuestionDetailDTO | null>(null);
  const [snapshots, setSnapshots] = useState<AggregateSnapshotDTO[]>([]);
  const [commentsVersion, setCommentsVersion] = useState(0);
  const [commentCount, setCommentCount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0]);
  const [reportNote, setReportNote] = useState("");
  const [reportSent, setReportSent] = useState(false);
  const [disputing, setDisputing] = useState(false);
  const [disputeReason, setDisputeReason] = useState("");
  const [disputeEvidenceUrl, setDisputeEvidenceUrl] = useState("");
  const [resolving, setResolving] = useState(false);
  const [resolveSourceUrl, setResolveSourceUrl] = useState("");
  const [resolveNote, setResolveNote] = useState("");
  const [range, setRange] = useState<TrendRange>("all");
  const [imageNote, setImageNote] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(location.hash === "#rules" ? "rules" : "discussion");
  const [loginModal, setLoginModal] = useState<{ open: boolean; mode: "login" | "register"; trigger: string }>({
    open: false,
    mode: "login",
    trigger: "cta",
  });
  const [showSoftPrompt, setShowSoftPrompt] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const trackedViewRef = useRef<string | null>(null);
  const trackedSoftRef = useRef(false);

  const openLoginModal = useCallback(
    (trigger: string, mode: "login" | "register" = "login") => {
      if (trigger !== "vote") clearPendingCall();
      trackEvent("login_prompt", { questionId: id, meta: { trigger } });
      setLoginModal({ open: true, mode, trigger });
    },
    [id],
  );

  const load = useCallback(async () => {
    if (!id) return;
    setQuestion(await api.getQuestion(id));
  }, [id]);

  useEffect(() => {
    if (!user) {
      // Immediately strip per-user state on logout so previous pressed states never linger.
      setQuestion((prev) =>
        prev ? { ...prev, myVote: null, myRating: null, isFollowing: false, myPoints: null, myScore: null, myCrowdPct: null } : prev,
      );
      setEditing(false);
      setReporting(false);
      setResolving(false);
      setDisputing(false);
    }
    load().catch((err) => setError(err instanceof Error ? err.message : "Failed to load question"));
  }, [load, user?.id]);

  // Analytics detail_view / result_view + soft login prompt on a guest's 2nd public detail view.
  useEffect(() => {
    if (!question) return;
    if (trackedViewRef.current !== question.id) {
      trackedViewRef.current = question.id;
      const isResult = question.status === "RESOLVED" || question.status === "DISPUTED" || question.status === "WITHDRAWN";
      trackEvent(isResult ? "result_view" : "detail_view", {
        questionId: question.id,
        meta: { loggedIn: Boolean(user), status: question.status },
      });
      if (isResult) {
        try {
          sessionStorage.setItem("mitro.lastResultViewAt", String(Date.now()));
        } catch {
          // Ignore storage errors.
        }
      }
      if (new URLSearchParams(location.search).get("from") === "share") {
        trackEvent("share_landing_view", {
          questionId: question.id,
          meta: { loggedIn: Boolean(user), status: question.status },
        });
      }
    }
    if (!user && !question.groupId) {
      const views = recordGuestDetailView(question.id);
      const dismissed = sessionStorage.getItem("mitro.softPromptDismissed") === "1";
      if (views >= 2 && !dismissed) {
        setShowSoftPrompt(true);
        if (!trackedSoftRef.current) {
          trackedSoftRef.current = true;
          trackEvent("login_prompt", { questionId: question.id, meta: { trigger: "second_view" } });
        }
      }
    } else {
      setShowSoftPrompt(false);
    }
  }, [question, user]);

  // Per-question title & meta description for public questions (SEO / tab clarity).
  useEffect(() => {
    if (!question || question.groupId) return;
    const prevTitle = document.title;
    const metaDesc = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    const prevDesc = metaDesc?.content ?? "";
    document.title = `${question.title} — Mitro`;
    if (metaDesc) {
      const votes = question.aggregate.totalVotes;
      metaDesc.content = `${question.category} · ${votes} ${votes === 1 ? "call" : "calls"} · closes ${formatIst(question.closesAt, false)} · Mitro`;
    }
    return () => {
      document.title = prevTitle;
      if (metaDesc) metaDesc.content = prevDesc;
    };
  }, [question]);

  useEffect(() => {
    if (!id) return;
    api.getHistory(id, range).then(setSnapshots).catch(() => {});
  }, [id, range]);

  useEffect(() => {
    // React Router doesn't scroll to a URL hash on its own, so the feed's
    // "jump into the thread" links (/questions/:id#discussion) need a nudge.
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

    const onUpdate = (payload: QuestionUpdateEvent) => {
      if (payload.questionId !== id) return;
      const { yesWeightedPct, totalVotes, splitHidden, snapshot } = payload;
      setQuestion((prev) => (prev ? { ...prev, aggregate: { yesWeightedPct, totalVotes, splitHidden } } : prev));
      if (snapshot) setSnapshots((prev) => [...prev, snapshot]);
    };
    const onResolved = (payload: { questionId: string }) => {
      if (payload.questionId !== id) return;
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
    try {
      if (sessionStorage.getItem("mitro.justLoggedIn") === "1") {
        sessionStorage.removeItem("mitro.justLoggedIn");
        trackEvent("first_call_after_login", { questionId: id });
      }
    } catch {
      // Ignore storage errors.
    }
    setQuestion(await api.getQuestion(id));
    setCommentsVersion((v) => v + 1);
  };

  const handleResolve = async (resolution: "YES" | "NO") => {
    if (!id || !question) return;
    const source = resolveSourceUrl.trim() || undefined;
    const note = resolveNote.trim() || undefined;
    if (question.groupId) await api.resolveOwnQuestion(id, resolution, source, note);
    else await api.resolveQuestion(id, resolution, source, note);
    setResolveSourceUrl("");
    setResolveNote("");
    setResolving(false);
    await load();
  };

  const handleReportSubmit = async () => {
    if (!id) return;
    const reason =
      reportReason === "Other" ? reportNote.trim() || "Other" : `${reportReason}${reportNote.trim() ? `: ${reportNote.trim()}` : ""}`;
    await api.submitReport("QUESTION", id, reason);
    setReporting(false);
    setReportNote("");
    setReportSent(true);
  };

  const handleDisputeSubmit = async () => {
    if (!id || !disputeReason.trim()) return;
    await api.disputeQuestion(id, disputeReason.trim(), disputeEvidenceUrl.trim() || undefined);
    setDisputing(false);
    setDisputeReason("");
    setDisputeEvidenceUrl("");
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
      leagueId: values.leagueId,
      matchFixture: values.matchFixture.trim() || null,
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

  const openPanel = (open: () => void) => {
    open();
    window.setTimeout(() => panelRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 50);
  };

  if (error) return <p className="error-text">{error}</p>;
  if (!question) return <p>Loading…</p>;

  const backLink = (
    <Link to="/" className="qpage__back">
      ← Back to Home
    </Link>
  );

  // Public questions and resolved outcomes are viewable without login; only
  // actions (voting, commenting, challenging, rating, flagging) require login.
  const shareQuestion = (!question.groupId || question.groupInviteCode) && (
    <ShareButton
      questionId={question.id}
      title={question.title}
      summary={
        question.aggregate.splitHidden
          ? `${question.aggregate.totalVotes} called`
          : `${consensusSummary(question, question.aggregate.yesWeightedPct)} · ${question.aggregate.totalVotes} called`
      }
      status={question.status}
      resolution={question.resolution}
      outcomes={question}
      hasEvidence={Boolean(question.resolutionNote?.trim() && question.resolutionSourceUrl?.trim())}
      groupInvite={
        question.groupId && question.groupInviteCode
          ? { inviteCode: question.groupInviteCode, groupName: question.groupName ?? "the group" }
          : null
      }
      pill
    />
  );

  const canVote = Boolean(user) && question.status === "OPEN";
  const resolvableStatus = question.status === "OPEN" || question.status === "CLOSED";
  const isAuthor = Boolean(user && user.id === question.author.id);
  const canResolve =
    Boolean(user) && resolvableStatus && (question.groupId ? isAuthor || question.viewerIsGroupOwner : user!.role === "ADMIN");
  const isOwnerOrAdmin = isAuthor || user?.role === "ADMIN";
  const canEdit = Boolean(user) && isOwnerOrAdmin && EDITABLE_STATUSES.has(question.status);
  const canWithdraw = Boolean(user) && (isOwnerOrAdmin || question.viewerIsGroupOwner) && WITHDRAWABLE_STATUSES.has(question.status);
  const canReport = Boolean(user) && !reportSent && !question.groupId && !isAuthor;
  const wasEdited = new Date(question.updatedAt).getTime() - new Date(question.createdAt).getTime() > 2000;
  const scored = question.status === "RESOLVED" || question.status === "DISPUTED";
  const canDispute =
    Boolean(user) &&
    question.status === "RESOLVED" &&
    question.resolvedAt !== null &&
    Date.now() - new Date(question.resolvedAt).getTime() <= DISPUTE_WINDOW_MS;
  const takesCount = commentCount ?? question.commentCount;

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

  const menuItems = [
    canEdit && { label: "Edit question", onClick: () => openPanel(() => setEditing(true)) },
    canWithdraw && { label: "Withdraw", onClick: handleWithdraw },
    user?.role === "ADMIN" && { label: "New image", onClick: () => handleImage("regenerate") },
    user?.role === "ADMIN" && question.imageUrl && { label: "Remove image", onClick: () => handleImage("remove") },
  ].filter((item): item is { label: string; onClick: () => void } => Boolean(item));

  const headerActions = (
    <>
      {shareQuestion}
      {user && <FollowButton key={question.id} questionId={question.id} isFollowing={question.isFollowing} />}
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

  const voidHint =
    question.type === "AB" ? (
      <p className="muted-text" style={{ marginBottom: 0 }}>
        Neither option happened (e.g. a draw or abandoned match)? Use <strong>Withdraw</strong> in the ⋯ menu instead — it
        voids every prediction, so nobody's points change.
      </p>
    ) : null;

  // Sharing the question itself lives in the header; once you've called it, the rail adds your own call.
  const socialActions = question.myVote && !question.groupId && (
    <div className="frail__social">
      <ChallengeButton questionId={question.id} title={question.title} myVote={question.myVote} outcomes={question} />
      <SharePredictionButton
        questionId={question.id}
        title={question.title}
        direction={question.myVote.direction}
        confidence={question.myVote.confidence}
        status={question.status}
        resolution={question.resolution}
        outcomes={question}
      />
    </div>
  );

  let railBody;
  if (canVote) {
    railBody = <ForecastForm question={question} onVote={handleVote} />;
  } else if (!user && question.status === "OPEN") {
    railBody = <ForecastGuest question={question} onRequireLogin={openLoginModal} />;
  } else if (scored) {
    railBody = (
      <ForecastResult question={question} showWhoCalledIt={Boolean(user)}>
        {!user && (
          <div className="frail__row" style={{ marginTop: 4 }}>
            <Link to="/questions" className="frail__submit" style={{ textAlign: "center", textDecoration: "none" }}>
              Call the next one →
            </Link>
          </div>
        )}
        {canDispute && !disputing && (
          <button type="button" className="frail__dispute" onClick={() => setDisputing(true)}>
            ⚠ Dispute outcome
          </button>
        )}
        {disputing && (
          <div className="frail__dispute-form">
            <textarea
              rows={3}
              placeholder="Explain why the outcome should flip (at least 10 characters)…"
              value={disputeReason}
              onChange={(e) => setDisputeReason(e.target.value)}
            />
            <input
              type="url"
              placeholder="Counter-evidence URL (https://…, optional)"
              value={disputeEvidenceUrl}
              onChange={(e) => setDisputeEvidenceUrl(e.target.value)}
            />
            <div className="frail__row">
              <button type="button" className="btn" disabled={!disputeReason.trim()} onClick={handleDisputeSubmit}>
                Submit dispute
              </button>
              <button type="button" className="btn btn--ghost" onClick={() => setDisputing(false)}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </ForecastResult>
    );
  } else {
    const lifecycle = getPublicLifecycleState(question.status, question.closesAt);
    const closedCopy: Record<string, string> = {
      PENDING: "This question is waiting for a moderator to review it. Voting opens once it's approved.",
      CLOSED: lifecycle.hint,
      REJECTED: question.rejectionReason ? `Rejected: ${question.rejectionReason}` : "This question was rejected.",
      WITHDRAWN: "This question was withdrawn. Every prediction on it is void.",
      VOID: question.resolutionNote
        ? `Voided: ${question.resolutionNote} No points were awarded or deducted.`
        : "This question was voided. No points were awarded or deducted.",
    };
    railBody = (
      <div className="frail__form">
        <div className="frail__head">
          <h2>
            {question.status === "PENDING"
              ? "Awaiting review"
              : question.status === "VOID"
                ? "Void"
                : question.status === "CLOSED"
                  ? lifecycle.label
                  : "Voting closed"}
          </h2>
        </div>
        <p className="frail__note">{closedCopy[question.status]}</p>
        {question.status === "VOID" && question.resolutionSourceUrl && (
          <p className="frail__note">
            Source:{" "}
            <a href={question.resolutionSourceUrl} target="_blank" rel="noopener noreferrer">
              {question.resolutionSourceUrl}
            </a>
          </p>
        )}
        {question.myVote && (
          <div className="frail__mine">
            <span>
              You called {outcomeLabel(question, question.myVote.direction)} at {question.myVote.confidence}%
            </span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="qpage">
      {backLink}
      <div className="qlayout">
        <div className="qlayout__main">
          <QuestionHeader
            question={question}
            description={question.description}
            edited={wasEdited}
            hideIdentity={!user}
            actions={headerActions}
          />

          {(imageNote || reportSent) && (
            <p className="muted-text qpage__note">{reportSent ? "Report sent. Thanks for flagging it." : imageNote}</p>
          )}

          <div ref={panelRef}>
            {editing && (
              <div className="card">
                <QuestionForm
                  initial={{
                    title: question.title,
                    description: question.description,
                    resolutionCriteria: question.resolutionCriteria,
                    category: question.category,
                    closesAtIso: question.closesAt,
                    league: question.league,
                    matchFixture: question.matchFixture ?? "",
                  }}
                  lockCriteriaAndClose={question.aggregate.totalVotes > 0}
                  lockTitleAndDescription={question.aggregate.totalVotes > 0 && user?.role !== "ADMIN"}
                  submitLabel="Save changes"
                  submittingLabel="Saving…"
                  onSubmit={handleUpdate}
                  onCancel={() => setEditing(false)}
                />
              </div>
            )}

            {reporting && (
              <ReportModal
                targetType="QUESTION"
                targetId={question.id}
                targetLabel="question"
                onClose={() => setReporting(false)}
              />
            )}

            {resolving && canResolve && (
              <div className="card qpanel">
                <h3>{question.groupId ? "Resolve this question" : "Moderator: resolve this question"}</h3>
                <p className="muted-text">
                  {question.groupId
                    ? "Group questions resolve directly. Add a source or a note so anyone looking back can see why."
                    : "Both a specific evidence sentence and a clickable source URL are required to publish a public resolution."}
                </p>
                <label>
                  Source URL {!question.groupId && "(required)"}
                  <input type="url" placeholder="https://…" value={resolveSourceUrl} onChange={(e) => setResolveSourceUrl(e.target.value)} />
                </label>
                <label>
                  Evidence sentence {!question.groupId ? "(required, min 15 chars)" : !resolveSourceUrl.trim() ? "(required if no source URL)" : ""}
                  <textarea
                    placeholder="Specific deciding fact (e.g. Sensex closed at 90,412 on Friday, above 90,000.)"
                    value={resolveNote}
                    onChange={(e) => setResolveNote(e.target.value)}
                  />
                </label>
                <div className="frail__row">
                  {(["YES", "NO"] as const).map((d) => (
                    <button
                      key={d}
                      className={d === "YES" ? "btn" : "btn btn--ghost"}
                      onClick={() => handleResolve(d)}
                      disabled={
                        question.groupId
                          ? !resolveSourceUrl.trim() && !resolveNote.trim()
                          : !resolveSourceUrl.trim() || resolveNote.trim().length < 15
                      }
                    >
                      Resolve: {outcomeLabel(question, d)}
                    </button>
                  ))}
                  <button className="btn btn--ghost" onClick={() => setResolving(false)}>
                    Cancel
                  </button>
                </div>
                {voidHint}
              </div>
            )}
          </div>

          {question.status === "CLOSED" && question.flashMinutes && (
            <div className="card called-it called-it--neutral">
              <div className="called-it__top">
                <div>
                  <strong>⚡ Flash calls locked · Resolving soon</strong>
                  <p>
                    {question.myVote
                      ? `Your call (${outcomeLabel(question, question.myVote.direction)} at ${question.myVote.confidence}%) is locked. `
                      : "Voting is locked for this flash room. "}
                    Outcome will be revealed once verified against the resolution criteria.
                  </p>
                </div>
              </div>
            </div>
          )}

          {(question.status === "RESOLVED" || question.status === "WITHDRAWN" || question.status === "DISPUTED") &&
            question.myVote && (
              <CalledItBanner
                questionId={question.id}
                title={question.title}
                status={question.status}
                myVote={question.myVote}
                outcomes={question}
                resolution={question.resolution}
                crowdSummary={shortConsensus(question, question.aggregate.yesWeightedPct)}
                outcome={question.outcome}
                points={question.myPoints}
                isFlash={Boolean(question.flashMinutes)}
                shareable={!question.groupId}
              />
            )}

          <CrowdCard question={question} snapshots={snapshots} range={range} onRangeChange={setRange} />

          <section className="card qtabs" id="discussion" aria-label="Debate, rules and activity">
            <div className="qtabs__bar" role="tablist">
              {(
                [
                  ["discussion", `Hot takes & Debate (${takesCount})`],
                  ["rules", "Rules & Clarity"],
                  ...(user ? ([["activity", "Activity"]] as const) : []),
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

            <div className="qtabs__panel">
              {tab === "discussion" && (
                <TakesPanel
                  questionId={question.id}
                  outcomes={question}
                  myVote={question.myVote}
                  allowReports={!question.groupId}
                  canModerate={question.viewerIsGroupOwner}
                  upvotesOpen={question.status === "OPEN" || question.status === "CLOSED"}
                  reloadKey={commentsVersion}
                  hiddenVotes={question.hiddenVotes}
                  initialCount={takesCount}
                  onCountChange={setCommentCount}
                  onRequireLogin={openLoginModal}
                />
              )}
              {tab === "rules" && (
                <div className="qrules">
                  <h3>Resolution rule &amp; source policy</h3>
                  <CriteriaList criteria={question.resolutionCriteria} />
                  <p className="qrules__void muted-text">
                    <strong>Void conditions:</strong> If the underlying event is cancelled, abandoned without an official result, or
                    becomes impossible to verify from a public source, the question is withdrawn and all predictions are voided so
                    nobody's points change.
                  </p>
                  <div className="qrules__rate">
                    <div>
                      <h4>Rate question clarity</h4>
                      <p className="muted-text">Clear, well-defined criteria help good questions surface.</p>
                    </div>
                    <div className="qrules__stars">
                      {!user ? (
                        <StarRating readOnly avgRating={question.quality.avgRating} count={question.quality.ratingCount} />
                      ) : isAuthor ? (
                        <>
                          <span className="muted-text">You can't rate your own question</span>
                          <span className="num muted-text">
                            {question.quality.avgRating.toFixed(1)} ({question.quality.ratingCount})
                          </span>
                        </>
                      ) : (
                        <>
                          <StarRating value={question.myRating} onRate={handleRate} />
                          <span className="num muted-text">
                            {question.quality.avgRating.toFixed(1)} ({question.quality.ratingCount})
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              )}
              {user && tab === "activity" && <ActivityPanel questionId={question.id} reloadKey={commentsVersion} />}
            </div>
          </section>
        </div>

        <aside className="qlayout__rail">
          <div className="card frail">
            {railBody}
            {socialActions}
          </div>

          {user && <CircleCalls question={question} />}

          <div className="card qfacts">
            <h3>Question details</h3>
            <dl>
              <div>
                <dt>Closes</dt>
                <dd className="num">{formatIst(question.closesAt)}</dd>
              </div>
              {question.resolvedAt && (
                <div>
                  <dt>Resolved</dt>
                  <dd className="num">{formatIst(question.resolvedAt)}</dd>
                </div>
              )}
              <div>
                <dt>Category</dt>
                <dd>
                  <CategoryTag category={question.category} />
                </dd>
              </div>
              {question.league && (
                <div>
                  <dt>League</dt>
                  <dd>
                    <Link to={`/leagues/${question.league.slug}`}>{question.league.shortName} Arena</Link>
                  </dd>
                </div>
              )}
              {question.groupName && (
                <div>
                  <dt>Circle</dt>
                  <dd>🔒 {question.groupName}</dd>
                </div>
              )}
              {question.groupId && (question.hiddenVotes || question.votesRevealed) && (
                <div>
                  <dt>Votes</dt>
                  <dd>
                    {question.votesRevealed
                      ? "Revealed at close"
                      : `${question.revealVotesAtClose ? "Hidden until close" : "Secret"}: split shows after ${HIDDEN_SPLIT_MIN_VOTES} calls`}
                  </dd>
                </div>
              )}
              {user && (
                <div>
                  <dt>Asked by</dt>
                  <dd>
                    <Link to={`/u/${question.author.id}`}>{question.author.displayName}</Link>
                  </dd>
                </div>
              )}
              <div>
                <dt>Asked on</dt>
                <dd className="num">{formatIst(question.createdAt, false)}</dd>
              </div>
              <div>
                <dt>Clarity</dt>
                <dd>
                  <StarRating readOnly avgRating={question.quality.avgRating} count={question.quality.ratingCount} />
                </dd>
              </div>
            </dl>
            {(canResolve || canReport) && (
              <div className="qfacts__tools">
                {canResolve ? (
                  <button type="button" onClick={() => openPanel(() => setResolving(true))}>
                    🛡 {question.groupId ? "Resolve question" : "Moderator: resolve question"}
                  </button>
                ) : (
                  <span />
                )}
                {canReport && (
                  <button type="button" className="qfacts__flag" onClick={() => openPanel(() => setReporting(true))}>
                    ⚑ Flag
                  </button>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>

      {!question.groupId && (
        <RelatedQuestions
          questionId={question.id}
          category={question.category}
          isResult={question.status === "RESOLVED" || question.status === "WITHDRAWN" || question.status === "DISPUTED"}
        />
      )}

      {!user && showSoftPrompt && (
        <div className="soft-gate" role="region" aria-label="Sign in prompt">
          <div className="soft-gate__text">
            <strong>Liking the calls?</strong>
            <span>Log in to lock yours, earn points, and prove you called it.</span>
          </div>
          <div className="soft-gate__actions">
            <button type="button" className="btn" onClick={() => openLoginModal("second_view_cta")}>
              Log in to lock your call
            </button>
            <button
              type="button"
              className="soft-gate__close"
              aria-label="Dismiss"
              onClick={() => {
                sessionStorage.setItem("mitro.softPromptDismissed", "1");
                setShowSoftPrompt(false);
              }}
            >
              ×
            </button>
          </div>
        </div>
      )}

      <LoginModal
        open={loginModal.open}
        initialMode={loginModal.mode}
        returnTo={`${location.pathname}${location.search}${loginModal.trigger === "comment" ? "#discussion" : ""}`}
        onClose={() => setLoginModal((m) => ({ ...m, open: false }))}
      />
    </div>
  );
}

function formatIst(iso: string, withTime = true): string {
  return (
    new Date(iso).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "numeric",
      month: "short",
      year: "numeric",
      ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}),
    }) + (withTime ? " IST" : "")
  );
}
