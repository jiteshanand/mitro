import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import type { Resolution, ResolutionAuditLogDTO, ResolutionQueueItemDTO, ResolutionQueueResponseDTO } from "@mitro/shared";
import { api } from "../../lib/api.js";
import { trackEvent } from "../../lib/analytics.js";

function fmtAge(minutes: number | null): string {
  if (minutes === null) return "—";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h`;
}

function fmtIst(iso: string): string {
  return (
    new Date(iso).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }) + " IST"
  );
}

function optionText(item: Pick<ResolutionQueueItemDTO, "type" | "optionA" | "optionB">, side: Resolution): string {
  if (item.type === "AB") return side === "YES" ? item.optionA || "Option A" : item.optionB || "Option B";
  return side === "YES" ? "Yes" : "No";
}

export function ResolutionsTab() {
  const [data, setData] = useState<ResolutionQueueResponseDTO | null>(null);
  const [audit, setAudit] = useState<ResolutionAuditLogDTO[]>([]);
  const [category, setCategory] = useState("");
  const [scope, setScope] = useState<"all" | "flash" | "public" | "league">("all");
  const [ageBucket, setAgeBucket] = useState<"all" | "lt1h" | "1to24h" | "1to7d" | "gt7d">("all");
  const [disputedOnly, setDisputedOnly] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Modal state
  const [active, setActive] = useState<ResolutionQueueItemDTO | null>(null);
  const [mode, setMode] = useState<"YES" | "NO" | "VOID">("YES");
  const [evidence, setEvidence] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [sourceDate, setSourceDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [resolverNote, setResolverNote] = useState("");
  const [criteriaConfirmed, setCriteriaConfirmed] = useState(false);
  const [notifyConfirmed, setNotifyConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [queueRes, auditRes] = await Promise.all([
        api.getAdminResolutions({
          category: category || undefined,
          scope,
          ageBucket,
          disputed: disputedOnly ? "1" : undefined,
        }),
        api.getResolutionAudit(),
      ]);
      setData(queueRes);
      setAudit(auditRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load resolution queue");
    }
  }, [category, scope, ageBucket, disputedOnly]);

  useEffect(() => {
    void load();
  }, [load]);

  const categories = useMemo(() => {
    if (!data) return [];
    return [...new Set(data.items.map((i) => i.category))].sort();
  }, [data]);

  const openModal = (item: ResolutionQueueItemDTO) => {
    setActive(item);
    setMode("YES");
    setEvidence("");
    setSourceUrl("");
    setSourceDate(new Date().toISOString().slice(0, 10));
    setResolverNote("");
    setCriteriaConfirmed(false);
    setNotifyConfirmed(false);
    setSubmitError(null);
    trackEvent("resolution_started", { questionId: item.id, meta: { category: item.category, flash: Boolean(item.flashMinutes) } });
  };

  const handleSubmit = async () => {
    if (!active) return;
    setSubmitError(null);
    if (!notifyConfirmed) {
      setSubmitError("Confirm that points & reveal notifications will fire before submitting.");
      return;
    }
    if (mode !== "VOID" && active.sensitiveCategory && !criteriaConfirmed) {
      setSubmitError("Sensitive category (Politics/Markets/Law) requires confirming resolution criteria were checked.");
      return;
    }
    setSubmitting(true);
    try {
      if (mode === "VOID") {
        await api.voidQuestion(active.id, {
          reason: evidence.trim(),
          ...(sourceUrl.trim() ? { sourceUrl: sourceUrl.trim() } : {}),
          ...(sourceDate ? { sourceDate } : {}),
          ...(resolverNote.trim() ? { resolverNote: resolverNote.trim() } : {}),
        });
      } else {
        await api.resolveQuestion(active.id, mode, sourceUrl.trim(), evidence.trim(), {
          sourceDate,
          ...(resolverNote.trim() ? { resolverNote: resolverNote.trim() } : {}),
          criteriaConfirmed: active.sensitiveCategory ? criteriaConfirmed : true,
        });
      }
      setActive(null);
      await load();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Resolution failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {error && <p className="error-text">{error}</p>}

      {data && (
        <div className="analytics-grid">
          <div className="card stat-card">
            <div className="stat-card__value">{data.counts.totalOverdue}</div>
            <div className="stat-card__label">Total overdue</div>
          </div>
          <div className="card stat-card">
            <div className="stat-card__value">{fmtAge(data.counts.oldestOverdueMinutes)}</div>
            <div className="stat-card__label">Oldest overdue age</div>
          </div>
          <div className="card stat-card">
            <div className="stat-card__value">{data.counts.resolvedToday}</div>
            <div className="stat-card__label">Resolved today</div>
          </div>
          <div className="card stat-card">
            <div className="stat-card__value">{fmtAge(data.counts.medianResolutionMinutes)}</div>
            <div className="stat-card__label">Median time to resolve</div>
          </div>
        </div>
      )}

      <div className="card" style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}>
          Scope
          <select value={scope} onChange={(e) => setScope(e.target.value as typeof scope)}>
            <option value="all">All public</option>
            <option value="flash">⚡ Flash</option>
            <option value="league">League</option>
            <option value="public">Standard public</option>
          </select>
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}>
          Age bucket
          <select value={ageBucket} onChange={(e) => setAgeBucket(e.target.value as typeof ageBucket)}>
            <option value="all">All ages</option>
            <option value="lt1h">&lt; 1h</option>
            <option value="1to24h">1–24h</option>
            <option value="1to7d">1–7d</option>
            <option value="gt7d">&gt; 7d</option>
          </select>
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}>
          Category
          <select value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}>
          <input type="checkbox" checked={disputedOnly} onChange={(e) => setDisputedOnly(e.target.checked)} />
          Disputed only
        </label>
        <button type="button" className="btn btn--ghost" style={{ marginLeft: "auto" }} onClick={() => void load()}>
          Refresh
        </button>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Overdue &amp; Pending Resolutions ({data?.items.length ?? 0})</h3>
        {!data ? (
          <p className="muted-text">Loading resolution queue…</p>
        ) : data.items.length === 0 ? (
          <p className="muted-text">Queue clear — no closed questions waiting for resolution under these filters.</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="leaderboard-table" style={{ fontSize: 13 }}>
              <thead>
                <tr>
                  <th>Question &amp; criteria</th>
                  <th>Options</th>
                  <th>Closed (IST)</th>
                  <th>Overdue</th>
                  <th>Calls</th>
                  <th>Scope</th>
                  <th>Disputes</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((item) => (
                  <tr key={item.id}>
                    <td style={{ maxWidth: 320 }}>
                      <Link to={`/questions/${item.id}`} style={{ fontWeight: 600 }}>
                        {item.title}
                      </Link>
                      <div className="muted-text" style={{ fontSize: 11.5, marginTop: 3 }}>
                        {item.category}
                        {item.sensitiveCategory ? " · ⚠️ Sensitive" : ""} · Creator calls: {item.creatorCallCount}
                      </div>
                      <div className="muted-text" style={{ fontSize: 11.5, marginTop: 2 }}>
                        Criteria: {item.resolutionCriteria}
                      </div>
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      {optionText(item, "YES")} / {optionText(item, "NO")}
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>{fmtIst(item.closesAt)}</td>
                    <td className="num" style={{ color: item.overdueMinutes >= 24 * 60 ? "#b91c1c" : undefined, fontWeight: 600 }}>
                      {fmtAge(item.overdueMinutes)}
                    </td>
                    <td className="num">{item.callsCount}</td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      {item.audience === "flash"
                        ? `⚡ Flash (${item.flashMinutes}m)`
                        : item.league
                          ? `League: ${item.league.shortName}`
                          : "Public"}
                    </td>
                    <td className="num">{item.disputeCount}</td>
                    <td>
                      <button type="button" className="btn btn--primary" style={{ padding: "5px 11px", fontSize: 12.5 }} onClick={() => openModal(item)}>
                        Resolve / Void
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Resolution Audit Log (Admin only)</h3>
        {audit.length === 0 ? (
          <p className="muted-text">No resolutions logged yet.</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="leaderboard-table" style={{ fontSize: 12.5 }}>
              <thead>
                <tr>
                  <th>Time (IST)</th>
                  <th>Resolver</th>
                  <th>Question</th>
                  <th>Outcome</th>
                  <th>Evidence &amp; source</th>
                  <th>Internal note</th>
                </tr>
              </thead>
              <tbody>
                {audit.map((a) => (
                  <tr key={a.id}>
                    <td style={{ whiteSpace: "nowrap" }}>{fmtIst(a.createdAt)}</td>
                    <td>{a.resolverName}</td>
                    <td style={{ maxWidth: 220 }}>
                      <Link to={`/questions/${a.questionId}`}>{a.questionTitle}</Link>
                    </td>
                    <td style={{ whiteSpace: "nowrap", fontWeight: 700 }}>
                      {a.previousOutcome ? `${a.previousOutcome} → ` : ""}
                      {a.outcome}
                    </td>
                    <td style={{ maxWidth: 300 }}>
                      <div>{a.evidence}</div>
                      {a.sourceUrl && (
                        <a href={a.sourceUrl} target="_blank" rel="noopener noreferrer" style={{ fontSize: 11.5 }}>
                          {a.sourceUrl}
                        </a>
                      )}
                      {a.sourceDate && <span className="muted-text" style={{ marginLeft: 6, fontSize: 11.5 }}>({a.sourceDate.slice(0, 10)})</span>}
                    </td>
                    <td className="muted-text">{a.resolverNote ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {active && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="resolve-modal-title"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15, 23, 42, 0.55)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
            zIndex: 1000,
          }}
        >
          <div className="card" style={{ width: "100%", maxWidth: 640, maxHeight: "90vh", overflowY: "auto", padding: 22, display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
              <div>
                <h3 id="resolve-modal-title" style={{ margin: 0 }}>
                  Resolve: {active.title}
                </h3>
                <p className="muted-text" style={{ margin: "4px 0 0", fontSize: 12.5 }}>
                  Criteria: {active.resolutionCriteria}
                </p>
              </div>
              <button type="button" className="btn btn--ghost" onClick={() => setActive(null)}>
                ✕
              </button>
            </div>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className={mode === "YES" ? "btn btn--primary" : "btn btn--ghost"}
                onClick={() => setMode("YES")}
              >
                {optionText(active, "YES")}
              </button>
              <button
                type="button"
                className={mode === "NO" ? "btn btn--primary" : "btn btn--ghost"}
                onClick={() => setMode("NO")}
              >
                {optionText(active, "NO")}
              </button>
              <button
                type="button"
                className={mode === "VOID" ? "btn btn--danger" : "btn btn--ghost"}
                onClick={() => setMode("VOID")}
              >
                Void (no points)
              </button>
            </div>

            <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
              {mode === "VOID" ? "Void reason (required, shown publicly)" : "Evidence sentence (required, ≥15 chars, shown publicly)"}
              <textarea
                rows={3}
                value={evidence}
                onChange={(e) => setEvidence(e.target.value)}
                placeholder={
                  mode === "VOID"
                    ? "e.g., Match abandoned due to rain with no result per official IPL scorecard."
                    : "e.g., BSE Sensex closed at 81,420.15 on 22 Dec 2026 per official BSE closing report."
                }
              />
            </label>

            <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 10 }}>
              <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
                Official source URL {mode === "VOID" ? "(optional)" : "(required, https://…)"}
                <input
                  type="url"
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  placeholder="https://www.bseindia.com/..."
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
                Source date {mode === "VOID" ? "(optional)" : "(required)"}
                <input type="date" value={sourceDate} onChange={(e) => setSourceDate(e.target.value)} />
              </label>
            </div>

            <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
              Internal resolver note (optional, admin-only — never shown publicly)
              <input
                type="text"
                value={resolverNote}
                onChange={(e) => setResolverNote(e.target.value)}
                placeholder="Cross-checked against secondary feed…"
              />
            </label>

            {/* Live Preview of Public Result Card */}
            <div style={{ border: "1px solid var(--border)", borderRadius: 12, padding: 14, background: "var(--surface-2)" }}>
              <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--text-muted)", marginBottom: 6 }}>
                Public Result Card Preview (aggregates only)
              </div>
              <div style={{ fontWeight: 700, fontSize: 14 }}>
                {mode === "VOID" ? "VOID — No points awarded or deducted" : `Resolved: ${optionText(active, mode)}`}
              </div>
              <p style={{ margin: "6px 0 4px", fontSize: 13 }}>
                {evidence.trim() || <span className="muted-text">Evidence sentence will appear here…</span>}
              </p>
              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                {sourceUrl.trim() ? (
                  <>
                    Source:{" "}
                    <a href={sourceUrl.trim()} target="_blank" rel="noopener noreferrer">
                      {sourceUrl.trim()}
                    </a>
                    {sourceDate ? ` · ${sourceDate}` : ""}
                  </>
                ) : (
                  <span className="muted-text">Official source link will appear here…</span>
                )}
              </div>
            </div>

            {mode !== "VOID" && active.sensitiveCategory && (
              <label style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 13, color: "#92400e", background: "#fef3c7", padding: 10, borderRadius: 8 }}>
                <input type="checkbox" checked={criteriaConfirmed} onChange={(e) => setCriteriaConfirmed(e.target.checked)} />
                <span>
                  <strong>Sensitive category ({active.category}):</strong> I have double-checked the exact resolution criteria and official primary source.
                </span>
              </label>
            )}

            <label style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 13 }}>
              <input type="checkbox" checked={notifyConfirmed} onChange={(e) => setNotifyConfirmed(e.target.checked)} />
              <span>
                I confirm that submitting will {mode === "VOID" ? "void this question and notify voters (no points changed)" : `settle points for ${active.callsCount} call(s) and fire reveal notifications`}.
              </span>
            </label>

            {submitError && <p className="error-text" style={{ margin: 0 }}>{submitError}</p>}

            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button type="button" className="btn btn--ghost" disabled={submitting} onClick={() => setActive(null)}>
                Cancel
              </button>
              <button type="button" className={mode === "VOID" ? "btn btn--danger" : "btn btn--primary"} disabled={submitting} onClick={() => void handleSubmit()}>
                {submitting ? "Submitting…" : mode === "VOID" ? "Confirm Void" : `Confirm Resolve (${optionText(active, mode)})`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
