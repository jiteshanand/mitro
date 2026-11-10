import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import type {
  GroupDetailDTO,
  QuestionSummaryDTO,
  VoteDirection,
  CreatorLeaderboardEntryDTO,
  AccuracyLeaderboardEntryDTO,
  ForecasterLeaderboardEntryDTO,
  Resolution,
} from "@predictor/shared";
import { api } from "../lib/api.js";
import { useAuth } from "../lib/AuthContext.js";
import { QuestionTile } from "../components/QuestionTile.js";
import { DisputeQueue } from "../components/DisputeQueue.js";

type Tab = "questions" | "leaderboard" | "members" | "disputes";

export function GroupDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [group, setGroup] = useState<GroupDetailDTO | null>(null);
  const [questions, setQuestions] = useState<QuestionSummaryDTO[]>([]);
  const [tab, setTab] = useState<Tab>("questions");
  const [lbType, setLbType] = useState<"creator" | "accuracy" | "forecast">("creator");
  const [creatorBoard, setCreatorBoard] = useState<CreatorLeaderboardEntryDTO[]>([]);
  const [accuracyBoard, setAccuracyBoard] = useState<AccuracyLeaderboardEntryDTO[]>([]);
  const [forecastBoard, setForecastBoard] = useState<ForecasterLeaderboardEntryDTO[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const load = () => {
    if (!id) return;
    api
      .getGroup(id)
      .then(setGroup)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load group"));
    api.getGroupQuestions(id).then(setQuestions).catch(() => {});
  };

  useEffect(load, [id]);

  useEffect(() => {
    if (!id || tab !== "leaderboard") return;
    if (lbType === "creator") api.getGroupLeaderboard(id, "creator").then((rows) => setCreatorBoard(rows as CreatorLeaderboardEntryDTO[]));
    else if (lbType === "accuracy") api.getGroupLeaderboard(id, "accuracy").then((rows) => setAccuracyBoard(rows as AccuracyLeaderboardEntryDTO[]));
    else api.getGroupLeaderboard(id, "forecast").then((rows) => setForecastBoard(rows as ForecasterLeaderboardEntryDTO[]));
  }, [id, tab, lbType]);

  const loadDisputes = useCallback(() => api.listGroupDisputes(id!), [id]);
  const upholdDispute = useCallback(
    (disputeId: string, resolution: Resolution, sourceUrl?: string, note?: string) =>
      api.upholdGroupDispute(id!, disputeId, resolution, sourceUrl, note),
    [id],
  );
  const dismissDispute = useCallback((disputeId: string) => api.dismissGroupDispute(id!, disputeId), [id]);

  const handleVote = async (questionId: string, direction: VoteDirection, confidence: number) => {
    const { aggregate } = await api.castVote(questionId, { direction, confidence });
    setQuestions((prev) =>
      prev.map((q) => (q.id === questionId ? { ...q, aggregate, myVote: { direction, confidence } } : q)),
    );
  };

  const inviteUrl = group ? `${window.location.origin}/groups/join/${group.inviteCode}` : "";

  const handleCopyInvite = async () => {
    await navigator.clipboard.writeText(inviteUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleRegenerate = async () => {
    if (!id || !window.confirm("Regenerate the invite link? The old link will stop working.")) return;
    await api.regenerateInvite(id);
    load();
  };

  const handleLeave = async () => {
    if (!id || !window.confirm("Leave this group?")) return;
    await api.leaveGroup(id);
    navigate("/groups");
  };

  const handleDelete = async () => {
    if (!id || !window.confirm("Delete this group permanently? All its questions will be deleted too.")) return;
    await api.deleteGroup(id);
    navigate("/groups");
  };

  const handleRemoveMember = async (userId: string) => {
    if (!id) return;
    await api.removeGroupMember(id, userId);
    load();
  };

  if (error) return <p className="error-text">{error}</p>;
  if (!group) return <p>Loading…</p>;

  return (
    <div className="feed-layout">
      <div className="feed-layout__main">
        <div className="question-card__row question-card__row--header" style={{ marginTop: 0 }}>
          <div>
            <h1 style={{ margin: 0 }}>🔒 {group.name}</h1>
            <span className="muted-text">
              {group.memberCount} member{group.memberCount === 1 ? "" : "s"}
            </span>
          </div>
          <Link className="btn" to={`/new?groupId=${group.id}`}>
            <span aria-hidden="true">+</span> Ask in this group
          </Link>
        </div>

        <div className="sort-tabs" style={{ marginBottom: 16 }}>
          <button type="button" className={tab === "questions" ? "is-active" : ""} onClick={() => setTab("questions")}>
            Questions
          </button>
          <button type="button" className={tab === "leaderboard" ? "is-active" : ""} onClick={() => setTab("leaderboard")}>
            Leaderboard
          </button>
          <button type="button" className={tab === "members" ? "is-active" : ""} onClick={() => setTab("members")}>
            Members & invite
          </button>
          {group.isOwner && (
            <button type="button" className={tab === "disputes" ? "is-active" : ""} onClick={() => setTab("disputes")}>
              Disputes
            </button>
          )}
        </div>

        {tab === "disputes" && group.isOwner && (
          <>
            <p className="muted-text" style={{ marginTop: 0 }}>
              Members can dispute how a group question was resolved. As the owner, you decide whether to change it.
            </p>
            <DisputeQueue load={loadDisputes} uphold={upholdDispute} dismiss={dismissDispute} />
          </>
        )}

        {tab === "questions" && (
          <>
            {questions.length === 0 && (
              <p className="muted-text">No questions yet — be the first to ask something in this group.</p>
            )}
            <div className="tile-grid">
              {questions.map((q) => (
                <QuestionTile
                  key={q.id}
                  question={q}
                  loggedIn={Boolean(user)}
                  canVote={Boolean(user)}
                  onVote={(direction, confidence) => handleVote(q.id, direction, confidence)}
                />
              ))}
            </div>
          </>
        )}

        {tab === "leaderboard" && (
          <div className="card">
            <div className="sort-tabs" style={{ marginBottom: 12 }}>
              <button type="button" className={lbType === "creator" ? "is-active" : ""} onClick={() => setLbType("creator")}>
                Best askers
              </button>
              <button type="button" className={lbType === "accuracy" ? "is-active" : ""} onClick={() => setLbType("accuracy")}>
                Best predictors
              </button>
              <button type="button" className={lbType === "forecast" ? "is-active" : ""} onClick={() => setLbType("forecast")}>
                Forecast rating
              </button>
            </div>
            {lbType === "creator" ? (
              creatorBoard.length === 0 ? (
                <p className="muted-text">Nobody qualifies yet — ask a question that gets some votes.</p>
              ) : (
                <ol>
                  {creatorBoard.map((e) => (
                    <li key={e.userId}>
                      {e.displayName} — {e.score.toFixed(1)} pts ({e.questionCount} question{e.questionCount === 1 ? "" : "s"})
                    </li>
                  ))}
                </ol>
              )
            ) : lbType === "accuracy" ? (
              accuracyBoard.length === 0 ? (
                <p className="muted-text">Nobody qualifies yet — vote on a question that gets resolved.</p>
              ) : (
                <ol>
                  {accuracyBoard.map((e) => (
                    <li key={e.userId}>
                      {e.displayName} — {e.accuracyScore.toFixed(1)}% accuracy ({e.resolvedVoteCount} vote
                      {e.resolvedVoteCount === 1 ? "" : "s"})
                    </li>
                  ))}
                </ol>
              )
            ) : forecastBoard.length === 0 ? (
              <p className="muted-text">Nobody qualifies yet — vote on a question that gets resolved.</p>
            ) : (
              <ol>
                {forecastBoard.map((e) => (
                  <li key={e.userId}>
                    {e.displayName} — {e.forecastScore.toFixed(1)} forecast rating ({e.resolvedVoteCount} vote
                    {e.resolvedVoteCount === 1 ? "" : "s"})
                  </li>
                ))}
              </ol>
            )}
          </div>
        )}

        {tab === "members" && (
          <div className="card">
            <h3 style={{ marginTop: 0 }}>Invite link</h3>
            <p className="muted-text" style={{ marginTop: -4 }}>
              Anyone with this link can join the group.
            </p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input readOnly value={inviteUrl} style={{ flex: "1 1 260px" }} onFocus={(e) => e.target.select()} />
              <button className="btn" onClick={handleCopyInvite}>
                {copied ? "Copied!" : "Copy"}
              </button>
              {group.isOwner && (
                <button className="btn btn--ghost" onClick={handleRegenerate}>
                  Regenerate link
                </button>
              )}
            </div>

            <h3>Members</h3>
            <ul style={{ listStyle: "none", padding: 0 }}>
              {group.members.map((m) => (
                <li
                  key={m.userId}
                  style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "6px 0" }}
                >
                  <span>
                    {m.displayName} {m.role === "OWNER" && <span className="status-pill">Owner</span>}
                  </span>
                  {group.isOwner && m.role !== "OWNER" && (
                    <button className="btn btn--ghost" onClick={() => handleRemoveMember(m.userId)}>
                      Remove
                    </button>
                  )}
                </li>
              ))}
            </ul>

            <div style={{ display: "flex", gap: 8, marginTop: 16, flexWrap: "wrap" }}>
              {!group.isOwner && (
                <button className="btn btn--ghost" onClick={handleLeave}>
                  Leave group
                </button>
              )}
              {group.isOwner && (
                <button className="btn btn--ghost" onClick={handleDelete}>
                  Delete group
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
