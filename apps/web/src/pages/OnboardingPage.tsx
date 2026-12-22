import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  INTEREST_OPTIONS,
  LANGUAGE_OPTIONS,
  MIN_RECOMMENDED_INTERESTS,
  outcomeLabel,
  resolvedPoints,
  type AccountDTO,
  type OnboardingInput,
  type QuestionSummaryDTO,
  type VoteDirection,
} from "@mitro/shared";
import { api } from "../lib/api.js";
import { useAuth } from "../lib/AuthContext.js";
import { useReturnTo } from "../lib/useFinishSignIn.js";
import { trackEvent } from "../lib/analytics.js";
import { colorForCategory, iconForCategory } from "../lib/categoryColors.js";

type Interest = (typeof INTEREST_OPTIONS)[number];
type Step = 1 | 2 | 3 | 4;

const STEP_STORAGE_KEY = "mitro.onboardingStep";
const RETURN_STORAGE_KEY = "mitro.onboardingReturnTo";
const FIRST_CALL_STORAGE_KEY = "mitro.onboardingFirstCall";
const NON_RETURN_PATHS = ["/welcome", "/login", "/register", "/oauth/callback"];

function sanitizeReturnTo(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith("/")) return "/";
  const pathOnly = raw.split(/[?#]/)[0];
  if (NON_RETURN_PATHS.includes(pathOnly)) return "/";
  return raw;
}

const COUNTRIES = [
  "India",
  "United States",
  "United Kingdom",
  "United Arab Emirates",
  "Canada",
  "Australia",
  "Singapore",
  "Saudi Arabia",
  "Qatar",
  "Kuwait",
  "Oman",
  "Bahrain",
  "Germany",
  "Ireland",
  "Netherlands",
  "New Zealand",
  "Malaysia",
  "Nepal",
  "Bangladesh",
  "Sri Lanka",
  "South Africa",
];

const INDIAN_REGIONS = [
  "Andhra Pradesh",
  "Arunachal Pradesh",
  "Assam",
  "Bengaluru",
  "Bihar",
  "Chandigarh",
  "Chennai",
  "Chhattisgarh",
  "Delhi",
  "Goa",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Hyderabad",
  "Jammu & Kashmir",
  "Jharkhand",
  "Karnataka",
  "Kerala",
  "Kolkata",
  "Ladakh",
  "Madhya Pradesh",
  "Maharashtra",
  "Manipur",
  "Meghalaya",
  "Mizoram",
  "Mumbai",
  "Nagaland",
  "Odisha",
  "Puducherry",
  "Pune",
  "Punjab",
  "Rajasthan",
  "Sikkim",
  "Tamil Nadu",
  "Telangana",
  "Tripura",
  "Uttar Pradesh",
  "Uttarakhand",
  "West Bengal",
];

function fmtCloseIst(iso: string): string {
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

/** First-run 4-step <60s activation flow (and, once onboarded, the "edit profile details" page). */
export function OnboardingPage() {
  const { user, updateUser } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const routeReturnTo = useReturnTo();
  const queryReturnTo = new URLSearchParams(location.search).get("returnTo");
  const [effectiveReturnTo] = useState<string>(() => {
    const candidate = sanitizeReturnTo(queryReturnTo || routeReturnTo);
    if (candidate !== "/") {
      try {
        localStorage.setItem(RETURN_STORAGE_KEY, candidate);
      } catch {
        // Ignore storage errors.
      }
      return candidate;
    }
    try {
      const stored = sanitizeReturnTo(localStorage.getItem(RETURN_STORAGE_KEY));
      if (stored === "/") localStorage.removeItem(RETURN_STORAGE_KEY);
      return stored;
    } catch {
      return "/";
    }
  });
  const [account, setAccount] = useState<AccountDTO | null>(null);
  const [form, setForm] = useState<Required<Omit<OnboardingInput, "interests">> & { interests: Interest[] }>({
    displayName: user?.displayName ?? "",
    preferredLanguage: "English",
    country: "India",
    region: "",
    interests: [],
  });
  const [termsOk, setTermsOk] = useState(true);
  const [step, setStep] = useState<Step>(() => {
    try {
      const saved = Number(localStorage.getItem(STEP_STORAGE_KEY) || "1");
      return saved === 2 || saved === 3 || saved === 4 ? (saved as Step) : 1;
    } catch {
      return 1;
    }
  });
  const [starters, setStarters] = useState<QuestionSummaryDTO[]>([]);
  const [startersLoading, setStartersLoading] = useState(false);
  const [starterIdx, setStarterIdx] = useState(0);
  const [confidence, setConfidence] = useState(60);
  const [voting, setVoting] = useState(false);
  const [firstCall, setFirstCall] = useState<{ question: QuestionSummaryDTO; direction: VoteDirection; confidence: number } | null>(() => {
    try {
      const raw = localStorage.getItem(FIRST_CALL_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [madeCount, setMadeCount] = useState(() => (firstCall ? 1 : 0));
  const [notifyOptIn, setNotifyOptIn] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const persistStep = (next: Step) => {
    setStep(next);
    try {
      localStorage.setItem(STEP_STORAGE_KEY, String(next));
    } catch {
      // Ignore storage errors.
    }
  };

  useEffect(() => {
    api
      .getAccount()
      .then((a) => {
        setAccount(a);
        setForm({
          displayName: a.displayName,
          preferredLanguage: a.preferredLanguage ?? (a.onboarded ? "" : "English"),
          country: a.country ?? (a.onboarded ? "" : "India"),
          region: a.region ?? "",
          interests: a.interests.filter((i): i is Interest => (INTEREST_OPTIONS as readonly string[]).includes(i)),
        });
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Couldn't load your account"));
  }, []);

  const inWizard = step === 2 || step === 3 || step === 4;
  const editing = Boolean(account?.onboarded) && !inWizard;
  const picked = form.interests.length;
  const enoughInterests = picked >= MIN_RECOMMENDED_INTERESTS;

  const toggleInterest = (i: Interest) =>
    setForm((f) => ({
      ...f,
      interests: f.interests.includes(i) ? f.interests.filter((x) => x !== i) : [...f.interests, i],
    }));

  const loadStarters = async (interests: string[]) => {
    setStartersLoading(true);
    try {
      const list = await api.listStarterQuestions(interests);
      setStarters(list);
      setStarterIdx(0);
    } catch {
      setStarters([]);
    } finally {
      setStartersLoading(false);
    }
  };

  useEffect(() => {
    if (!editing && step === 2 && starters.length === 0 && !startersLoading && account) {
      void loadStarters(account.interests);
    }
  }, [editing, step, account]);

  const finishOnboarding = async (destination: string = effectiveReturnTo) => {
    setSaving(true);
    setError(null);
    const safeDestination = sanitizeReturnTo(destination);
    try {
      const res = await api.saveProfile(form);
      updateUser(res.user, true);
      try {
        localStorage.removeItem(STEP_STORAGE_KEY);
        localStorage.removeItem(RETURN_STORAGE_KEY);
        localStorage.removeItem(FIRST_CALL_STORAGE_KEY);
      } catch {
        // Ignore storage errors.
      }
      setSaving(false);
      navigate(safeDestination, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't finish setup");
      setSaving(false);
    }
  };

  const handleStep1Continue = async (e: FormEvent) => {
    e.preventDefault();
    if (editing) {
      await finishOnboarding("/me");
      return;
    }
    if (!termsOk) {
      setError("Please confirm you are 18+ and accept Mitro's Terms and Privacy Policy.");
      return;
    }
    setError(null);
    setSaving(true);
    try {
      // Save profile & interests right away so refreshing or skipping later preserves them.
      await api.saveProfile(form);
      if (form.interests.length > 0) {
        trackEvent("interests_selected", { meta: { count: form.interests.length, interests: form.interests.slice(0, 6).join(",") } });
      }
      await loadStarters(form.interests);
      persistStep(2);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save your preferences");
    } finally {
      setSaving(false);
    }
  };

  const handleStarterVote = async (direction: VoteDirection) => {
    const q = starters[starterIdx];
    if (!q || voting) return;
    setVoting(true);
    setError(null);
    try {
      const res = await api.castVote(q.id, { direction, confidence });
      const updated: QuestionSummaryDTO = { ...q, aggregate: res.aggregate, myVote: res.myVote, commentCount: res.commentCount };
      setStarters((prev) => prev.map((item) => (item.id === q.id ? updated : item)));
      trackEvent("starter_call_made", { questionId: q.id, meta: { category: q.category, confidence } });
      if (!firstCall) {
        const savedCall = { question: updated, direction, confidence };
        setFirstCall(savedCall);
        try {
          localStorage.setItem(FIRST_CALL_STORAGE_KEY, JSON.stringify(savedCall));
        } catch {
          // Ignore storage errors.
        }
        const signupAt = Number(sessionStorage.getItem("mitro.signupAt") || "0");
        const source = sessionStorage.getItem("mitro.signupSource") || "organic";
        if (signupAt > 0) {
          const seconds = Math.max(1, Math.round((Date.now() - signupAt) / 1000));
          trackEvent("time_to_first_call", { questionId: q.id, meta: { seconds, source } });
        }
      }
      setMadeCount((c) => c + 1);
      setConfidence(60);
      if (starterIdx + 1 < starters.length) {
        setStarterIdx(starterIdx + 1);
      } else {
        persistStep(3);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't submit your call");
    } finally {
      setVoting(false);
    }
  };

  const handleStarterSkip = () => {
    const q = starters[starterIdx];
    if (q) trackEvent("starter_call_skipped", { questionId: q.id, meta: { category: q.category } });
    setConfidence(60);
    if (starterIdx + 1 < starters.length) {
      setStarterIdx(starterIdx + 1);
    } else {
      persistStep(3);
    }
  };

  const handleStep3Continue = async () => {
    setSaving(true);
    try {
      if (notifyOptIn) {
        await api.updateNotificationPrefs({ notifyResults: true, notifyInApp: true }).catch(() => {});
        trackEvent("notification_optin", { meta: { source: "onboarding_post_call" } });
      }
    } finally {
      setSaving(false);
      persistStep(4);
    }
  };

  if (!account) {
    return error ? <p className="error-text">{error}</p> : <p className="muted-text">Loading…</p>;
  }

  // Edit mode (from /me) or Step 1 (Welcome)
  if (editing || step === 1) {
    return (
      <form className="card welcome" onSubmit={handleStep1Continue}>
        {!editing && (
          <div className="muted-text" style={{ fontSize: 12, fontWeight: 700, letterSpacing: "0.04em", textTransform: "uppercase" }}>
            Step 1 of 4 · Takes under 60 seconds
          </div>
        )}
        <h2 className="welcome__title">{editing ? "Your profile & interests" : `Welcome to Mitro, ${form.displayName || "friend"}!`}</h2>
        {!editing && (
          <p className="muted-text welcome__sub">Pick what you follow so we can line up 3 quick live calls for you.</p>
        )}

        <div className="welcome__verified">
          <span className="welcome__verified-badge">✓ Verified</span>
          <span>{account.email}</span>
        </div>

        <label className="ask-field">
          <span className="ask-label">Display name</span>
          <input
            value={form.displayName}
            onChange={(e) => setForm({ ...form, displayName: e.target.value })}
            minLength={2}
            maxLength={40}
            required
          />
          <span className="muted-text ask-hint">Public profiles show aggregates only by default; you can adjust privacy anytime in /me.</span>
        </label>

        <fieldset className="welcome__interests">
          <legend className="ask-label">
            What are you into?{" "}
            <span className={`welcome__count${enoughInterests ? " is-done" : ""}`}>
              {picked > 0 ? `✓ ${picked} picked` : "Pick any (optional)"}
            </span>
          </legend>
          <div className="interest-grid">
            {INTEREST_OPTIONS.map((i) => {
              const on = form.interests.includes(i);
              return (
                <button
                  key={i}
                  type="button"
                  className={`interest-chip${on ? " is-on" : ""}`}
                  style={{ ["--chip" as string]: colorForCategory(i) }}
                  aria-pressed={on}
                  onClick={() => toggleInterest(i)}
                >
                  <span aria-hidden="true">{iconForCategory(i)}</span> {i}
                </button>
              );
            })}
          </div>
        </fieldset>

        <div className="welcome__row">
          <label className="ask-field">
            <span className="ask-label">Preferred language</span>
            <select value={form.preferredLanguage ?? ""} onChange={(e) => setForm({ ...form, preferredLanguage: e.target.value })}>
              <option value="">Not specified</option>
              {LANGUAGE_OPTIONS.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="ask-field">
            <span className="ask-label">Country</span>
            <input
              list="welcome-countries"
              value={form.country ?? ""}
              onChange={(e) => setForm({ ...form, country: e.target.value })}
              maxLength={60}
              placeholder="e.g. India"
            />
            <datalist id="welcome-countries">
              {COUNTRIES.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </label>
        </div>

        <label className="ask-field">
          <span className="ask-label">City / region (optional)</span>
          <input
            list={form.country === "India" ? "welcome-regions" : undefined}
            value={form.region ?? ""}
            onChange={(e) => setForm({ ...form, region: e.target.value })}
            maxLength={80}
            placeholder="e.g. Pune, Maharashtra"
          />
          <datalist id="welcome-regions">
            {INDIAN_REGIONS.map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
        </label>

        {!editing && (
          <label style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 12.5, color: "var(--text-secondary)" }}>
            <input type="checkbox" checked={termsOk} onChange={(e) => setTermsOk(e.target.checked)} />
            <span>
              I confirm I am 18+ and accept Mitro&apos;s <Link to="/terms">Terms</Link> &amp; <Link to="/privacy">Privacy Policy</Link>.
            </span>
          </label>
        )}

        {error && <div className="error-text">{error}</div>}

        <div className="ask-actions ask-actions--split">
          {editing ? (
            <button type="button" className="btn btn--ghost" onClick={() => navigate("/me")}>
              Cancel
            </button>
          ) : (
            <button type="button" className="ask-link" onClick={() => void finishOnboarding(effectiveReturnTo)} disabled={saving}>
              Skip all
            </button>
          )}
          <button className="btn" type="submit" disabled={saving || form.displayName.trim().length < 2}>
            {saving ? "Saving…" : editing ? "Save changes" : "Make your first call →"}
          </button>
        </div>
      </form>
    );
  }

  const returnContextBanner = (
    <div
      style={{
        fontSize: 12.5,
        padding: "7px 11px",
        borderRadius: 8,
        background: "var(--surface-2)",
        color: "var(--text-secondary)",
      }}
    >
      {effectiveReturnTo !== "/" ? (
        <>
          After setup: returning to <strong>{effectiveReturnTo}</strong>
        </>
      ) : (
        <>
          After setup: <strong>your personalised Home feed</strong>
        </>
      )}
    </div>
  );

  // Step 2: 3 Live Starter Calls
  if (step === 2) {
    const current = starters[starterIdx];
    return (
      <div className="card welcome" style={{ gap: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <span className="muted-text" style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em" }}>
            Step 2 of 4 · Starter call {Math.min(starterIdx + 1, Math.max(starters.length, 1))} of {Math.max(starters.length, 3)}
          </span>
          <button type="button" className="ask-link" onClick={() => persistStep(3)}>
            Skip starter calls
          </button>
        </div>
        {returnContextBanner}

        {startersLoading ? (
          <p className="muted-text">Loading your personalised starter calls…</p>
        ) : !current ? (
          <div>
            <h2 className="welcome__title">No open starter calls right now</h2>
            <p className="muted-text">You&apos;re all set to continue.</p>
            <button type="button" className="btn" onClick={() => persistStep(3)}>
              Continue →
            </button>
          </div>
        ) : (
          <>
            <div>
              <span className="league-badge league-badge--live" style={{ marginBottom: 8 }}>
                {current.category}
              </span>
              <h2 className="welcome__title" style={{ marginTop: 6 }}>
                {current.title}
              </h2>
              <p className="muted-text" style={{ margin: "4px 0 0", fontSize: 13 }}>
                Closes {fmtCloseIst(current.closesAt)} ·{" "}
                {current.aggregate.totalVotes === 0
                  ? "Be the first to call this"
                  : `${current.aggregate.totalVotes} public call${current.aggregate.totalVotes === 1 ? "" : "s"}`}
              </p>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                <span>Confidence</span>
                <strong className="num">{confidence}%</strong>
              </div>
              <input
                type="range"
                min={50}
                max={95}
                step={5}
                value={confidence}
                onChange={(e) => setConfidence(Number(e.target.value))}
                aria-label="Prediction confidence"
              />
              <span className="muted-text" style={{ fontSize: 12 }}>
                Higher confidence wins more points when right, and risks more if wrong.
              </span>
            </div>

            {error && <div className="error-text">{error}</div>}

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <button
                type="button"
                className="btn btn--primary"
                disabled={voting}
                onClick={() => void handleStarterVote("YES")}
              >
                {outcomeLabel(current, "YES")}
              </button>
              <button
                type="button"
                className="btn btn--ghost"
                disabled={voting}
                onClick={() => void handleStarterVote("NO")}
              >
                {outcomeLabel(current, "NO")}
              </button>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <button type="button" className="ask-link" onClick={handleStarterSkip} disabled={voting}>
                Skip this question →
              </button>
              {madeCount > 0 && (
                <button type="button" className="btn btn--ghost" onClick={() => persistStep(3)}>
                  Continue ({madeCount} called) →
                </button>
              )}
            </div>
          </>
        )}
      </div>
    );
  }

  // Step 3: Result Expectation + Notification Opt-in
  if (step === 3) {
    const potential = firstCall
      ? resolvedPoints({
          direction: firstCall.direction,
          confidence: firstCall.confidence,
          resolution: firstCall.direction,
          crowdPct: firstCall.question.aggregate.totalVotes > 0 ? firstCall.question.aggregate.yesWeightedPct : null,
          isFlash: Boolean(firstCall.question.flashMinutes),
        }).points
      : null;

    return (
      <div className="card welcome" style={{ gap: 16 }}>
        <div className="muted-text" style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em" }}>
          Step 3 of 4 · {firstCall ? "First call locked in!" : "How results & alerts work"}
        </div>
        {returnContextBanner}
        <h2 className="welcome__title">Here&apos;s what happens next</h2>
        {firstCall ? (
          <div style={{ border: "1px solid var(--border)", borderRadius: 12, padding: 14, background: "var(--surface-2)", display: "grid", gap: 8 }}>
            <strong>{firstCall.question.title}</strong>
            <div style={{ fontSize: 13.5 }}>
              Your call: <strong>{outcomeLabel(firstCall.question, firstCall.direction)}</strong> at <strong>{firstCall.confidence}%</strong>
            </div>
            <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>
              • <strong>Closes:</strong> {fmtCloseIst(firstCall.question.closesAt)}
            </div>
            <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>
              • <strong>Resolution policy:</strong> Moderators resolve using an official public source URL and evidence sentence.
            </div>
            <div style={{ fontSize: 13, color: "#059669", fontWeight: 600 }}>
              • <strong>If you&apos;re right:</strong> +{potential} points toward your public track record.
            </div>
          </div>
        ) : (
          <div style={{ border: "1px solid var(--border)", borderRadius: 12, padding: 14, background: "var(--surface-2)", display: "grid", gap: 8 }}>
            <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>
              • <strong>Clear close times:</strong> Every question locks at its stated IST close time.
            </div>
            <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>
              • <strong>Resolution policy:</strong> Moderators resolve public calls with an official clickable source and evidence sentence.
            </div>
            <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>
              • <strong>Points:</strong> Higher confidence earns more points when right (reputation-only, no cash or wagering).
            </div>
          </div>
        )}

        <label style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: 12, borderRadius: 10, border: "1px solid var(--border)", fontSize: 13.5 }}>
          <input type="checkbox" checked={notifyOptIn} onChange={(e) => setNotifyOptIn(e.target.checked)} />
          <span>
            <strong>Notify me when my calls resolve</strong>
            <span className="muted-text" style={{ display: "block", fontSize: 12 }}>
              Get notified as soon as the verdict and points drop. You can mute or adjust anytime in /me.
            </span>
          </span>
        </label>

        <div className="ask-actions ask-actions--split">
          <button type="button" className="ask-link" onClick={() => persistStep(4)}>
            Skip
          </button>
          <button type="button" className="btn" disabled={saving} onClick={() => void handleStep3Continue()}>
            Continue →
          </button>
        </div>
      </div>
    );
  }

  // Step 4: Circle CTA
  const waShareUrl = `https://wa.me/?text=${encodeURIComponent(
    `I just made my first predictions on Mitro — join me and see who calls it better: ${window.location.origin}`,
  )}`;

  return (
    <div className="card welcome" style={{ gap: 16 }}>
      <div className="muted-text" style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em" }}>
        Step 4 of 4 · Better with friends
      </div>
      {returnContextBanner}
      <h2 className="welcome__title">Play in a private Circle</h2>
      <p className="muted-text welcome__sub">
        Create a private group for your cricket, office, or college gang — with your own weekly standings. Private circles never leak to public feeds.
      </p>

      <div style={{ display: "grid", gap: 10 }}>
        <button
          type="button"
          className="btn btn--primary"
          disabled={saving}
          onClick={() => {
            trackEvent("circle_created", { meta: { source: "onboarding" } });
            void finishOnboarding("/groups");
          }}
        >
          Create or join a Circle →
        </button>
        <a
          href={waShareUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="btn btn--ghost"
          style={{ textAlign: "center" }}
          onClick={() => trackEvent("circle_invited", { meta: { channel: "whatsapp", source: "onboarding" } })}
        >
          Invite friends on WhatsApp
        </a>
      </div>

      {effectiveReturnTo !== "/" && (
        <div
          style={{
            fontSize: 12.5,
            padding: "8px 12px",
            borderRadius: 8,
            background: "var(--surface-2)",
            color: "var(--text-secondary)",
          }}
        >
          Return context preserved — we’ll take you back to <strong>{effectiveReturnTo}</strong> when you finish or skip.
        </div>
      )}

      <div className="ask-actions ask-actions--split">
        <button type="button" className="ask-link" disabled={saving} onClick={() => void finishOnboarding(effectiveReturnTo)}>
          Skip for now
        </button>
        <button type="button" className="btn" disabled={saving} onClick={() => void finishOnboarding(effectiveReturnTo)}>
          {saving ? "Opening…" : effectiveReturnTo !== "/" ? "Return to where you left off →" : "Go to my feed →"}
        </button>
      </div>
    </div>
  );
}
