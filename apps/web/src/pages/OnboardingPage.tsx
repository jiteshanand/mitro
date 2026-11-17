import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import {
  INTEREST_OPTIONS,
  LANGUAGE_OPTIONS,
  MIN_RECOMMENDED_INTERESTS,
  type AccountDTO,
  type OnboardingInput,
} from "@predictor/shared";
import { api } from "../lib/api.js";
import { useAuth } from "../lib/AuthContext.js";
import { useReturnTo } from "../lib/useFinishSignIn.js";
import { colorForCategory, iconForCategory } from "../lib/categoryColors.js";

type Interest = (typeof INTEREST_OPTIONS)[number];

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

/** First-run welcome step (and, once onboarded, the "edit profile details" page). */
export function OnboardingPage() {
  const { user, updateUser } = useAuth();
  const navigate = useNavigate();
  const returnTo = useReturnTo();
  const [account, setAccount] = useState<AccountDTO | null>(null);
  const [form, setForm] = useState<Required<Omit<OnboardingInput, "interests">> & { interests: Interest[] }>({
    displayName: user?.displayName ?? "",
    preferredLanguage: "",
    country: "",
    region: "",
    interests: [],
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api
      .getAccount()
      .then((a) => {
        setAccount(a);
        setForm({
          displayName: a.displayName,
          preferredLanguage: a.preferredLanguage ?? "",
          country: a.country ?? (a.onboarded ? "" : "India"),
          region: a.region ?? "",
          interests: a.interests.filter((i): i is Interest => (INTEREST_OPTIONS as readonly string[]).includes(i)),
        });
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Couldn't load your account"));
  }, []);

  const editing = Boolean(account?.onboarded);
  const picked = form.interests.length;
  const enoughInterests = picked >= MIN_RECOMMENDED_INTERESTS;

  const toggleInterest = (i: Interest) =>
    setForm((f) => ({
      ...f,
      interests: f.interests.includes(i) ? f.interests.filter((x) => x !== i) : [...f.interests, i],
    }));

  const save = async (e?: FormEvent) => {
    e?.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const res = await api.saveProfile(form);
      updateUser(res.user, true);
      navigate(editing ? "/me" : returnTo, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save");
      setSaving(false);
    }
  };

  if (!account) {
    return error ? <p className="error-text">{error}</p> : <p className="muted-text">Loading…</p>;
  }

  return (
    <form className="card welcome" onSubmit={save}>
      <h2 className="welcome__title">{editing ? "Your profile details" : `Welcome to Mitro, ${form.displayName || "friend"}!`}</h2>
      {!editing && (
        <p className="muted-text welcome__sub">A few quick details so we can show you the questions you'll care about.</p>
      )}

      <div className="welcome__verified">
        <span className="welcome__verified-badge">✓ Verified</span>
        <span>{account.email}</span>
      </div>

      <label className="ask-field">
        <span className="ask-label">Display name *</span>
        <input
          value={form.displayName}
          onChange={(e) => setForm({ ...form, displayName: e.target.value })}
          minLength={2}
          maxLength={40}
          required
        />
        <span className="muted-text ask-hint">Shown next to your predictions and on leaderboards.</span>
      </label>

      <fieldset className="welcome__interests">
        <legend className="ask-label">
          What are you into?{" "}
          <span className={`welcome__count${enoughInterests ? " is-done" : ""}`}>
            {enoughInterests ? `✓ ${picked} picked` : `Pick at least ${MIN_RECOMMENDED_INTERESTS} · ${picked}/${MIN_RECOMMENDED_INTERESTS}`}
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
        <span className="ask-label">City / region</span>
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
        <span className="muted-text ask-hint">Optional. Helps us surface local questions.</span>
      </label>

      {error && <div className="error-text">{error}</div>}

      <div className="ask-actions ask-actions--split">
        {editing ? (
          <button type="button" className="btn btn--ghost" onClick={() => navigate("/me")}>
            Cancel
          </button>
        ) : (
          <button type="button" className="ask-link" onClick={() => save()} disabled={saving || form.displayName.trim().length < 2}>
            Skip for now
          </button>
        )}
        <button className="btn" type="submit" disabled={saving || (!editing && !enoughInterests)}>
          {saving ? "Saving…" : editing ? "Save" : "Start predicting →"}
        </button>
      </div>
    </form>
  );
}
