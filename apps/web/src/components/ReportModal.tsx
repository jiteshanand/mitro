import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { REPORT_REASON_LABELS, type ReportReason, type ReportTargetType } from "@mitro/shared";
import { api } from "../lib/api.js";

const REASONS = Object.keys(REPORT_REASON_LABELS) as ReportReason[];

interface ReportModalProps {
  targetType: ReportTargetType;
  targetId: string;
  targetLabel?: string;
  onSubmitted?: () => void;
  onClose: () => void;
}

export function ReportModal({ targetType, targetId, targetLabel, onSubmitted, onClose }: ReportModalProps) {
  const [reason, setReason] = useState<ReportReason>("SPAM_SCAM");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await api.createReport({
        targetType,
        targetId,
        reason,
        ...(note.trim() ? { note: note.trim() } : {}),
        targetUrl: window.location.pathname + window.location.hash,
      });
      setDoneMsg("Thanks — our moderator will review. You won't be named.");
      onSubmitted?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit report");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Report content" onClick={onClose}>
      <div className="card safety-modal" onClick={(e) => e.stopPropagation()}>
        <div className="safety-modal__head">
          <h3 style={{ margin: 0 }}>Report {targetLabel ?? targetType.toLowerCase()}</h3>
          <button type="button" className="btn btn--ghost" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        {doneMsg ? (
          <div style={{ padding: "8px 0" }}>
            <p style={{ margin: "0 0 12px", fontWeight: 600 }}>✓ {doneMsg}</p>
            <p className="muted-text" style={{ margin: "0 0 14px", fontSize: 13 }}>
              Reports are strictly private and never affect points or leaderboard rankings. Content reported by 3
              distinct eligible members (accounts ≥24h old with ≥1 call) is auto-hidden pending review while calls and
              points stay frozen.
            </p>
            <button type="button" className="btn btn--primary" onClick={onClose}>
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="safety-modal__form">
            <p className="muted-text" style={{ margin: 0, fontSize: 13 }}>
              Pick a reason. Your identity is never shown to the reported user or publicly.
            </p>
            <div className="safety-reasons">
              {REASONS.map((r) => (
                <label key={r} className={`safety-reason${reason === r ? " is-on" : ""}`}>
                  <input type="radio" name="reportReason" checked={reason === r} onChange={() => setReason(r)} />
                  <span>{REPORT_REASON_LABELS[r]}</span>
                </label>
              ))}
            </div>
            <label style={{ display: "block" }}>
              <span style={{ fontSize: 12.5, fontWeight: 600 }}>Optional details (max 500 chars)</span>
              <textarea
                rows={3}
                maxLength={500}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Share any context that helps our moderator review…"
                style={{ width: "100%", marginTop: 4 }}
              />
            </label>
            {error && <p className="error-text" style={{ margin: 0 }}>{error}</p>}
            <div className="safety-modal__foot">
              <Link to="/rules" onClick={onClose} style={{ fontSize: 12.5 }}>
                Community rules →
              </Link>
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" className="btn btn--ghost" onClick={onClose}>
                  Cancel
                </button>
                <button type="submit" className="btn btn--primary" disabled={submitting}>
                  {submitting ? "Submitting…" : "Submit report"}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
