import { useEffect, useState, type FormEvent } from "react";
import { outcomeLabel, type CommentDTO, type QuestionOutcomes } from "@predictor/shared";
import { api } from "../lib/api.js";
import { useAuth } from "../lib/AuthContext.js";
import { formatTimeAgo } from "../lib/time.js";

interface CommentsSectionProps {
  questionId: string;
  /** Off for private group questions — group content is never sent to platform moderators. */
  allowReports?: boolean;
  /** The group owner can delete anyone's comment on their group's questions. */
  canModerate?: boolean;
  /** Bump to refetch — e.g. after the viewer's vote added or edited their hot take. */
  reloadKey?: number;
  outcomes: QuestionOutcomes;
}

export function CommentsSection({ questionId, allowReports = true, canModerate = false, reloadKey = 0, outcomes }: CommentsSectionProps) {
  const { user } = useAuth();
  const [comments, setComments] = useState<CommentDTO[]>([]);
  const [body, setBody] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reportedIds, setReportedIds] = useState<Set<string>>(new Set());

  const load = () => {
    api
      .getComments(questionId)
      .then(setComments)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load comments"));
  };

  useEffect(load, [questionId, reloadKey]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await api.postComment(questionId, body.trim());
      setBody("");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to post comment");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (commentId: string) => {
    try {
      await api.deleteComment(questionId, commentId);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete comment");
    }
  };

  const handleReport = async (commentId: string) => {
    try {
      await api.submitReport("COMMENT", commentId, "Reported from discussion");
      setReportedIds((prev) => new Set(prev).add(commentId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to report comment");
    }
  };

  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}>Discussion</h3>

      {comments.length === 0 && <p className="muted-text">No comments yet — be the first to weigh in.</p>}
      <div className="comment-list">
        {comments.map((c) => {
          const canDelete = user && (user.id === c.author.id || user.role === "ADMIN" || canModerate);
          return (
            <div key={c.id} className={`comment ${c.hotTake ? "comment--hot-take" : ""}`}>
              <div className="comment__meta">
                <strong>{c.author.displayName}</strong>
                {c.hotTake && (
                  <span className={`hot-take-badge hot-take-badge--${c.hotTake.direction.toLowerCase()}${outcomes.type === "AB" ? " is-ab" : ""}`}>
                    🔥 Hot take · {outcomeLabel(outcomes, c.hotTake.direction)} {c.hotTake.confidence}%
                  </span>
                )}
                <span className="muted-text">{formatTimeAgo(c.createdAt)}</span>
                {allowReports && user && !canDelete && !reportedIds.has(c.id) && (
                  <button className="comment__delete" onClick={() => handleReport(c.id)} aria-label="Report comment">
                    ⚑
                  </button>
                )}
                {reportedIds.has(c.id) && <span className="muted-text">Reported</span>}
                {canDelete && (
                  <button className="comment__delete" onClick={() => handleDelete(c.id)} aria-label="Delete comment">
                    ×
                  </button>
                )}
              </div>
              <p className="comment__body">{c.body}</p>
            </div>
          );
        })}
      </div>

      {user ? (
        <form className="form-grid" style={{ marginTop: 12 }} onSubmit={handleSubmit}>
          <textarea
            placeholder="Add to the discussion — e.g. ask about the resolution criteria"
            rows={2}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={1000}
          />
          {error && <div className="error-text">{error}</div>}
          <button className="btn" type="submit" disabled={submitting || !body.trim()}>
            {submitting ? "Posting…" : "Post comment"}
          </button>
        </form>
      ) : (
        <p className="muted-text" style={{ marginTop: 12 }}>
          Log in to join the discussion.
        </p>
      )}
    </div>
  );
}
