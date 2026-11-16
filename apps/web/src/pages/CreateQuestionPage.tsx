import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { outcomeLabel, type GroupSummaryDTO, type QuestionSummaryDTO, type QuestionType } from "@predictor/shared";
import { api } from "../lib/api.js";
import { useAuth } from "../lib/AuthContext.js";
import { QuestionTile } from "../components/QuestionTile.js";
import { CategoryTag } from "../components/CategoryTag.js";

type Step = "type" | "question" | "settings" | "preview";

const STEPS: { id: Step; label: string }[] = [
  { id: "type", label: "Type" },
  { id: "question", label: "Question" },
  { id: "settings", label: "Settings" },
  { id: "preview", label: "Preview" },
];

const TYPE_CARDS: { type: QuestionType; name: string; description: string; example: string; chips: [string, string] }[] = [
  {
    type: "YES_NO",
    name: "Yes / No",
    description: "A question with two possible answers.",
    example: "Will India win today's match?",
    chips: ["Yes", "No"],
  },
  {
    type: "AB",
    name: "A / B",
    description: "Choose between two competing options.",
    example: "Which team will win today's match?",
    chips: ["Option A", "Option B"],
  },
];

const PLACEHOLDERS: Record<QuestionType, { title: string; criteria: string }> = {
  YES_NO: {
    title: "Will India win today's match?",
    criteria: "Exactly how and when this resolves Yes or No, e.g. the official result on ESPNcricinfo.",
  },
  AB: {
    title: "Which team will win today's match?",
    criteria:
      "How the winner is decided, e.g. the official result on ESPNcricinfo. If neither option happens, the question is voided.",
  },
};

const LIMITS = { title: 200, option: 40, description: 2000, resolutionCriteria: 1000, category: 40 };

interface Draft {
  title: string;
  optionA: string;
  optionB: string;
  description: string;
  resolutionCriteria: string;
  category: string;
  /** "YYYY-MM-DD" and "HH:MM", local time. */
  closeDate: string;
  closeTime: string;
  /** null = public. */
  groupId: string | null;
}

type DraftErrors = Partial<Record<keyof Draft, string>>;

const pad = (n: number) => String(n).padStart(2, "0");
const toDateValue = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const toTimeValue = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const closesAtOf = (d: Draft) => (d.closeDate && d.closeTime ? new Date(`${d.closeDate}T${d.closeTime}`) : null);

const CLOSE_PRESETS: { label: string; at: () => Date }[] = [
  {
    label: "Tonight",
    at: () => {
      const d = new Date();
      d.setHours(23, 59, 0, 0);
      return d;
    },
  },
  { label: "In 1 day", at: () => new Date(Date.now() + 86_400_000) },
  { label: "In 1 week", at: () => new Date(Date.now() + 7 * 86_400_000) },
  { label: "In 1 month", at: () => new Date(Date.now() + 30 * 86_400_000) },
];

const len = (s: string) => s.trim().length;

/** Each step mirrors its part of createQuestionSchema, so problems show inline
 * on the step that owns the field rather than at publish time. */
function validateQuestion(type: QuestionType, d: Draft): DraftErrors {
  const errors: DraftErrors = {};
  if (len(d.title) < 10) errors.title = "At least 10 characters.";
  else if (len(d.title) > LIMITS.title) errors.title = `At most ${LIMITS.title} characters.`;
  if (type === "AB") {
    if (!len(d.optionA)) errors.optionA = "Required.";
    if (!len(d.optionB)) errors.optionB = "Required.";
    else if (d.optionA.trim().toLowerCase() === d.optionB.trim().toLowerCase()) errors.optionB = "Must differ from Option A.";
  }
  if (len(d.description) < 10) errors.description = "At least 10 characters.";
  else if (len(d.description) > LIMITS.description) errors.description = `At most ${LIMITS.description} characters.`;
  return errors;
}

