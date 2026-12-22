import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { outcomeLabel, type DisputeDTO, type Resolution } from "@mitro/shared";

const RESOLUTION_OPTIONS: Resolution[] = ["YES", "NO"];

interface DisputeQueueProps {
  load: () => Promise<DisputeDTO[]>;
  uphold: (id: string, resolution: Resolution, sourceUrl?: string, note?: string) => Promise<unknown>;
  dismiss: (id: string) => Promise<unknown>;
}

/** Shared by the admin Disputes tab (public questions) and a group owner's
 * Disputes tab (that group's questions) — same decision flow for both. */
export function DisputeQueue({ load, uphold, dismiss }: DisputeQueueProps) {
  const [disputes, setDisputes] = useState<DisputeDTO[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [upholdingId, setUpholdingId] = useState<string | null>(null);
  const [upholdResolution, setUpholdResolution] = useState<Resolution>("YES");
  const [upholdSourceUrl, setUpholdSourceUrl] = useState("");
  const [upholdNote, setUpholdNote] = useState("");

  const refresh = useCallback(() => {
    load()
      .then(setDisputes)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load"));
  }, [load]);

  useEffect(refresh, [refresh]);

  const handleDismiss = async (id: string) => {
    try {
      await dismiss(id);
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
    }
  };

  const handleUphold = async (id: string) => {
    try {
      await uphold(id, upholdResolution, upholdSourceUrl.trim() || undefined, upholdNote.trim() || undefined);
      setUpholdingId(null);
      setUpholdSourceUrl("");
      setUpholdNote("");
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
    }
  };

  return (
    <div>
      {error && <p className="error-text">{error}</p>}
      {disputes.length === 0 && <p className="muted-text">No open disputes.</p>}
      <div className="question-list">
        {disputes.map((d) => (
          <div key={d.id} className="card">
            <Link to={`/questions/${d.questionId}`} className="question-card__title">
              {d.questionTitle}
            </Link>
            <p className="muted-text">
              Current resolution: {d.currentResolution ? outcomeLabel(d.outcomes, d.currentResolution) : "—"} · disputed by {d.raisedBy.displayName}
            </p>
            <p>{d.reason}</p>
            {d.evidenceUrl && (
              <p style={{ fontSize: 13 }}>
                Counter-evidence:{" "}
                <a href={d.evidenceUrl} target="_blank" rel="noopener noreferrer">
                  {d.evidenceUrl}
                </a>
              </p>
            )}
            {d.latestAudit && (
              <div style={{ fontSize: 12.5, padding: "8px 10px", borderRadius: 8, background: "var(--surface-2)", marginBottom: 10 }}>
                <strong>Original resolution audit:</strong> {d.latestAudit.outcome} by {d.latestAudit.resolverName} · {d.latestAudit.evidence}
                {d.latestAudit.sourceUrl && (
                  <>
                    {" "}
                    (
                    <a href={d.latestAudit.sourceUrl} target="_blank" rel="noopener noreferrer">
                      source
                    </a>
                    )
                  </>
                )}
              </div>
            )}
            {upholdingId === d.id ? (
              <div>
                <label>
                  New resolution
                  <select value={upholdResolution} onChange={(e) => setUpholdResolution(e.target.value as Resolution)}>
                    {RESOLUTION_OPTIONS.map((r) => (
                      <option key={r} value={r}>
                        {outcomeLabel(d.outcomes, r)}
                      </option>
                    ))}
                  </select>
                </label>
                <input
                  type="url"
                  placeholder="Source URL"
                  value={upholdSourceUrl}
                  onChange={(e) => setUpholdSourceUrl(e.target.value)}
                  style={{ width: "100%", marginTop: 8 }}
                />
                <textarea
                  placeholder="Note (required if no source URL)"
                  value={upholdNote}
                  onChange={(e) => setUpholdNote(e.target.value)}
                  style={{ width: "100%", marginTop: 8 }}
                />
                <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                  <button
                    className="btn"
                    onClick={() => handleUphold(d.id)}
                    disabled={!upholdSourceUrl.trim() && !upholdNote.trim()}
                  >
                    Confirm new resolution
                  </button>
                  <button className="btn btn--ghost" onClick={() => setUpholdingId(null)}>
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button className="btn" onClick={() => setUpholdingId(d.id)}>
                  Uphold (change resolution)
                </button>
                <button className="btn btn--ghost" onClick={() => handleDismiss(d.id)}>
                  Dismiss (keep as-is)
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
