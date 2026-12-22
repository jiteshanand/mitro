import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import type {
  EmailDigestFrequency,
  ForecastStatsDTO,
  MyKarmaDTO,
  NotificationPrefsDTO,
  ProfilePrivacyDTO,
  ProfileVisibility,
  ReferralStatsDTO,
  SafetyListDTO,
  StreakDTO,
} from "@mitro/shared";
import { api } from "../lib/api.js";
import { useAuth } from "../lib/AuthContext.js";
import { isAnalyticsOptedOut, setAnalyticsOptOut } from "../lib/analytics.js";
import { trackEvent } from "../lib/analytics.js";
import { creatorBadges, forecastBadgeLabels } from "../lib/badges.js";
import { AccountSettings } from "../components/AccountSettings.js";

const MIN_QUESTIONS_FOR_CREATOR_BOARD = 3;
const MIN_RESOLVED_VOTES_FOR_MAIN_BOARD = 20;

function BadgeRow({ badges }: { badges: string[] }) {
  if (badges.length === 0) return null;
  return (
    <div className="badge-row" style={{ marginTop: 8 }}>
      {badges.map((b) => (
        <span key={b} className="badge-pill">
          {b}
        </span>
      ))}
    </div>
  );
}

export function ProfilePage() {
  const { user } = useAuth();
  const location = useLocation();
  const [karma, setKarma] = useState<MyKarmaDTO | null>(null);
  const [streak, setStreak] = useState<StreakDTO | null>(null);
  const [stats, setStats] = useState<ForecastStatsDTO | null>(null);
  const [referrals, setReferrals] = useState<ReferralStatsDTO | null>(null);
  const [privacy, setPrivacy] = useState<ProfilePrivacyDTO | null>(null);
  const [notifPrefs, setNotifPrefs] = useState<NotificationPrefsDTO | null>(null);
  const [notifMsg, setNotifMsg] = useState<string | null>(null);
  const [savingNotif, setSavingNotif] = useState(false);
  const [safetyList, setSafetyList] = useState<SafetyListDTO | null>(null);
  const [usernameDraft, setUsernameDraft] = useState("");
  const [privacyMsg, setPrivacyMsg] = useState<string | null>(null);
  const [privacyErr, setPrivacyErr] = useState<string | null>(null);
  const [savingPrivacy, setSavingPrivacy] = useState(false);
  const [analyticsOptOut, setAnalyticsOptOutState] = useState(() => isAnalyticsOptedOut());
  const [error, setError] = useState<string | null>(null);
  const [shareStatus, setShareStatus] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([api.getMyKarma(), api.getMyStreak(), api.getMyForecastStats()])
      .then(([k, s, st]) => {
        setKarma(k);
        setStreak(s);
        setStats(st);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load your profile"));
    api.getMyReferrals().then(setReferrals).catch(() => {});
    api
      .getMyPrivacy()
      .then((p) => {
        setPrivacy(p);
        setUsernameDraft(p.username ?? "");
      })
      .catch(() => {});
    api.getNotificationPrefs().then(setNotifPrefs).catch(() => {});
    api.getSafetyBlocked().then(setSafetyList).catch(() => {});
  }, []);

  useEffect(() => {
    if (location.hash === "#privacy" && privacy) {
      document.getElementById("privacy")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    if (location.hash === "#notifications" && notifPrefs) {
      document.getElementById("notifications")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    if (location.hash === "#blocked" && safetyList) {
      document.getElementById("blocked")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [location.hash, privacy, notifPrefs, safetyList]);

  if (error) return <p className="error-text">{error}</p>;
  if (!karma || !streak || !user) return <p className="muted-text">Loading…</p>;

  const savePrivacy = async (patch: Partial<ProfilePrivacyDTO>, label?: string) => {
    setSavingPrivacy(true);
    setPrivacyErr(null);
    setPrivacyMsg(null);
    try {
      const updated = await api.updateMyPrivacy(patch);
      setPrivacy(updated);
      setUsernameDraft(updated.username ?? "");
      setPrivacyMsg(label ?? "Saved");
      trackEvent("privacy_toggle", { meta: { visibility: updated.profileVisibility } });
      setTimeout(() => setPrivacyMsg(null), 2500);
    } catch (err) {
      setPrivacyErr(err instanceof Error ? err.message : "Couldn't save privacy settings");
    } finally {
      setSavingPrivacy(false);
    }
  };

  const saveNotifPrefs = async (patch: Partial<NotificationPrefsDTO>, label?: string) => {
    setSavingNotif(true);
    setNotifMsg(null);
    try {
      const updated = await api.updateNotificationPrefs(patch);
      setNotifPrefs(updated);
      setNotifMsg(label ?? "Saved");
      setTimeout(() => setNotifMsg(null), 2200);
    } finally {
      setSavingNotif(false);
    }
  };

  const toggleCircleMute = async (groupId: string, nextMuted: boolean) => {
    setSavingNotif(true);
    try {
      await api.muteCircleNotifications(groupId, nextMuted);
      setNotifPrefs((cur) =>
        cur
          ? {
              ...cur,
              circles: (cur.circles ?? []).map((c) => (c.groupId === groupId ? { ...c, muted: nextMuted } : c)),
            }
          : cur,
      );
      if (nextMuted) trackEvent("mute_circle", { meta: { groupId } });
      setNotifMsg(nextMuted ? "Circle muted" : "Circle unmuted");
      setTimeout(() => setNotifMsg(null), 2200);
    } finally {
      setSavingNotif(false);
    }
  };

  const publicSlug = privacy?.username ?? user.id;
  const profileUrl = `${window.location.origin}/u/${publicSlug}${user.referralCode ? `?ref=${encodeURIComponent(user.referralCode)}` : ""}`;

  const handleShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: `${user.displayName} on Mitro`, url: profileUrl });
        return;
      } catch {
        // User cancelled the native share sheet — fall through to clipboard.
      }
    }
    await navigator.clipboard.writeText(profileUrl);
    setShareStatus("Link copied!");
    setTimeout(() => setShareStatus(null), 2000);
  };

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <h2 style={{ margin: 0 }}>{user.displayName}</h2>
        {karma.isFoundingMember && <span className="badge-pill">🌱 Founding Member</span>}
      </div>
      <p className="muted-text" style={{ marginTop: 4, marginBottom: 16 }}>
        Your reputation on Mitro — as an asker and as a predictor.
      </p>

      <div className="stat-tiles">
        <div className="stat-tile">
          <div className="stat-tile__value">🔥 {streak.currentStreak}</div>
          <div className="stat-tile__label">Day voting streak</div>
        </div>
        <div className="stat-tile">
          <div className="stat-tile__value">{streak.longestStreak}</div>
          <div className="stat-tile__label">Longest streak</div>
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0, marginBottom: 4 }}>Asking</h3>
        <p className="muted-text" style={{ marginTop: 0, marginBottom: 12 }}>
          Based on question quality rating and how much engagement your questions draw.
        </p>
        {karma.creator.qualifies ? (
          <>
            <div className="question-card__row" style={{ marginTop: 0 }}>
              <span>
                <strong>Score {karma.creator.score.toFixed(1)}</strong>
                <span className="muted-text"> · rank #{karma.creator.rank}</span>
              </span>
              <span className="muted-text">
                {karma.creator.questionCount} questions · {karma.creator.avgRating.toFixed(1)} avg rating
              </span>
            </div>
            <BadgeRow badges={creatorBadges(karma.creator.rank ?? Infinity, karma.creator.avgRating)} />
          </>
        ) : (
          <p className="muted-text">
            Ask {MIN_QUESTIONS_FOR_CREATOR_BOARD - karma.creator.questionCount} more approved question
            {MIN_QUESTIONS_FOR_CREATOR_BOARD - karma.creator.questionCount === 1 ? "" : "s"} to qualify for the
            leaderboard ({karma.creator.questionCount}/{MIN_QUESTIONS_FOR_CREATOR_BOARD} so far).
          </p>
        )}
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0, marginBottom: 4 }}>Predicting</h3>
        <p className="muted-text" style={{ marginTop: 0, marginBottom: 12 }}>
          Accuracy (% called correctly) and forecast score (Brier-based — rewards calibration, not just which
          side you picked) are tracked separately.
        </p>
        {karma.accuracy.qualifies ? (
          <>
            <div className="question-card__row" style={{ marginTop: 0 }}>
              <span>
                <strong>{karma.accuracy.accuracyScore.toFixed(1)}% accurate</strong>
                <span className="muted-text"> · rank #{karma.accuracy.rank}</span>
              </span>
              <span className="muted-text">{karma.accuracy.resolvedVoteCount} resolved votes</span>
            </div>
            <div className="question-card__row" style={{ marginTop: 4 }}>
              <span>
                <strong>Forecast score {karma.accuracy.forecastScore.toFixed(1)}</strong>
                <span className="muted-text"> · rank #{karma.accuracy.forecastRank}</span>
              </span>
            </div>
            {stats && <BadgeRow badges={forecastBadgeLabels(stats.badges)} />}
          </>
        ) : (
          <p className="muted-text">
            Vote on {MIN_RESOLVED_VOTES_FOR_MAIN_BOARD - karma.accuracy.resolvedVoteCount} more question
            {MIN_RESOLVED_VOTES_FOR_MAIN_BOARD - karma.accuracy.resolvedVoteCount === 1 ? "" : "s"} that go on
            to resolve to qualify for the leaderboard ({karma.accuracy.resolvedVoteCount}/
            {MIN_RESOLVED_VOTES_FOR_MAIN_BOARD} so far).
          </p>
        )}
        <Link to="/me/stats" className="btn btn--ghost" style={{ marginTop: 8 }}>
          View detailed forecast stats →
        </Link>
      </div>

      {referrals && (
        <div className="card">
          <h3 style={{ marginTop: 0, marginBottom: 4 }}>Your referrals</h3>
          <p className="muted-text" style={{ marginTop: 0, marginBottom: 12 }}>
            Every link you share carries your referral code — here's what it's brought in.
          </p>
          <div className="question-card__row" style={{ marginTop: 0 }}>
            <span className="muted-text">{referrals.clickCount} link opens</span>
            <span className="muted-text">{referrals.signupCount} signups</span>
            <span className="muted-text">{referrals.firstPredictionCount} made a first prediction</span>
          </div>
        </div>
      )}

      {privacy && privacy.profileVisibility === "MEMBERS_ONLY" && stats && stats.correctPredictions >= 1 && (
        <div className="card ppriv__nudge">
          <div>
            <strong>🎯 You've got verified calls on record!</strong>
            <p className="muted-text" style={{ margin: "2px 0 0" }}>
              Switch your profile to Public so friends can view your track record without logging in. Private circles always stay hidden.
            </p>
          </div>
          <button
            type="button"
            className="btn"
            disabled={savingPrivacy}
            onClick={() => savePrivacy({ profileVisibility: "PUBLIC" }, "Profile is now Public!")}
          >
            Make profile public
          </button>
        </div>
      )}

      {privacy && (
        <section id="privacy" className="card ppriv">
          <div className="ppriv__head">
            <div>
              <h3 style={{ margin: 0 }}>Public profile &amp; privacy</h3>
              <p className="muted-text" style={{ margin: "4px 0 0" }}>
                Control who can see your public track record. Private circle names, questions, and votes are never shown.
              </p>
            </div>
            <Link to={`/u/${publicSlug}`} className="btn btn--ghost">
              Preview my profile →
            </Link>
          </div>

          <div className="ppriv__vis" role="radiogroup" aria-label="Profile visibility">
            {(
              [
                ["PUBLIC", "Public", "Anyone with your link can view your public track record"],
                ["MEMBERS_ONLY", "Members only", "Only logged-in Mitro users can view your profile (default)"],
                ["PRIVATE", "Private", "Hidden from everyone; shown anonymously on leaderboards"],
              ] as [ProfileVisibility, string, string][]
            ).map(([val, label, desc]) => (
              <button
                key={val}
                type="button"
                role="radio"
                aria-checked={privacy.profileVisibility === val}
                className={`ppriv__vis-btn${privacy.profileVisibility === val ? " is-on" : ""}`}
                disabled={savingPrivacy}
                onClick={() => savePrivacy({ profileVisibility: val }, `Visibility set to ${label}`)}
              >
                <strong>{label}</strong>
                <span>{desc}</span>
              </button>
            ))}
          </div>

          <form
            className="ppriv__username"
            onSubmit={(e) => {
              e.preventDefault();
              savePrivacy({ username: usernameDraft.trim() || null }, "Username updated");
            }}
          >
            <label htmlFor="profile-username">Custom handle (optional)</label>
            <div>
              <input
                id="profile-username"
                placeholder="e.g. cricket_guru"
                value={usernameDraft}
                onChange={(e) => setUsernameDraft(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""))}
                maxLength={24}
              />
              <button type="submit" className="btn btn--ghost" disabled={savingPrivacy}>
                Save handle
              </button>
            </div>
            <span className="muted-text" style={{ fontSize: 12 }}>
              Your profile link: <code>/u/{usernameDraft || user.id}</code>
            </span>
          </form>

          <div className="ppriv__toggles">
            <label>
              <span>Show city &amp; preferred language</span>
              <input
                type="checkbox"
                checked={privacy.showCity}
                disabled={savingPrivacy}
                onChange={() => savePrivacy({ showCity: !privacy.showCity })}
              />
            </label>
            <label>
              <span>Show recent resolved public calls</span>
              <input
                type="checkbox"
                checked={privacy.showRecentResolved}
                disabled={savingPrivacy}
                onChange={() => savePrivacy({ showRecentResolved: !privacy.showRecentResolved })}
              />
            </label>
            <label>
              <span>Show my open public calls (off by default)</span>
              <input
                type="checkbox"
                checked={privacy.showOpenCalls}
                disabled={savingPrivacy}
                onChange={() => savePrivacy({ showOpenCalls: !privacy.showOpenCalls })}
              />
            </label>
            <label>
              <span>Show private circles count only (never names or members)</span>
              <input
                type="checkbox"
                checked={privacy.showCirclesCount}
                disabled={savingPrivacy}
                onChange={() => savePrivacy({ showCirclesCount: !privacy.showCirclesCount })}
              />
            </label>
            <label>
              <span>Opt out of first-party client analytics events on this device</span>
              <input
                type="checkbox"
                checked={analyticsOptOut}
                onChange={(e) => {
                  const next = e.target.checked;
                  setAnalyticsOptOut(next);
                  setAnalyticsOptOutState(next);
                  setPrivacyMsg(next ? "Client analytics disabled on this device" : "Client analytics re-enabled");
                }}
              />
            </label>
          </div>

          {privacyErr && <p className="error-text" style={{ margin: "8px 0 0" }}>{privacyErr}</p>}
          {privacyMsg && <p className="muted-text" style={{ margin: "8px 0 0", color: "var(--good)" }}>✓ {privacyMsg}</p>}
        </section>
      )}

      {notifPrefs && (
        <section id="notifications" className="card ppriv">
          <div className="ppriv__head">
            <div>
              <h3 style={{ margin: 0 }}>Notification preferences</h3>
              <p className="muted-text" style={{ margin: "3px 0 0", fontSize: 13 }}>
                Choose what alerts you receive in Mitro. Turning off a type stops future alerts; existing ones stay readable.
              </p>
            </div>
            <Link to="/notifications" className="btn btn--ghost">
              Open centre →
            </Link>
          </div>

          <div className="ppriv__toggles">
            <label>
              <span>In-app notifications (master switch)</span>
              <input
                type="checkbox"
                checked={notifPrefs.notifyInApp}
                disabled={savingNotif}
                onChange={() => saveNotifPrefs({ notifyInApp: !notifPrefs.notifyInApp })}
              />
            </label>
            <label>
              <span>Result reveals, voids &amp; corrections</span>
              <input
                type="checkbox"
                checked={notifPrefs.notifyResults}
                disabled={savingNotif || !notifPrefs.notifyInApp}
                onChange={() => saveNotifPrefs({ notifyResults: !notifPrefs.notifyResults })}
              />
            </label>
            <label>
              <span>⚡ Flash rooms (live starts &amp; closing alerts)</span>
              <input
                type="checkbox"
                checked={notifPrefs.notifyFlash}
                disabled={savingNotif || !notifPrefs.notifyInApp}
                onChange={() => saveNotifPrefs({ notifyFlash: !notifPrefs.notifyFlash })}
              />
            </label>
            <label>
              <span>Closing soon reminders (max 1/day)</span>
              <input
                type="checkbox"
                checked={notifPrefs.notifyClosingSoon}
                disabled={savingNotif || !notifPrefs.notifyInApp}
                onChange={() => saveNotifPrefs({ notifyClosingSoon: !notifPrefs.notifyClosingSoon })}
              />
            </label>
            <label>
              <span>Circle activity (new questions, joins, nudges)</span>
              <input
                type="checkbox"
                checked={notifPrefs.notifyCircles}
                disabled={savingNotif || !notifPrefs.notifyInApp}
                onChange={() => saveNotifPrefs({ notifyCircles: !notifPrefs.notifyCircles })}
              />
            </label>
            <label>
              <span>Circle weekly winner announcements</span>
              <input
                type="checkbox"
                checked={notifPrefs.notifyCircleWeekly}
                disabled={savingNotif || !notifPrefs.notifyInApp}
                onChange={() => saveNotifPrefs({ notifyCircleWeekly: !notifPrefs.notifyCircleWeekly })}
              />
            </label>
            <label>
              <span>Social (new followers &amp; followed caller wins)</span>
              <input
                type="checkbox"
                checked={notifPrefs.notifySocial}
                disabled={savingNotif || !notifPrefs.notifyInApp}
                onChange={() => saveNotifPrefs({ notifySocial: !notifPrefs.notifySocial })}
              />
            </label>
            <label>
              <span>Points &amp; call milestones</span>
              <input
                type="checkbox"
                checked={notifPrefs.notifyMilestones}
                disabled={savingNotif || !notifPrefs.notifyInApp}
                onChange={() => saveNotifPrefs({ notifyMilestones: !notifPrefs.notifyMilestones })}
              />
            </label>
            <label>
              <span>System &amp; dispute updates</span>
              <input
                type="checkbox"
                checked={notifPrefs.notifySystem}
                disabled={savingNotif || !notifPrefs.notifyInApp}
                onChange={() => saveNotifPrefs({ notifySystem: !notifPrefs.notifySystem })}
              />
            </label>
          </div>

          <div className="notif-prefs-meta">
            <div>
              <strong style={{ fontSize: 13 }}>Email digest</strong>
              <span className="muted-text" style={{ display: "block", fontSize: 12 }}>
                Defaults to Off · Quiet hours IST {notifPrefs.quietHoursStart}–{notifPrefs.quietHoursEnd}
              </span>
            </div>
            <div className="ppriv__vis-grid" style={{ maxWidth: 280, margin: 0 }}>
              {(["OFF", "DAILY", "WEEKLY"] as EmailDigestFrequency[]).map((freq) => (
                <button
                  key={freq}
                  type="button"
                  disabled={savingNotif}
                  className={`ppriv__vis-btn${notifPrefs.emailDigest === freq ? " is-on" : ""}`}
                  onClick={() => saveNotifPrefs({ emailDigest: freq }, `Email digest: ${freq.toLowerCase()}`)}
                >
                  <strong>{freq === "OFF" ? "Off" : freq === "DAILY" ? "Daily" : "Weekly"}</strong>
                </button>
              ))}
            </div>
          </div>

          {(notifPrefs.circles ?? []).length > 0 && (
            <div className="notif-circle-mutes">
              <strong style={{ fontSize: 13 }}>Per-circle mute</strong>
              <div className="ppriv__toggles" style={{ marginTop: 8 }}>
                {(notifPrefs.circles ?? []).map((c) => (
                  <label key={c.groupId}>
                    <span>Mute “{c.name}”</span>
                    <input
                      type="checkbox"
                      checked={c.muted}
                      disabled={savingNotif}
                      onChange={() => toggleCircleMute(c.groupId, !c.muted)}
                    />
                  </label>
                ))}
              </div>
            </div>
          )}

          {notifMsg && <p className="muted-text" style={{ margin: "8px 0 0", color: "var(--good)" }}>✓ {notifMsg}</p>}
        </section>
      )}

      {safetyList && (
        <section id="blocked" className="card ppriv">
          <div className="ppriv__head">
            <div>
              <h3 style={{ margin: 0 }}>Blocked &amp; muted accounts</h3>
              <p className="muted-text" style={{ margin: "3px 0 0", fontSize: 13 }}>
                Blocking is one-way and silent. Unblocking does not restore prior follows.
              </p>
            </div>
            <Link to="/rules" className="btn btn--ghost">
              Community rules →
            </Link>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <strong style={{ fontSize: 13 }}>Blocked ({safetyList.blocked.length})</strong>
            {safetyList.blocked.length === 0 ? (
              <p className="muted-text" style={{ margin: 0, fontSize: 13 }}>No blocked accounts.</p>
            ) : (
              safetyList.blocked.map((b) => (
                <div key={b.userId} className="safety-row">
                  <span>
                    <strong>{b.displayName}</strong>
                    {b.username && <span className="muted-text"> @{b.username}</span>}
                  </span>
                  <button
                    type="button"
                    className="btn btn--ghost"
                    onClick={async () => {
                      await api.unblockUser(b.userId);
                      setSafetyList((s) => (s ? { ...s, blocked: s.blocked.filter((x) => x.userId !== b.userId) } : s));
                    }}
                  >
                    Unblock
                  </button>
                </div>
              ))
            )}

            <strong style={{ fontSize: 13, marginTop: 6 }}>Muted ({safetyList.muted.length})</strong>
            {safetyList.muted.length === 0 ? (
              <p className="muted-text" style={{ margin: 0, fontSize: 13 }}>No muted accounts.</p>
            ) : (
              safetyList.muted.map((m) => (
                <div key={m.userId} className="safety-row">
                  <span>
                    <strong>{m.displayName}</strong>
                    {m.username && <span className="muted-text"> @{m.username}</span>}
                  </span>
                  <button
                    type="button"
                    className="btn btn--ghost"
                    onClick={async () => {
                      await api.unmuteUser(m.userId);
                      setSafetyList((s) => (s ? { ...s, muted: s.muted.filter((x) => x.userId !== m.userId) } : s));
                    }}
                  >
                    Unmute
                  </button>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      <AccountSettings />

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <button className="btn" onClick={handleShare}>
          Share my profile
        </button>
        <Link to="/me/questions" className="btn btn--ghost">
          View my questions →
        </Link>
        <Link to="/about" className="btn btn--ghost">
          How scoring works →
        </Link>
        {shareStatus && <span className="muted-text">{shareStatus}</span>}
      </div>
    </div>
  );
}
