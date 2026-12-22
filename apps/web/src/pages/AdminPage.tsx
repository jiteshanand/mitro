import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  leagueSchema,
  type AdminAnalyticsDTO,
  type GroupedReportDTO,
  type LeagueDTO,
  type LeagueInput,
  type ModerationActionType,
  type ModerationAuditDTO,
  type QuestionSummaryDTO,
  type ReportDTO,
  type SiteSettingKey,
  type SuspiciousSignupDTO,
} from "@mitro/shared";
import { api } from "../lib/api.js";
import { useSiteSettings } from "../lib/SiteSettingsContext.js";
import { DisputeQueue } from "../components/DisputeQueue.js";
import { ResolutionsTab } from "../components/admin/ResolutionsTab.js";
import { FounderDashboard } from "../components/admin/FounderDashboard.js";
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
  const [rows, setRows] = useState<GroupedReportDTO[]>([]);
  const [auditRows, setAuditRows] = useState<ModerationAuditDTO[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [noteByKey, setNoteByKey] = useState<Record<string, string>>({});

  const load = () => {
    api
      .getGroupedAdminReports()
      .then((res) => setRows(res.rows))
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load"));
    api
      .getModerationAudit()
      .then((res) => setAuditRows(res.rows))
      .catch(() => {});
  };

  useEffect(load, []);

  const act = async (r: GroupedReportDTO, action: ModerationActionType) => {
    const key = `${r.targetType}:${r.targetId}`;
    setBusyKey(key);
    setError(null);
    try {
      await api.applyModerationGroupAction({
        targetType: r.targetType,
        targetId: r.targetId,
        action,
        reasonCode: Object.keys(r.reasonMix)[0] ?? "POLICY",
        ...(noteByKey[key]?.trim() ? { note: noteByKey[key].trim() } : {}),
      });
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div>
      {error && <p className="error-text">{error}</p>}
      {rows.length === 0 && <p className="muted-text">No pending reports in the moderation queue.</p>}
      <div className="question-list">
        {rows.map((r) => {
          const key = `${r.targetType}:${r.targetId}`;
          const reasons = Object.entries(r.reasonMix)
            .map(([k, v]) => `${k} (${v})`)
            .join(" · ");
          return (
            <div key={key} className="card">
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <span className="status-pill">{r.targetType}</span>
                <span className="status-pill" style={{ background: r.severity === "HIGH" ? "#fee2e2" : undefined, color: r.severity === "HIGH" ? "#b91c1c" : undefined }}>
                  {r.severity} SLA
                </span>
                {r.overdue && (
                  <span className="status-pill" style={{ background: "#fef3c7", color: "#b45309" }}>
                    &gt;24h OVERDUE
                  </span>
                )}
                {r.isHidden && <span className="status-pill">Hidden</span>}
                {r.hasOpenDispute && <span className="status-pill">Has open dispute</span>}
                <span className="muted-text" style={{ fontSize: 12.5 }}>
                  {r.reporterCount} distinct reporter{r.reporterCount === 1 ? "" : "s"}
                </span>
              </div>

              <p className="question-card__title" style={{ marginTop: 8 }}>
                {r.currentContent ?? "(removed)"}
              </p>
              <p className="muted-text" style={{ fontSize: 13 }}>
                Reasons: {reasons}
              </p>
              {r.notes.length > 0 && (
                <p className="muted-text" style={{ fontSize: 12.5 }}>
                  Notes: {r.notes.join(" | ")}
                </p>
              )}
              {r.snapshot && (
                <details style={{ marginBottom: 8, fontSize: 12.5 }}>
                  <summary style={{ cursor: "pointer" }}>View server snapshot at report time</summary>
                  <pre style={{ whiteSpace: "pre-wrap", fontSize: 11.5, marginTop: 6 }}>
                    {JSON.stringify(r.snapshot, null, 2)}
                  </pre>
                </details>
              )}
              {r.author && (
                <p className="muted-text" style={{ fontSize: 12.5 }}>
                  Author: <strong>{r.author.displayName}</strong> · {r.author.totalCalls} calls · {r.author.points} pts ·{" "}
                  {r.author.priorReports} prior reports · {r.author.priorActions} prior actions
                </p>
              )}
              {r.targetUrl && (
                <a href={r.targetUrl} target="_blank" rel="noreferrer" style={{ fontSize: 13 }}>
                  Open target →
                </a>
              )}

              <input
                type="text"
                placeholder="Optional audit note…"
                value={noteByKey[key] ?? ""}
                onChange={(e) => setNoteByKey((m) => ({ ...m, [key]: e.target.value }))}
                style={{ width: "100%", marginTop: 8, marginBottom: 8 }}
              />

              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {(
                  [
                    ["DISMISS", "Dismiss"],
                    ["HIDE", "Hide"],
                    ["DELETE", "Delete"],
                    ["WARN", "Warn author"],
                    ["SUSPEND_7D", "Suspend 7d"],
                    ["SUSPEND_PERMANENT", "Suspend perm"],
                    ["RESTORE", "Restore"],
                  ] as [ModerationActionType, string][]
                ).map(([action, label]) => (
                  <button
                    key={action}
                    type="button"
                    className={action === "DISMISS" || action === "RESTORE" ? "btn btn--ghost" : "btn"}
                    disabled={busyKey === key}
                    onClick={() => act(r, action)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <section className="card" style={{ marginTop: 18 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <h3 style={{ margin: 0 }}>Moderation Audit Log ({auditRows.length})</h3>
          <a href="/rules#appeal" target="_blank" rel="noreferrer" style={{ fontSize: 13 }}>
            View Community Rules &amp; Appeal Form →
          </a>
        </div>
        <p className="muted-text" style={{ fontSize: 12.5, margin: "4px 0 10px" }}>
          Auto-hide threshold: 3 distinct eligible reporters (account ≥24h old with ≥1 call). Every moderator action is
          logged below.
        </p>
        {auditRows.length === 0 ? (
          <p className="muted-text" style={{ margin: 0, fontSize: 13 }}>No moderation actions logged yet.</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid var(--border)" }}>
                  <th style={{ padding: "6px 8px" }}>When</th>
                  <th style={{ padding: "6px 8px" }}>Moderator</th>
                  <th style={{ padding: "6px 8px" }}>Action</th>
                  <th style={{ padding: "6px 8px" }}>Target</th>
                  <th style={{ padding: "6px 8px" }}>Reason / Note</th>
                </tr>
              </thead>
              <tbody>
                {auditRows.map((a) => (
                  <tr key={a.id} style={{ borderBottom: "1px solid var(--border)" }}>
                    <td style={{ padding: "6px 8px", whiteSpace: "nowrap" }}>
                      {new Date(a.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "short", timeStyle: "short" })}
                    </td>
                    <td style={{ padding: "6px 8px" }}>{a.adminName}</td>
                    <td style={{ padding: "6px 8px" }}><strong>{a.action}</strong></td>
                    <td style={{ padding: "6px 8px" }}>{a.targetType} ({a.targetId.slice(0, 8)})</td>
                    <td style={{ padding: "6px 8px" }}>{a.reasonCode}{a.note ? ` · ${a.note}` : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function MiniQuestionRow({ q }: { q: QuestionSummaryDTO }) {
  return (
    <div className="card">
      <Link to={`/questions/${q.id}`} className="question-card__title" style={{ display: "block", marginBottom: 8 }}>
        {q.title}
      </Link>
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
  const [resMetrics, setResMetrics] = useState<import("@mitro/shared").ResolutionMetricsDTO | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getAdminAnalytics()
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load analytics"));
    api.getResolutionMetrics().then(setResMetrics).catch(() => {});
  }, []);

  if (error) return <p className="error-text">{error}</p>;
  if (!data) return <p className="muted-text">Loading…</p>;

  return (
    <div>
      <FounderDashboard />
      <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "20px 0 10px", flexWrap: "wrap" }}>
        <h3 style={{ margin: 0 }}>All-time platform overview</h3>
        <span className="league-badge league-badge--offseason">All-time · not filtered by Today/7d/28d above</span>
      </div>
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

      {data.funnel && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Growth funnel (last 7 days / all time)</h3>
          <div className="stat-tiles" style={{ marginBottom: 0 }}>
            {(
              [
                ["detail_view", "Detail views"],
                ["result_view", "Result views"],
                ["reveal_open", "Reveal opens"],
                ["resolved_filter_click", "Resolved filter"],
                ["share_click", "Share clicks"],
                ["share_landing_view", "Share landings"],
                ["next_call_after_result", "Next call post-result"],
                ["circle_join_after_result", "Circle join post-result"],
                ["login_prompt", "Login prompts"],
                ["login_success", "Logins"],
                ["login_success_return", "Return logins"],
                ["first_call", "First calls"],
                ["first_call_after_login", "1st call post-login"],
                ["invite_sent", "Invites sent"],
                ["invite_join_after_login", "Invite joins"],
                ["profile_view", "Profile views"],
                ["profile_share", "Profile shares"],
                ["follow_click", "Follow clicks"],
                ["challenge_click", "Challenge clicks"],
                ["privacy_toggle", "Privacy toggles"],
                ["leaderboard_profile_click", "Board → profile"],
                ["signup_after_profile", "Signup post-profile"],
                ["notification_created", "Notifs created"],
                ["notification_open", "Notif opens"],
                ["notification_deep_link_click", "Notif deep-links"],
                ["mark_all_read", "Mark all read"],
                ["mute_type", "Mute type"],
                ["mute_circle", "Mute circle"],
                ["return_after_notification", "Return post-notif"],
                ["call_after_notification", "Call post-notif"],
                ["flash_view", "Flash views"],
                ["flash_call", "Flash calls"],
                ["time_to_close_at_call", "Flash close-time"],
                ["reveal_open", "Reveal opens"],
                ["next_flash_call", "Next flash calls"],
                ["circle_join_after_flash", "Circle join post-flash"],
                ["report_submitted", "Reports filed"],
                ["report_reviewed", "Reports reviewed"],
                ["block_created", "Blocks"],
                ["mute_created", "Mutes"],
                ["auto_hide_triggered", "Auto-hides"],
                ["appeal_submitted", "Appeals"],
                ["league_list_view", "League list views"],
                ["league_view", "League views"],
                ["league_question_click", "League Q clicks"],
                ["league_follow_click", "League follows"],
                ["league_share_click", "League shares"],
                ["signup_after_league", "Signup post-league"],
                ["resolution_started", "Resolutions started"],
                ["resolved", "Resolved"],
                ["voided", "Voided"],
                ["disputed", "Disputed"],
                ["re_resolved", "Re-resolved"],
                ["time_to_resolve", "TTR logged"],
                ["signup_started", "Signup started"],
                ["signup_completed", "Signup completed"],
                ["interests_selected", "Interests picked"],
                ["starter_call_made", "Starter calls"],
                ["starter_call_skipped", "Starter skips"],
                ["time_to_first_call", "Time to 1st call"],
                ["circle_created", "Circle created"],
                ["circle_joined", "Circle joined"],
                ["circle_invited", "Circle invited"],
                ["notification_optin", "Notif opt-ins"],
              ] as const
            ).map(([key, label]) => (
              <div key={key} className="stat-tile">
                <div className="stat-tile__value">
                  {data.funnel!.last7d[key] ?? 0}
                  <span className="muted-text" style={{ fontSize: 13, fontWeight: 500 }}>
                    {" "}
                    / {data.funnel!.total[key] ?? 0}
                  </span>
                </div>
                <div className="stat-tile__label">{label}</div>
              </div>
            ))}
          </div>
        </div>
      )}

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

      <h3>Most contested (40–60% split, ≥3 votes · All-time open)</h3>
      {data.mostContested.length === 0 ? (
        <p className="muted-text">No open questions with enough votes yet.</p>
      ) : (
        <div className="question-list">
          {data.mostContested.map((q) => (
            <MiniQuestionRow key={q.id} q={q} />
          ))}
        </div>
      )}

      <h3>Resolution speed — All-time last 500 (Median &amp; p95 close → resolve)</h3>
      {resMetrics && (resMetrics.byFormat.length > 0 || resMetrics.byCategory.length > 0) ? (
        <div className="card" style={{ marginBottom: 14 }}>
          <table className="leaderboard-table" style={{ fontSize: 13 }}>
            <thead>
              <tr>
                <th>Segment</th>
                <th>Resolved</th>
                <th>Median</th>
                <th>p95</th>
              </tr>
            </thead>
            <tbody>
              {[...(resMetrics.overall ? [resMetrics.overall] : []), ...resMetrics.byFormat, ...resMetrics.byCategory].map((b) => (
                <tr key={b.label}>
                  <td>{b.label}</td>
                  <td className="num">{b.count}</td>
                  <td className="num">{b.medianMinutes === 0 ? "<1m" : `${b.medianMinutes}m`}</td>
                  <td className="num">{b.p95Minutes === 0 ? "<1m" : `${b.p95Minutes}m`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted-text">No resolved timing data yet.</p>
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

const SETTING_ROWS: { key: SiteSettingKey; label: string; hint: string }[] = [
  { key: "showQuestionPhotos", label: "Question photos", hint: "Photos on the home spotlight, feed cards and question pages, for everyone." },
  { key: "proWaitlist", label: "Mitro Pro waitlist", hint: "Shows the \"Pro: Coming soon\" button and lets people join the waitlist." },
  { key: "promotedCards", label: "Promoted brand cards", hint: "Allows sponsored cards, always labelled \"Promoted\", in the feed." },
  { key: "leaguePrizes", label: "League contest prizes", hint: "Shows prizes for top league callers and the prize-claim form. Keep off until legal and tax review is done." },
];

function SettingsTab() {
  const { settings, update } = useSiteSettings();
  const [saving, setSaving] = useState<SiteSettingKey | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toggle = async (key: SiteSettingKey) => {
    setSaving(key);
    setError(null);
    try {
      await update({ [key]: !settings[key] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save");
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="card">
      <p className="muted-text" style={{ marginTop: 0 }}>
        Site-wide switches. Changes apply to everyone as soon as their page loads.
      </p>
      {error && <p className="error-text">{error}</p>}
      <ul className="site-settings">
        {SETTING_ROWS.map((row) => (
          <li key={row.key} className="site-settings__row">
            <div>
              <strong>{row.label}</strong>
              <span className="muted-text">{row.hint}</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings[row.key]}
              aria-label={row.label}
              className={`site-switch${settings[row.key] ? " is-on" : ""}`}
              disabled={saving !== null}
              onClick={() => toggle(row.key)}
            >
              <span className="site-switch__knob" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

const EMPTY_LEAGUE: LeagueInput = {
  slug: "",
  shortName: "",
  name: "",
  category: "Sports",
  season: null,
  tagline: null,
  state: "UPCOMING",
  seasonStartAt: null,
  seasonEndAt: null,
  isActive: true,
  sortOrder: 0,
};

function LeagueForm({ initial, submitLabel, onSubmit, onCancel }: { initial: LeagueInput; submitLabel: string; onSubmit: (input: LeagueInput) => Promise<void>; onCancel: () => void }) {
  const [form, setForm] = useState<LeagueInput>(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof LeagueInput>(key: K, value: LeagueInput[K]) => setForm((f) => ({ ...f, [key]: value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = leagueSchema.safeParse({ ...form, season: form.season?.trim() || null, tagline: form.tagline?.trim() || null });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the fields");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSubmit(parsed.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="league-form" onSubmit={submit}>
      <label>
        Short name
        <input value={form.shortName} onChange={(e) => set("shortName", e.target.value)} placeholder="IPL" maxLength={12} required />
      </label>
      <label>
        Full name
        <input value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="Indian Premier League" maxLength={60} required />
      </label>
      <label>
        URL slug
        <input value={form.slug} onChange={(e) => set("slug", e.target.value.toLowerCase())} placeholder="ipl" maxLength={30} required />
      </label>
      <label>
        Category
        <input value={form.category} onChange={(e) => set("category", e.target.value)} placeholder="Cricket" maxLength={40} required />
      </label>
      <label>
        Season
        <input value={form.season ?? ""} onChange={(e) => set("season", e.target.value)} placeholder="2026" maxLength={20} />
      </label>
      <label>
        Sort order
        <input type="number" min={0} max={999} value={form.sortOrder ?? 0} onChange={(e) => set("sortOrder", Number(e.target.value))} />
      </label>
      <label>
        State
        <select value={form.state ?? "UPCOMING"} onChange={(e) => set("state", e.target.value as LeagueInput["state"])}>
          <option value="LIVE">Live</option>
          <option value="UPCOMING">Upcoming</option>
          <option value="OFF_SEASON">Off-season</option>
          <option value="HIDDEN">Hidden</option>
        </select>
      </label>
      <label>
        Season start
        <input
          type="date"
          value={form.seasonStartAt ? form.seasonStartAt.slice(0, 10) : ""}
          onChange={(e) => set("seasonStartAt", e.target.value ? new Date(`${e.target.value}T00:00:00Z`).toISOString() : null)}
        />
      </label>
      <label>
        Season end
        <input
          type="date"
          value={form.seasonEndAt ? form.seasonEndAt.slice(0, 10) : ""}
          onChange={(e) => set("seasonEndAt", e.target.value ? new Date(`${e.target.value}T23:59:59Z`).toISOString() : null)}
        />
      </label>
      <label className="league-form__wide">
        Tagline
        <input value={form.tagline ?? ""} onChange={(e) => set("tagline", e.target.value)} placeholder="Match winners, Orange Cap, live flash rooms" maxLength={200} />
      </label>
      <label className="league-form__check">
        <input type="checkbox" checked={form.isActive ?? true} onChange={(e) => set("isActive", e.target.checked)} /> Open for new questions
      </label>
      {error && <p className="error-text league-form__wide">{error}</p>}
      <div className="league-form__wide" style={{ display: "flex", gap: 8 }}>
        <button className="btn" type="submit" disabled={saving}>
          {saving ? "Saving…" : submitLabel}
        </button>
        <button className="btn btn--ghost" type="button" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function LeaguesTab() {
  const [leagues, setLeagues] = useState<LeagueDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | "new" | null>(null);

  const load = () =>
    api
      .listAllLeagues()
      .then(setLeagues)
      .catch((err) => setError(err instanceof Error ? err.message : "Couldn't load leagues"));
  useEffect(() => {
    load();
  }, []);

  const toggleActive = async (l: LeagueDTO) => {
    setError(null);
    try {
      await api.updateLeague(l.id, { isActive: !l.isActive });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save");
    }
  };

  return (
    <div className="card">
      <p className="muted-text" style={{ marginTop: 0 }}>
        Leagues get their own arena page and standings. Anyone can tag a question with an open league. Retiring a league keeps its
        questions and standings, but stops new questions being tagged with it.
      </p>
      {error && <p className="error-text">{error}</p>}
      {leagues === null ? (
        <p className="muted-text">Loading…</p>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table className="leaderboard-table league-table">
            <thead>
              <tr>
                <th>League</th>
                <th>Category</th>
                <th>Season</th>
                <th>Open</th>
                <th>Order</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {leagues.map((l) =>
                editing === l.id ? (
                  <tr key={l.id}>
                    <td colSpan={7}>
                      <LeagueForm
                        initial={{ slug: l.slug, shortName: l.shortName, name: l.name, category: l.category, season: l.season, tagline: l.tagline, isActive: l.isActive, sortOrder: l.sortOrder }}
                        submitLabel="Save league"
                        onCancel={() => setEditing(null)}
                        onSubmit={async (input) => {
                          await api.updateLeague(l.id, input);
                          setEditing(null);
                          await load();
                        }}
                      />
                    </td>
                  </tr>
                ) : (
                  <tr key={l.id}>
                    <td>
                      <Link to={`/leagues/${l.slug}`}>
                        <strong>{l.shortName}</strong>
                      </Link>{" "}
                      <span className="muted-text">{l.name}</span>
                    </td>
                    <td>{l.category}</td>
                    <td className="muted-text">{l.season ?? "–"}</td>
                    <td className="num">
                      {l.openQuestionCount}
                      {l.state === "LIVE" && l.openQuestionCount === 0 && (
                        <span style={{ color: "#b45309", fontSize: 11.5, display: "block" }}>⚠️ 0 open</span>
                      )}
                      {l.nextCloseAt && (
                        <span className="muted-text" style={{ fontSize: 11, display: "block" }}>
                          Next: {new Date(l.nextCloseAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
                        </span>
                      )}
                    </td>
                    <td className="num">{l.sortOrder}</td>
                    <td>
                      <select
                        value={l.state}
                        aria-label={`State for ${l.name}`}
                        onChange={async (e) => {
                          await api.updateLeague(l.id, { state: e.target.value as LeagueDTO["state"] });
                          await load();
                        }}
                      >
                        <option value="LIVE">Live</option>
                        <option value="UPCOMING">Upcoming</option>
                        <option value="OFF_SEASON">Off-season</option>
                        <option value="HIDDEN">Hidden</option>
                      </select>
                    </td>
                    <td style={{ whiteSpace: "nowrap", textAlign: "right" }}>
                      <button type="button" className="btn btn--ghost" onClick={() => setEditing(l.id)}>
                        Edit
                      </button>{" "}
                      <button type="button" className="btn btn--ghost" onClick={() => toggleActive(l)}>
                        {l.isActive ? "Retire" : "Reopen"}
                      </button>
                    </td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
      )}
      {editing === "new" ? (
        <LeagueForm
          initial={EMPTY_LEAGUE}
          submitLabel="Add league"
          onCancel={() => setEditing(null)}
          onSubmit={async (input) => {
            await api.createLeague(input);
            setEditing(null);
            await load();
          }}
        />
      ) : (
        <button type="button" className="btn" style={{ marginTop: 12 }} onClick={() => setEditing("new")}>
          + Add league
        </button>
      )}
    </div>
  );
}

export function AdminPage() {
  const [tab, setTab] = useState<"resolutions" | "moderation" | "disputes" | "reports" | "analytics" | "signups" | "leagues" | "settings">(
    "resolutions",
  );

  return (
    <div>
      <h2>Admin</h2>
      <div className="admin-tabs">
        <button className={tab === "resolutions" ? "is-active" : ""} onClick={() => setTab("resolutions")}>
          Resolutions
        </button>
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
        <button className={tab === "leagues" ? "is-active" : ""} onClick={() => setTab("leagues")}>
          Leagues
        </button>
        <button className={tab === "settings" ? "is-active" : ""} onClick={() => setTab("settings")}>
          Site settings
        </button>
      </div>
      {tab === "resolutions" && <ResolutionsTab />}
      {tab === "moderation" && <ModerationTab />}
      {tab === "disputes" && <DisputesTab />}
      {tab === "reports" && <ReportsTab />}
      {tab === "analytics" && <AnalyticsTab />}
      {tab === "signups" && <SignupsTab />}
      {tab === "leagues" && <LeaguesTab />}
      {tab === "settings" && <SettingsTab />}
    </div>
  );
}
