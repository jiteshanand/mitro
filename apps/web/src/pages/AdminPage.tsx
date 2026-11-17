import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { QuestionSummaryDTO, AdminAnalyticsDTO, ReportDTO, SuspiciousSignupDTO } from "@predictor/shared";
import { api } from "../lib/api.js";
import { DisputeQueue } from "../components/DisputeQueue.js";
import { YesNoBadges } from "../components/YesNoBadges.js";
import { CategoryTag } from "../components/CategoryTag.js";
import { formatCloses } from "../lib/time.js";

function ModerationTab() {
  const [pending, setPending] = useState<QuestionSummaryDTO[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  const load = () => {
    api
      .listQuestions({ status: "PENDING" })
      .then(setPending)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load"));
  };

  useEffect(load, []);

  const approve = async (id: string) => {
    try {
      await api.approveQuestion(id);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
    }
  };

  const confirmReject = async (id: string) => {
    if (!rejectReason.trim()) return;
    try {
      await api.rejectQuestion(id, rejectReason.trim());
      setRejectingId(null);
      setRejectReason("");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
    }
  };

  return (
    <div>
      {error && <p className="error-text">{error}</p>}
      {pending.length === 0 && <p className="muted-text">Nothing pending review.</p>}
      <div className="question-list">
        {pending.map((q) => (
          <div key={q.id} className="card">
            <p className="question-card__title">{q.title}</p>
            <div className="question-card__meta" style={{ marginBottom: 12 }}>
              <span>{q.category}</span>
              <span>· submitted by {q.author.displayName}</span>
            </div>
            {rejectingId === q.id ? (
              <div>
                <textarea
                  placeholder="Why is this being rejected?"
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  style={{ width: "100%" }}
                />
                <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                  <button className="btn" onClick={() => confirmReject(q.id)} disabled={!rejectReason.trim()}>
                    Confirm reject
                  </button>
                  <button className="btn btn--ghost" onClick={() => setRejectingId(null)}>
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button className="btn" onClick={() => approve(q.id)}>
                  Approve
                </button>
                <button className="btn btn--ghost" onClick={() => setRejectingId(q.id)}>
                  Reject
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function DisputesTab() {
  return <DisputeQueue load={api.listDisputes} uphold={api.upholdDispute} dismiss={api.dismissDispute} />;
}

function ReportsTab() {
  const [reports, setReports] = useState<ReportDTO[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    api
      .listReports()
      .then(setReports)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load"));
  };

  useEffect(load, []);

  const act = async (id: string, action: "dismiss" | "action") => {
    try {
      if (action === "dismiss") await api.dismissReport(id);
      else await api.actionReport(id);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
    }
  };

  return (
    <div>
      {error && <p className="error-text">{error}</p>}
      {reports.length === 0 && <p className="muted-text">No pending reports.</p>}
      <div className="question-list">
        {reports.map((r) => (
          <div key={r.id} className="card">
            <span className="status-pill">{r.targetType}</span>
            <p className="question-card__title" style={{ marginTop: 8 }}>
              {r.targetPreview}
            </p>
            <p className="muted-text">
              Reported by {r.reporter.displayName}: {r.reason}
            </p>
            {r.targetType === "QUESTION" ? (
              <a href={`/questions/${r.targetId}`} target="_blank" rel="noreferrer">
                Open question →
              </a>
            ) : null}
            <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
              <button className="btn btn--ghost" onClick={() => act(r.id, "dismiss")}>
                Dismiss
              </button>
              <button className="btn" onClick={() => act(r.id, "action")}>
                Mark actioned
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function MiniQuestionRow({ q }: { q: QuestionSummaryDTO }) {
  return (
    <div className="card">
      <p className="question-card__title" style={{ marginBottom: 8 }}>
        {q.title}
      </p>
      <div className="question-card__row" style={{ marginTop: 0 }}>
        <YesNoBadges yesWeightedPct={q.aggregate.yesWeightedPct} outcomes={q} />
        <span className="muted-text">
          {q.aggregate.totalVotes} vote{q.aggregate.totalVotes === 1 ? "" : "s"}
        </span>
      </div>
      <div className="question-card__tags" style={{ marginTop: 8 }}>
        <CategoryTag category={q.category} />
        <span className="muted-text">{formatCloses(q.closesAt)}</span>
      </div>
    </div>
  );
}

function AnalyticsTab() {
  const [data, setData] = useState<AdminAnalyticsDTO | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getAdminAnalytics()
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load analytics"));
  }, []);

  if (error) return <p className="error-text">{error}</p>;
  if (!data) return <p className="muted-text">Loading…</p>;

  return (
    <div>
      <div className="stat-tiles">
        <div className="stat-tile">
          <div className="stat-tile__value">{data.totalUsers}</div>
          <div className="stat-tile__label">Users</div>
        </div>
        <div className="stat-tile">
          <div className="stat-tile__value">{data.totalVotes}</div>
          <div className="stat-tile__label">Votes cast</div>
        </div>
        <div className="stat-tile">
          <div className="stat-tile__value">{data.approvalRate.toFixed(0)}%</div>
          <div className="stat-tile__label">Approval rate</div>
        </div>
        <div className="stat-tile">
          <div className="stat-tile__value">{data.totalsByStatus.OPEN}</div>
          <div className="stat-tile__label">Open questions</div>
        </div>
        <div className="stat-tile">
          <div className="stat-tile__value">{data.totalsByStatus.PENDING}</div>
          <div className="stat-tile__label">Pending review</div>
        </div>
        <div className="stat-tile">
          <div className="stat-tile__value">{data.totalsByStatus.RESOLVED}</div>
          <div className="stat-tile__label">Resolved</div>
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Questions by category</h3>
        {data.categoryBreakdown.length === 0 ? (
          <p className="muted-text">No approved questions yet.</p>
        ) : (
          <table className="leaderboard-table">
            <thead>
              <tr>
                <th>Category</th>
                <th>Questions</th>
              </tr>
            </thead>
            <tbody>
              {data.categoryBreakdown.map((c) => (
                <tr key={c.category}>
                  <td>{c.category}</td>
                  <td>{c.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <h3>Most contested (near 50/50)</h3>
      {data.mostContested.length === 0 ? (
        <p className="muted-text">No open questions with enough votes yet.</p>
      ) : (
        <div className="question-list">
          {data.mostContested.map((q) => (
            <MiniQuestionRow key={q.id} q={q} />
          ))}
        </div>
      )}

      <h3>Overdue for resolution</h3>
      {data.overdue.length === 0 ? (
        <p className="muted-text">Nothing overdue — all closed questions have been resolved.</p>
      ) : (
        <div className="question-list">
          {data.overdue.map((q) => (
            <MiniQuestionRow key={q.id} q={q} />
          ))}
        </div>
      )}
    </div>
  );
}

const RISK_FLAG_LABELS: Record<string, string> = {
  ip_burst: "Several signups from one network",
  email_alias: "Email uses a +alias",
  odd_name: "Random-looking name",
};

function SignupsTab() {
  const [rows, setRows] = useState<SuspiciousSignupDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.listSuspiciousSignups().then(setRows).catch((err) => setError(err instanceof Error ? err.message : "Failed to load"));
  }, []);

  if (error) return <p className="error-text">{error}</p>;
  if (!rows) return <p className="muted-text">Loading…</p>;
  if (rows.length === 0) return <p className="muted-text">No suspicious signups. 🎉</p>;

  return (
    <div className="card">
      <p className="muted-text" style={{ marginTop: 0 }}>
        Accounts whose signup tripped an abuse signal. Nothing is blocked automatically; this is for review.
      </p>
      <div style={{ overflowX: "auto" }}>
        <table className="leaderboard-table">
          <thead>
            <tr>
              <th>User</th>
              <th>Signals</th>
              <th>Network</th>
              <th>Activity</th>
              <th>Joined</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((u) => (
              <tr key={u.id}>
                <td>
                  <Link to={`/u/${u.id}`}>{u.displayName}</Link>
                  <div className="muted-text" style={{ fontSize: 12 }}>
                    {u.email} {u.emailVerified ? "✓" : "(unverified)"}
                  </div>
                </td>
                <td>{u.riskFlags.map((f) => RISK_FLAG_LABELS[f] ?? f).join(", ")}</td>
                <td className="muted-text">{u.signupIp ?? "–"}</td>
                <td className="muted-text">
                  {u.voteCount} votes · {u.questionCount} questions
                </td>
                <td className="muted-text">{new Date(u.createdAt).toLocaleDateString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AdminPage() {
  const [tab, setTab] = useState<"moderation" | "disputes" | "reports" | "analytics" | "signups">("moderation");

  return (
    <div>
      <h2>Admin</h2>
      <div className="admin-tabs">
        <button className={tab === "moderation" ? "is-active" : ""} onClick={() => setTab("moderation")}>
          Moderation
        </button>
        <button className={tab === "disputes" ? "is-active" : ""} onClick={() => setTab("disputes")}>
          Disputes
        </button>
        <button className={tab === "reports" ? "is-active" : ""} onClick={() => setTab("reports")}>
          Reports
        </button>
        <button className={tab === "analytics" ? "is-active" : ""} onClick={() => setTab("analytics")}>
          Analytics
        </button>
        <button className={tab === "signups" ? "is-active" : ""} onClick={() => setTab("signups")}>
          Signups
        </button>
      </div>
      {tab === "moderation" && <ModerationTab />}
      {tab === "disputes" && <DisputesTab />}
      {tab === "reports" && <ReportsTab />}
      {tab === "analytics" && <AnalyticsTab />}
      {tab === "signups" && <SignupsTab />}
    </div>
  );
}