function validateSettings(d: Draft, groups: GroupSummaryDTO[] | null): DraftErrors {
  const errors: DraftErrors = {};
  if (len(d.category) < 2) errors.category = "Pick or type a category.";
  if (d.groupId && groups && !groups.some((g) => g.id === d.groupId)) errors.groupId = "Choose one of your groups.";
  if (!d.closeDate) errors.closeDate = "Pick a closing date.";
  if (!d.closeTime) errors.closeTime = "Pick a closing time.";
  const closesAt = closesAtOf(d);
  if (closesAt && closesAt.getTime() <= Date.now()) errors.closeDate = "Closing time must be in the future.";
  if (len(d.resolutionCriteria) < 10) errors.resolutionCriteria = "At least 10 characters.";
  else if (len(d.resolutionCriteria) > LIMITS.resolutionCriteria) errors.resolutionCriteria = `At most ${LIMITS.resolutionCriteria} characters.`;
  return errors;
}

function formatClose(d: Date): string {
  return d.toLocaleString([], { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
}

function Counter({ value, max }: { value: string; max: number }) {
  return (
    <small className={`ask-counter${value.length > max * 0.9 ? " is-near" : ""}`}>
      {value.length}/{max}
    </small>
  );
}

export function CreateQuestionPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const initialGroupId = searchParams.get("groupId");

  const [step, setStep] = useState<Step>("type");
  const [type, setType] = useState<QuestionType | null>(null);
  const [draft, setDraft] = useState<Draft>({
    title: "",
    optionA: "",
    optionB: "",
    description: "",
    resolutionCriteria: "",
    category: "",
    closeDate: "",
    closeTime: "",
    groupId: initialGroupId,
  });
  const [errors, setErrors] = useState<DraftErrors>({});
  const [groups, setGroups] = useState<GroupSummaryDTO[] | null>(null);
  const [categories, setCategories] = useState<string[]>([]);
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<{ status: string } | null>(null);

  useEffect(() => {
    api.getMyGroups().then(setGroups).catch(() => setGroups([]));
    api.getCategories().then(setCategories).catch(() => setCategories([]));
  }, []);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setErrors((e) => (e[key] ? { ...e, [key]: undefined } : e));
  };

  const applyPreset = (at: Date) => {
    setDraft((d) => ({ ...d, closeDate: toDateValue(at), closeTime: toTimeValue(at) }));
    setErrors((e) => ({ ...e, closeDate: undefined, closeTime: undefined }));
  };

  const selectedGroup = groups?.find((g) => g.id === draft.groupId) ?? null;
  const closesAt = closesAtOf(draft);

  const goTo = (next: Step) => {
    setErrors({});
    setPublishError(null);
    setStep(next);
    window.scrollTo({ top: 0 });
  };

  const submitStep = (e: FormEvent, found: DraftErrors, next: Step) => {
    e.preventDefault();
    setErrors(found);
    if (Object.keys(found).length === 0) goTo(next);
  };

  const publish = async () => {
    if (!type || !closesAt) return;
    setPublishing(true);
    setPublishError(null);
    try {
      const { status } = await api.createQuestion({
        type,
        title: draft.title.trim(),
        description: draft.description.trim(),
        resolutionCriteria: draft.resolutionCriteria.trim(),
        category: draft.category.trim(),
        closesAt: closesAt.toISOString(),
        ...(type === "AB" ? { optionA: draft.optionA.trim(), optionB: draft.optionB.trim() } : {}),
        ...(draft.groupId ? { groupId: draft.groupId } : {}),
      });
      setSubmitted({ status });
      setTimeout(() => navigate(draft.groupId ? `/groups/${draft.groupId}` : "/"), 1800);
    } catch (err) {
      setPublishError(err instanceof Error ? err.message : "Could not publish the question.");
    } finally {
      setPublishing(false);
    }
  };

  const previewQuestion = useMemo<QuestionSummaryDTO | null>(() => {
    if (!type || !user) return null;
    const now = new Date().toISOString();
    return {
      id: "preview",
      title: draft.title.trim(),
      category: draft.category.trim(),
      status: "OPEN",
      closesAt: closesAt ? closesAt.toISOString() : now,
      createdAt: now,
      updatedAt: now,
      author: user,
      aggregate: { yesWeightedPct: 50, totalVotes: 0 },
      quality: { avgRating: 0, ratingCount: 0 },
      commentCount: 0,
      myVote: null,
      isFollowing: false,
      groupId: draft.groupId,
      groupName: selectedGroup?.name ?? null,
      groupInviteCode: null,
      type,
      optionA: type === "AB" ? draft.optionA.trim() : null,
      optionB: type === "AB" ? draft.optionB.trim() : null,
    };
  }, [type, user, draft, selectedGroup, closesAt]);

  if (submitted) {
    return (
      <div className="card ask">
        <p>
          {draft.groupId ? (
            <>
              Published! Your question is <strong>live now</strong> in {selectedGroup?.name ?? "the group"}.
            </>
          ) : submitted.status === "OPEN" ? (
            <>
              Published! As a trusted asker, your question is <strong>live now</strong> — no review wait.
            </>
          ) : (
            <>
              Submitted! Your question is <strong>pending moderation</strong> and will appear in the feed once
              approved.
            </>
          )}
        </p>
      </div>
    );
  }

  const stepIndex = STEPS.findIndex((s) => s.id === step);
  const placeholders = PLACEHOLDERS[type ?? "YES_NO"];
  const typeName = type === "AB" ? "A / B" : "Yes / No";

  return (
    <div className="card ask">
      <ol className="ask-steps" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s.id} className={i === stepIndex ? "is-current" : i < stepIndex ? "is-done" : ""}>
            <span className="ask-steps__num">{i < stepIndex ? "✓" : i + 1}</span>
            <span className="ask-steps__label">{s.label}</span>
          </li>
        ))}
      </ol>

      {step === "type" && (
        <>
          <h2 className="ask-heading">What would you like to ask?</h2>
          <p className="ask-sub">Choose how people will predict the outcome.</p>
          <div className="ask-types" role="radiogroup" aria-label="Question type">
            {TYPE_CARDS.map((c) => (
              <button
                key={c.type}
                type="button"
                role="radio"
                aria-checked={type === c.type}
                className={`ask-type ask-type--${c.type === "AB" ? "ab" : "yn"}${type === c.type ? " is-selected" : ""}`}
                onClick={() => setType(c.type)}
              >
                <span className="ask-type__check" aria-hidden="true">
                  {type === c.type ? "✓" : ""}
                </span>
                <span className="ask-type__name">{c.name}</span>
                <span className="ask-type__desc">{c.description}</span>
                <span className="ask-type__chips" aria-hidden="true">
                  <span className="ask-chip-answer ask-chip-answer--yes">{c.chips[0]}</span>
                  <span className="ask-chip-answer ask-chip-answer--no">{c.chips[1]}</span>
                </span>
                <span className="ask-type__example">
                  <small>Example</small>“{c.example}”
                </span>
              </button>
            ))}
          </div>
          <div className="ask-actions">
            <button className="btn" type="button" disabled={!type} onClick={() => goTo("question")}>
              Next →
            </button>
          </div>
        </>
      )}

      {step === "question" && type && (
        <form className="form-grid" onSubmit={(e) => submitStep(e, validateQuestion(type, draft), "settings")} noValidate>
          <div>
            <h2 className="ask-heading">Frame your question</h2>
            <p className="ask-sub">
              {typeName} question ·{" "}
              <button type="button" className="ask-link" onClick={() => goTo("type")}>
                change type
              </button>
            </p>
          </div>

          <label className="ask-field">
            <span>Your question *</span>
            <input
              placeholder={placeholders.title}
              value={draft.title}
              onChange={(e) => set("title", e.target.value)}
              maxLength={LIMITS.title}
              autoFocus
            />
            <span className="ask-field__foot">
              {errors.title ? <small className="error-text">{errors.title}</small> : <span />}
              <Counter value={draft.title} max={LIMITS.title} />
            </span>
          </label>

          {type === "AB" && (
            <div className="ask-options-box">
              <p className="ask-options-box__hint">Add the two options people will choose between.</p>
              <div className="ask-options">
                <label className="ask-field ask-option ask-option--a">
                  <span>Option A *</span>
                  <input placeholder="e.g. India" value={draft.optionA} onChange={(e) => set("optionA", e.target.value)} maxLength={LIMITS.option} />
                  {errors.optionA && <small className="error-text">{errors.optionA}</small>}
                </label>
                <span className="ask-options__vs" aria-hidden="true">
                  vs
                </span>
                <label className="ask-field ask-option ask-option--b">
                  <span>Option B *</span>
                  <input placeholder="e.g. Australia" value={draft.optionB} onChange={(e) => set("optionB", e.target.value)} maxLength={LIMITS.option} />
                  {errors.optionB && <small className="error-text">{errors.optionB}</small>}
                </label>
              </div>
            </div>
          )}

          <label className="ask-field">
            <span>Description *</span>
            <textarea
              rows={3}
              placeholder="Context people need to make a call — what's at stake, key facts, links."
              value={draft.description}
              onChange={(e) => set("description", e.target.value)}
              maxLength={LIMITS.description}
            />
            <span className="ask-field__foot">
              {errors.description ? <small className="error-text">{errors.description}</small> : <span />}
              <Counter value={draft.description} max={LIMITS.description} />
            </span>
          </label>

          <div className="ask-actions ask-actions--split">
            <button type="button" className="btn btn--ghost" onClick={() => goTo("type")}>
              ← Back
            </button>
            <button className="btn" type="submit">
              Next →
            </button>
          </div>
        </form>
      )}

      {step === "settings" && type && (
        <form className="form-grid" onSubmit={(e) => submitStep(e, validateSettings(draft, groups), "preview")} noValidate>
          <div>
            <h2 className="ask-heading">Question settings</h2>
            <p className="ask-sub">Who can take part, when it closes, and how it's decided.</p>
          </div>

          <label className="ask-field">
            <span>Category *</span>
            <input list="ask-categories" placeholder="e.g. Sports" value={draft.category} onChange={(e) => set("category", e.target.value)} maxLength={LIMITS.category} />
            <datalist id="ask-categories">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
            {errors.category && <small className="error-text">{errors.category}</small>}
          </label>

          <fieldset className="ask-field ask-visibility">
            <legend>Audience *</legend>
            <label className={`ask-visibility__option${draft.groupId === null ? " is-selected" : ""}`}>
              <input type="radio" name="visibility" checked={draft.groupId === null} onChange={() => set("groupId", null)} />
              <span>
                <strong>🌍 Public</strong>
                <small>Visible to all Mitro users. Counts toward your public Forecast Rating.</small>
              </span>
            </label>
            <label
              className={`ask-visibility__option${draft.groupId !== null ? " is-selected" : ""}${groups?.length === 0 ? " is-disabled" : ""}`}
            >
              <input
                type="radio"
                name="visibility"
                checked={draft.groupId !== null}
                disabled={!groups || groups.length === 0}
                onChange={() => set("groupId", groups?.[0]?.id ?? null)}
              />
              <span>
                <strong>🔒 Private group</strong>
                <small>Only members can see and predict. Never in public feeds or leaderboards; counts only in that group.</small>
                {groups?.length === 0 && (
                  <small>
                    You're not in any groups yet — <Link to="/groups">create one</Link>.
                  </small>
                )}
                {draft.groupId !== null && groups && groups.length > 0 && (
                  <select value={draft.groupId} onChange={(e) => set("groupId", e.target.value)} aria-label="Group">
                    {groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                )}
              </span>
            </label>
            {errors.groupId && <small className="error-text">{errors.groupId}</small>}
          </fieldset>

          <div className="ask-field">
            <span>Closes *</span>
            <div className="ask-presets">
              {CLOSE_PRESETS.map((p) => (
                <button key={p.label} type="button" className="ask-chip" onClick={() => applyPreset(p.at())}>
                  {p.label}
                </button>
              ))}
            </div>
            <div className="ask-datetime">
              <label>
                <small>Date</small>
                <input type="date" value={draft.closeDate} min={toDateValue(new Date())} onChange={(e) => set("closeDate", e.target.value)} />
              </label>
              <label>
                <small>Time</small>
                <input type="time" value={draft.closeTime} onChange={(e) => set("closeTime", e.target.value)} />
              </label>
            </div>
            {(errors.closeDate || errors.closeTime) && <small className="error-text">{errors.closeDate ?? errors.closeTime}</small>}
          </div>

          <label className="ask-field">
            <span>Resolution criteria *</span>
            <textarea
              rows={3}
              placeholder={placeholders.criteria}
              value={draft.resolutionCriteria}
              onChange={(e) => set("resolutionCriteria", e.target.value)}
              maxLength={LIMITS.resolutionCriteria}
            />
            <span className="ask-field__foot">
              {errors.resolutionCriteria ? <small className="error-text">{errors.resolutionCriteria}</small> : <span />}
              <Counter value={draft.resolutionCriteria} max={LIMITS.resolutionCriteria} />
            </span>
          </label>

          <div className="ask-actions ask-actions--split">
            <button type="button" className="btn btn--ghost" onClick={() => goTo("question")}>
              ← Back
            </button>
            <button className="btn" type="submit">
              Next: Preview →
            </button>
          </div>
        </form>
      )}

      {step === "preview" && type && previewQuestion && closesAt && (
        <>
          <h2 className="ask-heading">Preview your question</h2>
          <p className="ask-sub">This is how it will look in the feed. Nothing is published until you hit Publish.</p>
          <div className="ask-preview">
            <QuestionTile question={previewQuestion} loggedIn canVote={false} preview onVote={async () => {}} />
          </div>
          <dl className="ask-summary">
            <dt>Type</dt>
            <dd>
              {typeName}{" "}
              <button type="button" className="ask-link" onClick={() => goTo("type")}>
                Edit
              </button>
            </dd>
            <dt>{type === "AB" ? "Options" : "Outcomes"}</dt>
            <dd>
              {outcomeLabel(previewQuestion, "YES")} / {outcomeLabel(previewQuestion, "NO")}
            </dd>
            <dt>Description</dt>
            <dd className="ask-summary__text">
              {draft.description.trim()}{" "}
              <button type="button" className="ask-link" onClick={() => goTo("question")}>
                Edit
              </button>
            </dd>
            <dt>Category</dt>
            <dd>
              <CategoryTag category={previewQuestion.category} />
            </dd>
            <dt>Audience</dt>
            <dd>{selectedGroup ? `🔒 Private group: ${selectedGroup.name}` : "🌍 Public"}</dd>
            <dt>Closes</dt>
            <dd>{formatClose(closesAt)}</dd>
            <dt>Resolution criteria</dt>
            <dd className="ask-summary__text">
              {draft.resolutionCriteria.trim()}{" "}
              <button type="button" className="ask-link" onClick={() => goTo("settings")}>
                Edit
              </button>
            </dd>
          </dl>
          {!draft.groupId && <p className="muted-text">Public questions are checked by a moderator before they appear in the feed.</p>}
          {publishError && <div className="error-text">{publishError}</div>}
          <div className="ask-actions ask-actions--split">
            <button type="button" className="btn btn--ghost" onClick={() => goTo("settings")} disabled={publishing}>
              ← Back
            </button>
            <button type="button" className="btn" onClick={publish} disabled={publishing}>
              {publishing ? "Publishing…" : "Publish question"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
