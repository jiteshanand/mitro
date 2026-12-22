import { useEffect, useState } from "react";
import type { FounderDashboardDTO, FounderWindow } from "@mitro/shared";
import { api } from "../../lib/api.js";

const WINDOWS: { value: FounderWindow; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "7d", label: "Last 7d" },
  { value: "28d", label: "Last 28d" },
];

function fmtPctWithN(pct: number | null, num: number, den: number): string {
  if (pct === null || den === 0) return `— (n=${den})`;
  return `${pct}% (${num}/${den})`;
}

function fmtResolveMedian(mins: number | null, resolvedCount: number): string {
  if (mins === null || resolvedCount === 0) return `— (n=0)`;
  if (mins > 0 && mins < 1) return `<1m (n=${resolvedCount})`;
  if (mins < 60) return `${Math.round(mins * 10) / 10}m (n=${resolvedCount})`;
  return `${(mins / 60).toFixed(1)}h (n=${resolvedCount})`;
}

export function FounderDashboard() {
  const [window, setWindow] = useState<FounderWindow>("7d");
  const [data, setData] = useState<FounderDashboardDTO | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    api
      .getFounderDashboard(window)
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load founder dashboard"));
  }, [window]);

  const exportJson = () => {
    if (!data) return;
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `mitro-aggregates-${data.window}-${data.generatedAt.slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportCsv = () => {
    if (!data) return;
    const rows: [string, string | number][] = [
      ["window", data.window],
      ["generated_at", data.generatedAt],
      ["signups", data.kpis.signups],
      ["activated_ever", data.kpis.activatedEver],
      ["activated_under_60s", data.kpis.activatedUnder60s],
      ["dau", data.kpis.dau],
      ["wau", data.kpis.wau],
      ["calls_made", data.kpis.callsMade],
      ["questions_created", data.kpis.questionsCreated],
      ["questions_resolved", data.kpis.questionsResolved],
      ["median_hours_to_resolve", data.kpis.medianHoursToResolve ?? ""],
      ["overdue_backlog", data.kpis.overdueBacklog],
      ["flash_calls", data.kpis.flashCalls],
      ["share_clicks", data.viral.shareClicks],
      ["share_landings", data.viral.shareLandings],
      ["invite_landings", data.viral.inviteLandings],
      ["invite_joins", data.viral.inviteJoins],
      ["d1_returned", data.retention.d1Returned],
      ["d1_eligible", data.retention.d1Eligible],
      ["d7_returned", data.retention.d7Returned],
      ["d7_eligible", data.retention.d7Eligible],
      ["reports_submitted", data.trustOps.reportsSubmitted],
      ["reports_reviewed", data.trustOps.reportsReviewed],
      ["auto_hides", data.trustOps.autoHides],
      ["disputes_opened", data.trustOps.disputesOpened],
    ];
    const csv = ["metric,value", ...rows.map(([k, v]) => `${k},${v}`)].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `mitro-aggregates-${data.window}-${data.generatedAt.slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section style={{ display: "grid", gap: 16, marginBottom: 22 }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <div>
          <h3 style={{ margin: 0 }}>Founder Dashboard (Aggregates Only)</h3>
          <span className="muted-text" style={{ fontSize: 12.5 }}>
            Exact sample sizes (n) shown beside every percentage · zero user, reporter, or private-circle identities.
          </span>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <div className="home__tabs" role="tablist" aria-label="Dashboard window">
            {WINDOWS.map((w) => (
              <button
                key={w.value}
                type="button"
                role="tab"
                aria-selected={window === w.value}
                className={window === w.value ? "is-active" : ""}
                onClick={() => setWindow(w.value)}
              >
                {w.label}
              </button>
            ))}
          </div>
          <button type="button" className="btn btn--ghost" style={{ padding: "6px 10px", fontSize: 12 }} disabled={!data} onClick={exportCsv}>
            Export CSV
          </button>
          <button type="button" className="btn btn--ghost" style={{ padding: "6px 10px", fontSize: 12 }} disabled={!data} onClick={exportJson}>
            Export JSON
          </button>
        </div>
      </div>

      {error && <p className="error-text">{error}</p>}
      {!data ? (
        <p className="muted-text">Loading founder metrics…</p>
      ) : (
        <>
          <div className="stat-tiles">
            <div className="stat-tile">
              <div className="stat-tile__value">{data.kpis.signups}</div>
              <div className="stat-tile__label">Signups</div>
            </div>
            <div className="stat-tile">
              <div className="stat-tile__value" style={{ fontSize: 18 }}>
                {fmtPctWithN(data.kpis.activationRatePct, data.kpis.activatedEver, data.kpis.signups)}
              </div>
              <div className="stat-tile__label">Activated (any first call · {data.kpis.starterCallsMade} starter)</div>
            </div>
            <div className="stat-tile">
              <div className="stat-tile__value" style={{ fontSize: 18 }}>
                {fmtPctWithN(data.kpis.activationUnder60sPct, data.kpis.activatedUnder60s, data.kpis.signups)}
              </div>
              <div className="stat-tile__label">First call &lt;60s</div>
            </div>
            <div className="stat-tile">
              <div className="stat-tile__value">
                {data.kpis.dau} / {data.kpis.wau}
              </div>
              <div className="stat-tile__label">DAU / WAU</div>
            </div>
            <div className="stat-tile">
              <div className="stat-tile__value">{data.kpis.callsMade}</div>
              <div className="stat-tile__label">
                Calls ({data.kpis.callsPerActiveUser !== null ? `${data.kpis.callsPerActiveUser}/active` : "—"})
              </div>
            </div>
            <div className="stat-tile">
              <div className="stat-tile__value">
                {data.kpis.questionsCreated} / {data.kpis.questionsResolved}
              </div>
              <div className="stat-tile__label">Created / Resolved</div>
            </div>
            <div className="stat-tile">
              <div className="stat-tile__value" style={{ fontSize: 18 }}>
                {fmtResolveMedian(data.kpis.medianMinutesToResolve, data.kpis.questionsResolved)}
              </div>
              <div className="stat-tile__label">Window resolve median ({data.kpis.overdueBacklog} overdue)</div>
            </div>
            <div className="stat-tile">
              <div className="stat-tile__value" style={{ fontSize: 18 }}>
                {fmtPctWithN(data.kpis.flashViewToCallPct, data.kpis.flashCallEvents, data.kpis.flashViews)}
              </div>
              <div className="stat-tile__label">
                Flash view → call (events: {data.kpis.flashCallEvents}/{data.kpis.flashViews} · DB flash votes: {data.kpis.flashCalls})
              </div>
            </div>
            <div className="stat-tile">
              <div className="stat-tile__value" style={{ fontSize: 18 }}>
                {data.kpis.avgQuestionQuality !== null ? `${data.kpis.avgQuestionQuality}/5 (n=${data.kpis.ratedQuestionCount})` : `— (n=0)`}
              </div>
              <div className="stat-tile__label">Question quality (mean 1–5★ rating · all-time)</div>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 14 }}>
            <div className="card">
              <h4 style={{ margin: "0 0 4px" }}>Signup Cohort Funnel (sequential, {data.window})</h4>
              <p className="muted-text" style={{ margin: "0 0 10px", fontSize: 12 }}>
                Tracked unique visitors (anonId) in window: <strong className="num">{data.kpis.trackedVisitors}</strong> (shown separately from DB signup cohort).
              </p>
              <table className="leaderboard-table" style={{ fontSize: 13 }}>
                <thead>
                  <tr>
                    <th>Step</th>
                    <th>n</th>
                    <th>% of Signup</th>
                    <th>% of Prev</th>
                  </tr>
                </thead>
                <tbody>
                  {data.funnel.map((row) => (
                    <tr key={row.step}>
                      <td>
                        <div>{row.step}</div>
                        {row.note && <div className="muted-text" style={{ fontSize: 11 }}>{row.note}</div>}
                      </td>
                      <td className="num">{row.count}</td>
                      <td className="num">{row.pctOfTop !== null ? `${row.pctOfTop}%` : "—"}</td>
                      <td className="num">{row.pctOfPrev !== null ? `${row.pctOfPrev}%` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="card" style={{ display: "grid", gap: 12, alignContent: "start" }}>
              <div>
                <h4 style={{ margin: "0 0 8px" }}>Viral &amp; Sharing</h4>
                <div style={{ fontSize: 13, display: "grid", gap: 4 }}>
                  <div>Share clicks: <strong className="num">{data.viral.shareClicks}</strong></div>
                  <div>Share / Invite landings: <strong className="num">{data.viral.shareLandings}</strong> / <strong className="num">{data.viral.inviteLandings}</strong></div>
                  <div>Invite joins: <strong className="num">{data.viral.inviteJoins}</strong></div>
                  <div>Viral coeff estimate: <strong className="num">{data.viral.viralCoeffEstimate ?? "—"}</strong></div>
                </div>
              </div>

              <div>
                <h4 style={{ margin: "0 0 8px" }}>Retention Cohorts</h4>
                <div style={{ fontSize: 13, display: "grid", gap: 6 }}>
                  <div>
                    D1 return: <strong className="num">{fmtPctWithN(data.retention.d1Pct, data.retention.d1Returned, data.retention.d1Eligible)}</strong>
                    <div className="muted-text" style={{ fontSize: 11.5 }}>
                      {data.retention.d1CohortLabel} · {data.retention.d1ImmatureCount} too recent
                    </div>
                  </div>
                  <div>
                    D7 return: <strong className="num">{fmtPctWithN(data.retention.d7Pct, data.retention.d7Returned, data.retention.d7Eligible)}</strong>
                    <div className="muted-text" style={{ fontSize: 11.5 }}>
                      {data.retention.d7CohortLabel} · {data.retention.d7ImmatureCount} too recent
                    </div>
                  </div>
                </div>
              </div>

              <div>
                <h4 style={{ margin: "0 0 8px" }}>Trust &amp; Ops</h4>
                <div style={{ fontSize: 13, display: "grid", gap: 4 }}>
                  <div>Reports submitted / reviewed: <strong className="num">{data.trustOps.reportsSubmitted}</strong> / <strong className="num">{data.trustOps.reportsReviewed}</strong></div>
                  <div>Auto-hides: <strong className="num">{data.trustOps.autoHides}</strong> · Disputes: <strong className="num">{data.trustOps.disputesOpened}</strong></div>
                  <div>Overdue resolution backlog: <strong className="num">{data.trustOps.overdueBacklog}</strong></div>
                </div>
              </div>
            </div>
          </div>

          {data.topCategories.length > 0 && (
            <div className="card">
              <h4 style={{ marginTop: 0 }}>Top Categories by Public Calls</h4>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {data.topCategories.map((c) => (
                  <span key={c.category} className="league-badge league-badge--offseason">
                    {c.category}: {c.calls}
                  </span>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
