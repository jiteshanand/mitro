import { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { FounderDashboardDTO, FounderWindow } from "@mitro/shared";
import { api } from "../../lib/api.js";

const WINDOWS: { value: FounderWindow; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "7d", label: "7d" },
  { value: "28d", label: "28d" },
  { value: "90d", label: "90d" },
  { value: "all", label: "All time" },
];

type SeriesKey = "signups" | "firstCalls" | "calls" | "shares" | "circleJoins";
const SERIES_META: { key: SeriesKey; label: string; color: string }[] = [
  { key: "signups", label: "Signups", color: "#2563eb" },
  { key: "firstCalls", label: "First calls", color: "#10b981" },
  { key: "calls", label: "All calls", color: "#8b5cf6" },
  { key: "shares", label: "Shares/Invites", color: "#f59e0b" },
  { key: "circleJoins", label: "Circle joins", color: "#ec4899" },
];

function fmtPctWithN(pct: number | null, num: number, den: number): { main: string; sub: string; smallN: boolean } {
  const smallN = den > 0 && den < 30;
  if (pct === null || den === 0) return { main: `0 / ${den}`, sub: "n=0", smallN: false };
  if (smallN) return { main: `${num}/${den}`, sub: `${pct}% (small n)`, smallN: true };
  return { main: `${pct}%`, sub: `${num}/${den}`, smallN: false };
}

function fmtDelta(current: number, prev: number | null | undefined): string | null {
  if (prev === null || prev === undefined) return null;
  const diff = current - prev;
  if (diff === 0) return "0 vs prev";
  return `${diff > 0 ? "+" : ""}${diff} vs prev`;
}

function fmtResolveMedian(mins: number | null, resolvedCount: number): string {
  if (mins === null || resolvedCount === 0) return `— (n=0)`;
  if (mins > 0 && mins < 1) return `<1m (n=${resolvedCount})`;
  if (mins < 60) return `${Math.round(mins * 10) / 10}m (n=${resolvedCount})`;
  return `${(mins / 60).toFixed(1)}h (n=${resolvedCount})`;
}

function heatBg(pct: number | null): string {
  if (pct === null) return "var(--surface-2)";
  if (pct >= 40) return "rgba(16, 185, 129, 0.34)";
  if (pct >= 20) return "rgba(16, 185, 129, 0.20)";
  if (pct > 0) return "rgba(16, 185, 129, 0.10)";
  return "rgba(148, 163, 184, 0.10)";
}

export function FounderDashboard() {
  const [window, setWindow] = useState<FounderWindow>("7d");
  const [data, setData] = useState<FounderDashboardDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [visibleSeries, setVisibleSeries] = useState<Record<SeriesKey, boolean>>({
    signups: true,
    firstCalls: true,
    calls: true,
    shares: true,
    circleJoins: false,
  });

  useEffect(() => {
    setError(null);
    api
      .getFounderDashboard(window)
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load founder dashboard"));
  }, [window]);

  const biggestDrop = useMemo(() => {
    if (!data || data.funnel.length < 2) return null;
    let worst: { from: string; to: string; lost: number; pctLost: number } | null = null;
    for (let i = 1; i < data.funnel.length; i++) {
      const prev = data.funnel[i - 1];
      const curr = data.funnel[i];
      if (prev.count === 0) continue;
      const lost = Math.max(0, prev.count - curr.count);
      const pctLost = Math.round((lost / prev.count) * 100);
      if (!worst || lost > worst.lost) worst = { from: prev.step, to: curr.step, lost, pctLost };
    }
    return worst && worst.lost > 0 ? worst : null;
  }, [data]);

  const exportJson = () => {
    if (!data) return;
    const payload = {
      _meta: {
        window: data.window,
        generatedAt: data.generatedAt,
        privacy: "Aggregates only — zero user, reporter, or private-circle identities.",
        definitions: "Sequential signup cohort funnel; immature retention cells marked mature:false; flash view->call uses flash_call_cast/flash_view.",
      },
      ...data,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `mitro-founder-dashboard-${data.window}-${data.generatedAt.slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportCsv = () => {
    if (!data) return;
    const header = [
      `# Mitro Founder Dashboard (Aggregates Only)`,
      `# Window: ${data.window} | Generated: ${data.generatedAt}`,
      `# Definitions: Sequential signup cohort funnel; immature retention excluded; flash view->call = flash_call_cast/flash_view`,
      `metric,value`,
    ];
    const rows: [string, string | number][] = [
      ["signups", data.kpis.signups],
      ["activated_ever", data.kpis.activatedEver],
      ["activated_under_60s", data.kpis.activatedUnder60s],
      ["dau", data.kpis.dau],
      ["wau", data.kpis.wau],
      ["calls_made", data.kpis.callsMade],
      ["questions_created", data.kpis.questionsCreated],
      ["questions_resolved", data.kpis.questionsResolved],
      ["median_minutes_to_resolve", data.kpis.medianMinutesToResolve ?? ""],
      ["overdue_backlog", data.kpis.overdueBacklog],
      ["flash_views", data.kpis.flashViews],
      ["flash_call_events", data.kpis.flashCallEvents],
      ["flash_db_votes", data.kpis.flashCalls],
      ["avg_question_quality", data.kpis.avgQuestionQuality ?? ""],
      ["total_circles", data.circlesHealth.totalCircles],
      ["active_circles_28d", data.circlesHealth.activeCircles],
      ["share_clicks", data.viral.shareClicks],
      ["invite_joins", data.viral.inviteJoins],
    ];
    const csv = [...header, ...rows.map(([k, v]) => `${k},${v}`)].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `mitro-founder-dashboard-${data.window}-${data.generatedAt.slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const act = data ? fmtPctWithN(data.kpis.activationRatePct, data.kpis.activatedEver, data.kpis.signups) : null;
  const act60 = data ? fmtPctWithN(data.kpis.activationUnder60sPct, data.kpis.activatedUnder60s, data.kpis.signups) : null;
  const flashV2C = data ? fmtPctWithN(data.kpis.flashViewToCallPct, data.kpis.flashCallEvents, data.kpis.flashViews) : null;
  const maxFunnel = data ? Math.max(1, ...data.funnel.map((f) => f.count)) : 1;
  const viralSteps = data
    ? [
        { label: "Share / invite clicks", count: data.viral.shareClicks },
        { label: "Share + invite landings", count: data.viral.shareLandings + data.viral.inviteLandings },
        { label: "Signups via share/invite", count: data.viral.signupsFromShareOrInvite },
        { label: "Circle invite joins", count: data.viral.inviteJoins },
      ]
    : [];
  const maxViral = Math.max(1, ...viralSteps.map((s) => s.count));
  const maxFlash = data ? Math.max(1, ...data.flashFunnel.map((s) => s.count)) : 1;

  return (
    <section style={{ display: "grid", gap: 18, marginBottom: 24 }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <div>
          <h3 style={{ margin: 0 }}>Founder Visual Dashboard (Aggregates Only)</h3>
          <span className="muted-text" style={{ fontSize: 12.5 }}>
            Window: <strong>{window}</strong> · Last updated {data ? new Date(data.generatedAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : "—"} · Small-n (&lt;30) highlights counts prominently.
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
        <p className="muted-text">Loading visual dashboard…</p>
      ) : (
        <>
          {/* 1. KPI Strip with Previous-Period Deltas & Small-n Honesty */}
          <div className="stat-tiles">
            <div className="stat-tile">
              <div className="stat-tile__value">{data.kpis.signups}</div>
              <div className="stat-tile__label">
                Signups {fmtDelta(data.kpis.signups, data.previousPeriod?.signups) && `(${fmtDelta(data.kpis.signups, data.previousPeriod?.signups)})`}
              </div>
            </div>
            <div className="stat-tile">
              <div className="stat-tile__value" style={{ fontSize: 19 }}>{act?.main}</div>
              <div className="stat-tile__label">
                Activated · <span className="muted-text">{act?.sub}</span>
              </div>
            </div>
            <div className="stat-tile">
              <div className="stat-tile__value" style={{ fontSize: 19 }}>{act60?.main}</div>
              <div className="stat-tile__label">
                First call &lt;60s · <span className="muted-text">{act60?.sub}</span>
              </div>
            </div>
            <div className="stat-tile">
              <div className="stat-tile__value">{data.kpis.dau} / {data.kpis.wau}</div>
              <div className="stat-tile__label">DAU / WAU (rolling 24h / 7d)</div>
            </div>
            <div className="stat-tile">
              <div className="stat-tile__value">{data.kpis.callsMade}</div>
              <div className="stat-tile__label">
                Calls {fmtDelta(data.kpis.callsMade, data.previousPeriod?.callsMade) && `(${fmtDelta(data.kpis.callsMade, data.previousPeriod?.callsMade)})`}
              </div>
            </div>
            <div className="stat-tile">
              <div className="stat-tile__value">{data.kpis.questionsCreated} / {data.kpis.questionsResolved}</div>
              <div className="stat-tile__label">Created / Resolved ({window})</div>
            </div>
            <div className="stat-tile">
              <div className="stat-tile__value" style={{ fontSize: 18 }}>
                {fmtResolveMedian(data.kpis.medianMinutesToResolve, data.kpis.questionsResolved)}
              </div>
              <div className="stat-tile__label">
                Resolve median · <span style={{ color: data.kpis.overdueBacklog > 0 ? "#b91c1c" : undefined }}>{data.kpis.overdueBacklog} overdue</span>
              </div>
            </div>
            <div className="stat-tile">
              <div className="stat-tile__value" style={{ fontSize: 19 }}>{flashV2C?.main}</div>
              <div className="stat-tile__label">
                Flash view→call · <span className="muted-text">{flashV2C?.sub}</span>
              </div>
            </div>
            <div className="stat-tile">
              <div className="stat-tile__value" style={{ fontSize: 18 }}>
                {data.kpis.avgQuestionQuality !== null ? `${data.kpis.avgQuestionQuality}/5` : "—"}
              </div>
              <div className="stat-tile__label">Quality (mean 1–5★ · n={data.kpis.ratedQuestionCount})</div>
            </div>
          </div>

          {/* 2. Horizontal Activation Funnel Bars + Biggest Drop-Off Callout */}
          <div className="card" style={{ display: "grid", gap: 12 }}>
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
              <div>
                <h4 style={{ margin: 0 }}>Activation Funnel (Sequential Signup Cohort · {data.window})</h4>
                <span className="muted-text" style={{ fontSize: 12 }}>
                  Tracked unique visitors (anonId): <strong className="num">{data.kpis.trackedVisitors}</strong> (shown separately from DB signup cohort). Never exceeds 100% of previous step.
                </span>
              </div>
              {biggestDrop && (
                <span className="league-badge league-badge--upcoming">
                  Biggest drop-off: {biggestDrop.from} → {biggestDrop.to} (−{biggestDrop.lost}, −{biggestDrop.pctLost}%)
                </span>
              )}
            </div>
            <div style={{ display: "grid", gap: 10 }}>
              {data.funnel.map((row) => {
                const widthPct = Math.max(row.count > 0 ? 4 : 0, Math.round((row.count / maxFunnel) * 100));
                return (
                  <div key={row.step} style={{ display: "grid", gap: 4 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, gap: 8, flexWrap: "wrap" }}>
                      <span>
                        <strong>{row.step}</strong>{" "}
                        {row.note && <span className="muted-text" style={{ fontSize: 11.5 }}>— {row.note}</span>}
                      </span>
                      <span className="num">
                        <strong>{row.count}</strong>
                        <span className="muted-text" style={{ marginLeft: 8, fontSize: 12 }}>
                          {row.pctOfPrev !== null ? `${row.pctOfPrev}% prev` : "—"} · {row.pctOfTop !== null ? `${row.pctOfTop}% signup` : "—"}
                        </span>
                      </span>
                    </div>
                    <div style={{ height: 10, borderRadius: 999, background: "var(--surface-2)", overflow: "hidden" }}>
                      <div style={{ height: "100%", width: `${widthPct}%`, borderRadius: 999, background: "#2563eb", transition: "width 0.25s ease" }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 3. Daily Growth Trend Line Chart */}
          <div className="card">
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 12 }}>
              <div>
                <h4 style={{ margin: 0 }}>Daily Growth Trend ({data.dailyTrend.length}d)</h4>
                <span className="muted-text" style={{ fontSize: 12 }}>Toggle series on/off · hover for exact daily counts</span>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {SERIES_META.map((s) => (
                  <button
                    key={s.key}
                    type="button"
                    className={visibleSeries[s.key] ? "btn btn--primary" : "btn btn--ghost"}
                    style={{
                      padding: "4px 9px",
                      fontSize: 11.5,
                      ...(visibleSeries[s.key] ? { background: s.color, borderColor: s.color } : {}),
                    }}
                    onClick={() => setVisibleSeries((prev) => ({ ...prev, [s.key]: !prev[s.key] }))}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
            <div style={{ width: "100%", height: 240 }}>
              <ResponsiveContainer>
                <LineChart data={data.dailyTrend} margin={{ top: 6, right: 14, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  {SERIES_META.filter((s) => visibleSeries[s.key]).map((s) => (
                    <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={s.color} strokeWidth={2} dot={{ r: 2.5 }} />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* 4. Retention Cohort Heatmap (D1 / D3 / D7 / D14 / D28) */}
          <div className="card">
            <h4 style={{ margin: "0 0 4px" }}>Retention Cohort Heatmap (Weekly Signups · D1 / D3 / D7 / D14 / D28)</h4>
            <p className="muted-text" style={{ margin: "0 0 10px", fontSize: 12 }}>
              Immature cells are greyed &ldquo;Not mature&rdquo; and never shown as 0%. D1 ({data.retention.d1CohortLabel}):{" "}
              <strong>{data.retention.d1Returned}/{data.retention.d1Eligible}</strong> · D7 ({data.retention.d7CohortLabel}):{" "}
              <strong>{data.retention.d7Returned}/{data.retention.d7Eligible}</strong>.
            </p>
            {data.retentionHeatmap.length === 0 ? (
              <p className="muted-text">No signup cohorts in the last 6 weeks yet.</p>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table className="leaderboard-table" style={{ fontSize: 12.5 }}>
                  <thead>
                    <tr>
                      <th>Signup Cohort</th>
                      <th>Size (N)</th>
                      <th>D1</th>
                      <th>D3</th>
                      <th>D7</th>
                      <th>D14</th>
                      <th>D28</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.retentionHeatmap.map((row) => (
                      <tr key={row.cohortLabel}>
                        <td style={{ whiteSpace: "nowrap", fontWeight: 600 }}>{row.cohortLabel}</td>
                        <td className="num">{row.cohortSize}</td>
                        {row.cells.map((c) => (
                          <td
                            key={c.day}
                            className="num"
                            style={{
                              background: c.mature ? heatBg(c.pct) : "var(--surface-2)",
                              color: c.mature ? "var(--text-primary)" : "var(--text-muted)",
                              textAlign: "center",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {c.mature ? `${c.pct ?? 0}% (${c.returned}/${c.eligible})` : "Not mature"}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* 5 & 6. Viral Loop + Flash Funnel Stepped Bars */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))", gap: 14 }}>
            <div className="card" style={{ display: "grid", gap: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                <h4 style={{ margin: 0 }}>Viral Loop ({data.window})</h4>
                <span className="league-badge league-badge--offseason">
                  K-est: {data.viral.viralCoeffEstimate ?? "—"} (share signups / signups)
                </span>
              </div>
              {viralSteps.map((s) => (
                <div key={s.label} style={{ display: "grid", gap: 3 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5 }}>
                    <span>{s.label}</span>
                    <strong className="num">{s.count}</strong>
                  </div>
                  <div style={{ height: 8, borderRadius: 999, background: "var(--surface-2)", overflow: "hidden" }}>
                    <div style={{ height: "100%", width: `${Math.max(s.count > 0 ? 5 : 0, Math.round((s.count / maxViral) * 100))}%`, background: "#f59e0b", borderRadius: 999 }} />
                  </div>
                </div>
              ))}
            </div>

            <div className="card" style={{ display: "grid", gap: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                <h4 style={{ margin: 0 }}>Flash Funnel ({data.window})</h4>
                <span className="league-badge league-badge--live">
                  DB flash votes: {data.kpis.flashCalls} ({data.kpis.flashSharePct ?? 0}% of calls)
                </span>
              </div>
              {data.flashFunnel.map((s) => (
                <div key={s.step} style={{ display: "grid", gap: 3 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5 }}>
                    <span>{s.step}</span>
                    <strong className="num">{s.count}</strong>
                  </div>
                  <div style={{ height: 8, borderRadius: 999, background: "var(--surface-2)", overflow: "hidden" }}>
                    <div style={{ height: "100%", width: `${Math.max(s.count > 0 ? 5 : 0, Math.round((s.count / maxFlash) * 100))}%`, background: "#10b981", borderRadius: 999 }} />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 7, 8 & 9. Overdue Histogram, Category Calls, Quality Histogram & Circles Health */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(270px, 1fr))", gap: 14 }}>
            <div className="card">
              <h4 style={{ margin: "0 0 8px" }}>Overdue Age Histogram (Live backlog: {data.kpis.overdueBacklog})</h4>
              <div style={{ width: "100%", height: 180 }}>
                <ResponsiveContainer>
                  <BarChart data={data.overdueBuckets} margin={{ top: 6, right: 10, left: -18, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis dataKey="bucket" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="count" name="Overdue questions" fill="#ef4444" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="card">
              <h4 style={{ margin: "0 0 8px" }}>Top Categories by Public Calls ({data.window})</h4>
              {data.topCategories.length === 0 ? (
                <p className="muted-text">No public calls in this window.</p>
              ) : (
                <div style={{ width: "100%", height: 180 }}>
                  <ResponsiveContainer>
                    <BarChart data={data.topCategories} margin={{ top: 6, right: 10, left: -18, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                      <XAxis dataKey="category" tick={{ fontSize: 10.5 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="calls" name="Calls" fill="#2563eb" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="card">
              <h4 style={{ margin: "0 0 8px" }}>Question Quality Distribution (All-time 1–5★)</h4>
              <div style={{ width: "100%", height: 180 }}>
                <ResponsiveContainer>
                  <BarChart data={data.qualityDistribution} margin={{ top: 6, right: 10, left: -18, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis dataKey="stars" tickFormatter={(v) => `${v}★`} tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="count" name="Ratings" fill="#8b5cf6" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="card" style={{ display: "grid", gap: 8, alignContent: "start" }}>
              <h4 style={{ margin: 0 }}>Circles Health (Aggregates Only · No Private Names)</h4>
              <div style={{ fontSize: 13, display: "grid", gap: 5 }}>
                <div>Total circles: <strong className="num">{data.circlesHealth.totalCircles}</strong> ({data.circlesHealth.circlesCreatedInWindow} created in {data.window})</div>
                <div>
                  Active circles (28d): <strong className="num">{data.circlesHealth.activeCircles}/{data.circlesHealth.totalCircles}</strong>{" "}
                  {data.circlesHealth.activeCirclesPct !== null && <span className="muted-text">({data.circlesHealth.activeCirclesPct}%)</span>}
                </div>
                <div>Avg members / circle: <strong className="num">{data.circlesHealth.avgMembersPerCircle ?? "—"}</strong></div>
                <div>Avg questions / circle: <strong className="num">{data.circlesHealth.questionsPerCircle ?? "—"}</strong></div>
                <div style={{ marginTop: 6, paddingTop: 6, borderTop: "1px solid var(--border)" }}>
                  <strong>Trust &amp; Ops ({data.window}):</strong> Reports {data.trustOps.reportsSubmitted} submitted / {data.trustOps.reportsReviewed} reviewed · Auto-hides {data.trustOps.autoHides} · Disputes {data.trustOps.disputesOpened}
                </div>
              </div>
            </div>
          </div>

          {/* Collapsible Definitions Panel */}
          <details className="card" style={{ padding: "12px 16px" }}>
            <summary style={{ cursor: "pointer", fontWeight: 700, fontSize: 13.5 }}>
              How metrics are calculated (Definitions &amp; Cohort Rules)
            </summary>
            <dl style={{ display: "grid", gap: 6, fontSize: 12.5, marginTop: 10, color: "var(--text-secondary)" }}>
              <div><strong>Tracked visitors:</strong> Distinct client <code>anonId</code> firing landing/detail views in window (kept separate from DB signup cohort).</div>
              <div><strong>Signup cohort funnel:</strong> Strictly sequential subsets of users created in the selected window: Signup → Interests picked → First call → Circle → Share → Return (D1+). Never exceeds 100% of previous step.</div>
              <div><strong>Activated / First call &lt;60s:</strong> Users in the signup cohort whose first DB vote occurred ever / within 60 seconds of <code>User.createdAt</code>.</div>
              <div><strong>D1 / D3 / D7 / D14 / D28 retention:</strong> Only users old enough to have completed the target day window are eligible; immature cohorts show &ldquo;Not mature&rdquo; rather than 0%.</div>
              <div><strong>Flash view → call vs participation:</strong> View→call = <code>flash_call_cast / flash_view</code> events; participation = DB votes on flash questions / total DB votes.</div>
              <div><strong>Question quality score:</strong> Mean 1–5★ user rating across public questions (<code>QuestionRating.rating</code>).</div>
              <div><strong>Most contested:</strong> Open public questions with ≥3 votes and a 40–60% weighted split.</div>
              <div><strong>Resolution median:</strong> Median minutes between <code>closesAt</code> and <code>resolvedAt</code>; sub-minute values display <code>&lt;1m</code>.</div>
            </dl>
          </details>
        </>
      )}
    </section>
  );
}
