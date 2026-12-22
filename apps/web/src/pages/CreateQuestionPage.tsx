import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  HIDDEN_SPLIT_MIN_VOTES,
  outcomeLabel,
  type AiCheckField,
  type AiDraftInput,
  type GroupSummaryDTO,
  type LeagueDTO,
  type QuestionSummaryDTO,
  type QuestionType,
} from "@mitro/shared";
import { api } from "../lib/api.js";
import { useAuth } from "../lib/AuthContext.js";
import { useAuthConfig } from "../lib/useAuthConfig.js";
import { QuestionTile } from "../components/QuestionTile.js";
import { CategoryTag } from "../components/CategoryTag.js";
import { AiButton, AiCheckBox, AiEditedTag } from "../components/AskAi.js";
import { VOTE_MODES, parseVoteMode, voteModeFields, type VoteMode } from "../lib/voteMode.js";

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

const LIMITS = { title: 200, option: 40, description: 2000, resolutionCriteria: 1000, category: 40, matchFixture: 80 };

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
  /** Flash room length in minutes; overrides the close date. */
  flash: number | null;
  leagueId: string | null;
  matchFixture: string;
  /** Circle questions only. */
  voteMode: VoteMode;
}

type DraftErrors = Partial<Record<keyof Draft, string>>;

/** Fields the one-tap AI enhance may rewrite. */
type AiFieldKey = "title" | "optionA" | "optionB" | "description" | "closeDate" | "closeTime" | "resolutionCriteria" | "category";

const pad = (n: number) => String(n).padStart(2, "0");
const toDateValue = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const toTimeValue = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const closesAtOf = (d: Draft) =>
  d.flash ? new Date(Date.now() + d.flash * 60_000) : d.closeDate && d.closeTime ? new Date(`${d.closeDate}T${d.closeTime}`) : null;

const FLASH_PRESETS = [
  { label: "⚡ 15 min flash", minutes: 15 },
  { label: "⚡ 30 min flash", minutes: 30 },
  { label: "⚡ 1 hr flash", minutes: 60 },
  { label: "⚡ 3 hr flash", minutes: 180 },
];
const flashLength = (minutes: number) =>
  minutes < 60 ? `${minutes} min` : minutes === 60 ? "1 hour" : `${minutes / 60} hours`;

const FLASH_TEMPLATES: {
  label: string;
  title: string;
  description: string;
  resolutionCriteria: string;
  category: string;
  minutes: number;
}[] = [
  {
    label: "🏏 Next wicket / over",
    title: "Will a wicket fall in the next 3 overs?",
    description: "Live match moment — resolves immediately once the 3rd over completes.",
    resolutionCriteria: "Resolves YES if at least one wicket falls in the next 3 completed overs on official broadcast/Cricbuzz.",
    category: "Sports",
    minutes: 15,
  },
  {
    label: "🪙 Toss winner",
    title: "Will the chasing team win tonight's toss and bowl first?",
    description: "Pre-match flash room locking right before the coin toss.",
    resolutionCriteria: "Resolves YES if the toss winner elects to field/bowl first per official match toss announcement.",
    category: "Sports",
    minutes: 30,
  },
  {
    label: "📈 Sensex close",
    title: "Will Sensex close in the green today at 3:30 PM IST?",
    description: "Intraday market close call locking before the final bell.",
    resolutionCriteria: "Resolves YES if BSE Sensex official closing level today is above previous trading day's close.",
    category: "Business",
    minutes: 60,
  },
  {
    label: "🎬 Trailer / episode",
    title: "Will the new trailer cross 10M YouTube views within 3 hours?",
    description: "Live pop-culture milestone flash room.",
    resolutionCriteria: "Resolves YES if the official YouTube upload displays 10M+ views at the 3-hour mark.",
    category: "Entertainment",
    minutes: 180,
  },
];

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
  if (!d.flash) {
    if (!d.closeDate) errors.closeDate = "Pick a closing date.";
    if (!d.closeTime) errors.closeTime = "Pick a closing time.";
    const closesAt = closesAtOf(d);
    if (closesAt && closesAt.getTime() <= Date.now()) errors.closeDate = "Closing time must be in the future.";
  }
  if (len(d.resolutionCriteria) < 10) errors.resolutionCriteria = "At least 10 characters.";
  else if (len(d.resolutionCriteria) > LIMITS.resolutionCriteria) errors.resolutionCriteria = `At most ${LIMITS.resolutionCriteria} characters.`;
  return errors;
}

function validateSettings(d: Draft, groups: GroupSummaryDTO[] | null): DraftErrors {
  const errors: DraftErrors = {};
  if (len(d.category) < 2) errors.category = "Pick or type a category.";
  if (d.groupId && groups && !groups.some((g) => g.id === d.groupId)) errors.groupId = "Choose one of your groups.";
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

  // Circle starters are all Yes/No, so a prefilled title skips the type step.
  const fromStarter = Boolean(searchParams.get("title"));
  const [step, setStep] = useState<Step>(fromStarter ? "question" : "type");
  const [type, setType] = useState<QuestionType | null>(fromStarter ? "YES_NO" : null);
  const [draft, setDraft] = useState<Draft>(() => {
    const flash = searchParams.get("flash") ? 60 : null;
    const closeHours = Number(searchParams.get("closeHours"));
    const defaultEnd = flash
      ? new Date(Date.now() + flash * 60_000)
      : Number.isFinite(closeHours) && closeHours > 0
        ? new Date(Date.now() + closeHours * 3600_000)
        : null;
    return {
      title: (searchParams.get("title") ?? "").slice(0, LIMITS.title),
      optionA: "",
      optionB: "",
      description: (searchParams.get("description") ?? "").slice(0, LIMITS.description),
      resolutionCriteria: (searchParams.get("criteria") ?? "").slice(0, LIMITS.resolutionCriteria),
      category: (searchParams.get("category") ?? "").slice(0, LIMITS.category),
      closeDate: defaultEnd ? toDateValue(defaultEnd) : "",
      closeTime: defaultEnd ? toTimeValue(defaultEnd) : "",
      groupId: initialGroupId,
      flash,
      leagueId: null,
      matchFixture: "",
      voteMode: parseVoteMode(searchParams.get("votes")),
    };
  });
  const [errors, setErrors] = useState<DraftErrors>({});
  const [groups, setGroups] = useState<GroupSummaryDTO[] | null>(null);
  const [categories, setCategories] = useState<string[]>([]);
  const [leagues, setLeagues] = useState<LeagueDTO[]>([]);
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<{ status: string } | null>(null);

  useEffect(() => {
    api.getMyGroups().then(setGroups).catch(() => setGroups([]));
    api.getCategories().then(setCategories).catch(() => setCategories([]));
    const leagueSlug = searchParams.get("league");
    api
      .getLeagues()
      .then((list) => {
        setLeagues(list);
        const preset = leagueSlug ? list.find((l) => l.slug === leagueSlug) : undefined;
        if (preset) setDraft((d) => ({ ...d, leagueId: preset.id, category: d.category || preset.category }));
      })
      .catch(() => setLeagues([]));
  }, []);

  /** The asker's own text for each field the AI rewrote, kept from the first rewrite so Undo always restores it. */
  const [aiBefore, setAiBefore] = useState<Partial<Record<AiFieldKey, string>>>({});
  const [altTitles, setAltTitles] = useState<string[]>([]);
  const [enhancing, setEnhancing] = useState(false);
  const [enhanceError, setEnhanceError] = useState<string | null>(null);
  const questionTopRef = useRef<HTMLDivElement>(null);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    const pickingDate = key === "closeDate" || key === "closeTime";
    setDraft((d) => ({ ...d, [key]: value, ...(pickingDate ? { flash: null } : {}) }));
    setErrors((e) => (e[key] ? { ...e, [key]: undefined } : e));
    // Typing over an AI rewrite makes it the asker's own text.
    if (key in aiBefore) {
      setAiBefore((b) => {
        const next = { ...b };
        delete next[key as AiFieldKey];
        if (key === "optionA") delete next.optionB;
        if (key === "optionB") delete next.optionA;
        if (key === "closeDate") delete next.closeTime;
        if (key === "closeTime") delete next.closeDate;
        return next;
      });
    }
  };

  const applyPreset = (at: Date, flash: number | null = null) => {
    setDraft((d) => ({ ...d, closeDate: toDateValue(at), closeTime: toTimeValue(at), flash }));
    setErrors((e) => ({ ...e, closeDate: undefined, closeTime: undefined }));
    setAiBefore((b) => {
      const next = { ...b };
      delete next.closeDate;
      delete next.closeTime;
      return next;
    });
  };

  const selectedGroup = groups?.find((g) => g.id === draft.groupId) ?? null;
  const selectedLeague = leagues.find((l) => l.id === draft.leagueId) ?? null;

  const pickLeague = (id: string | null) => {
    const league = leagues.find((l) => l.id === id);
    setDraft((d) => ({ ...d, leagueId: id, category: league && !d.category.trim() ? league.category : d.category }));
  };
  const closesAt = closesAtOf(draft);
  const aiOn = Boolean(useAuthConfig()?.ai);

  const aiDraft = (): AiDraftInput => ({
    type: type ?? "YES_NO",
    title: draft.title.trim(),
    description: draft.description.trim(),
    ...(type === "AB" ? { optionA: draft.optionA.trim(), optionB: draft.optionB.trim() } : {}),
    ...(draft.resolutionCriteria.trim() ? { resolutionCriteria: draft.resolutionCriteria.trim() } : {}),
    ...(draft.category.trim() ? { category: draft.category.trim() } : {}),
    ...(closesAt && !Number.isNaN(closesAt.getTime()) ? { closesAt: closesAt.toISOString() } : {}),
  });

  const enhance = async () => {
    setEnhancing(true);
    setEnhanceError(null);
    try {
      const r = await api.aiEnhanceQuestion(aiDraft());
      const next: Partial<Record<AiFieldKey, string>> = {
        title: r.title,
        description: r.description,
        resolutionCriteria: r.resolutionCriteria,
      };
      if (type === "AB" && r.optionA && r.optionB) {
        next.optionA = r.optionA;
        next.optionB = r.optionB;
      }
      if (r.closesAt && !draft.flash) {
        const at = new Date(r.closesAt);
        next.closeDate = toDateValue(at);
        next.closeTime = toTimeValue(at);
      }
      if (!draft.category.trim()) next.category = r.category;
      const changed = (Object.keys(next) as AiFieldKey[]).filter((k) => next[k] !== draft[k]);
      setAiBefore((b) => {
        const kept = { ...b };
        for (const k of changed) if (!(k in kept)) kept[k] = draft[k];
        return kept;
      });
      setDraft((d) => ({ ...d, ...next }));
      setErrors((e) => {
        const cleared = { ...e };
        for (const k of changed) delete cleared[k];
        return cleared;
      });
      setAltTitles(r.altTitles.filter((t) => t !== r.title));
      questionTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (err) {
      setEnhanceError(err instanceof Error ? err.message : "AI help failed. Please try again.");
    } finally {
      setEnhancing(false);
    }
  };

  const undoAi = (keys: AiFieldKey[]) => {
    setDraft((d) => {
      const restored = { ...d };
      for (const k of keys) if (k in aiBefore) restored[k] = aiBefore[k]!;
      return restored;
    });
    setAiBefore((b) => {
      const next = { ...b };
      for (const k of keys) delete next[k];
      return next;
    });
    if (keys.includes("title")) setAltTitles([]);
  };

  const aiEditedCount = Object.keys(aiBefore).filter((k) => k !== "optionB" && k !== "closeTime" && k !== "category").length;

  const editField = (field: AiCheckField) => goTo(field === "category" ? "settings" : "question");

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
        ...(draft.flash ? { flashMinutes: draft.flash } : {}),
        ...(draft.leagueId ? { leagueId: draft.leagueId } : {}),
        ...(draft.matchFixture.trim() ? { matchFixture: draft.matchFixture.trim() } : {}),
        ...(draft.groupId ? voteModeFields(draft.voteMode) : {}),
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
      imageUrl: null,
      reactions: { fire: 0, target: 0, popcorn: 0 },
      myReactions: [],
      voterInitials: [],
      featuredTake: null,
      flashMinutes: draft.flash,
      league: selectedLeague ? { id: selectedLeague.id, slug: selectedLeague.slug, shortName: selectedLeague.shortName } : null,
      matchFixture: draft.matchFixture.trim() || null,
      ...(draft.groupId ? voteModeFields(draft.voteMode) : { hiddenVotes: false, revealVotesAtClose: false }),
      votesRevealed: false,
    };
  }, [type, user, draft, selectedGroup, selectedLeague, closesAt]);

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
      {draft.groupId && (
        <div className="ask-circle-banner" role="status">
          <div>
            <strong>🔒 Asking in {selectedGroup ? selectedGroup.name : "your private circle"}</strong>
            <span>Private to circle members · goes live straight away (no public review wait)</span>
          </div>
          <Link to={`/groups/${draft.groupId}`} className="ask-circle-banner__back">
            ← Back to circle
          </Link>
        </div>
      )}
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
          <div ref={questionTopRef}>
            <h2 className="ask-heading">Frame your question</h2>
            <p className="ask-sub">
              {typeName} question ·{" "}
              <button type="button" className="ask-link" onClick={() => goTo("type")}>
                change type
              </button>
            </p>
          </div>

          <label className="ask-field">
            <span className="ask-field__label">
              Your question *{"title" in aiBefore && <AiEditedTag onUndo={() => undoAi(["title"])} />}
            </span>
            <textarea
              className="ask-title-input"
              rows={2}
              placeholder={placeholders.title}
              value={draft.title}
              onChange={(e) => set("title", e.target.value.replace(/\n/g, " "))}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
              maxLength={LIMITS.title}
              autoFocus
            />
            <span className="ask-field__foot">
              {errors.title ? <small className="error-text">{errors.title}</small> : <span />}
              <Counter value={draft.title} max={LIMITS.title} />
            </span>
          </label>
          {"title" in aiBefore && altTitles.length > 0 && (
            <div className="ai-alts">
              <small>Other wordings:</small>
              {altTitles.map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`ask-chip ai-chip${draft.title === t ? " is-on" : ""}`}
                  onClick={() => setDraft((d) => ({ ...d, title: t }))}
                >
                  {t}
                </button>
              ))}
            </div>
          )}

          {type === "AB" && (
            <div className="ask-options-box">
              <p className="ask-options-box__hint">
                Add the two options people will choose between.
                {"optionA" in aiBefore && <AiEditedTag onUndo={() => undoAi(["optionA", "optionB"])} />}
              </p>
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
            <span className="ask-field__label">
              Description *{"description" in aiBefore && <AiEditedTag onUndo={() => undoAi(["description"])} />}
            </span>
            <textarea
              rows={"description" in aiBefore ? 5 : 3}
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

          <div className="ask-field">
            <span className="ask-field__label">
              Voting closes *
              {("closeDate" in aiBefore || "closeTime" in aiBefore) && (
                <AiEditedTag onUndo={() => undoAi(["closeDate", "closeTime"])} />
              )}
            </span>
            <div className="ask-presets">
              {FLASH_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  className={`ask-chip ask-chip--flash${draft.flash === p.minutes ? " is-on" : ""}`}
                  aria-pressed={draft.flash === p.minutes}
                  onClick={() => applyPreset(new Date(Date.now() + p.minutes * 60_000), p.minutes)}
                >
                  {p.label}
                </button>
              ))}
              {CLOSE_PRESETS.map((p) => (
                <button key={p.label} type="button" className="ask-chip" onClick={() => applyPreset(p.at())}>
                  {p.label}
                </button>
              ))}
            </div>
            {draft.flash && (
              <>
                <small className="ask-flash-note">
                  Flash room: a live-moment call that closes {flashLength(draft.flash)} after it goes live (locked once calls come in).
                </small>
                <div className="ask-flash-templates">
                  <span className="muted-text" style={{ fontSize: 12, fontWeight: 600 }}>Quick flash templates:</span>
                  <div className="ask-chips" style={{ marginTop: 6 }}>
                    {FLASH_TEMPLATES.map((tpl) => (
                      <button
                        key={tpl.label}
                        type="button"
                        className="ask-chip"
                        onClick={() => {
                          const end = new Date(Date.now() + tpl.minutes * 60_000);
                          setDraft((d) => ({
                            ...d,
                            title: tpl.title,
                            description: tpl.description,
                            resolutionCriteria: tpl.resolutionCriteria,
                            category: tpl.category,
                            closeDate: toDateValue(end),
                            closeTime: toTimeValue(end),
                            flash: tpl.minutes,
                          }));
                        }}
                      >
                        {tpl.label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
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
            <span className="ask-field__label">
              Resolution criteria *
              {"resolutionCriteria" in aiBefore && <AiEditedTag onUndo={() => undoAi(["resolutionCriteria"])} />}
            </span>
            <textarea
              rows={"resolutionCriteria" in aiBefore ? 8 : 3}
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

          {aiOn && (
            <div className="ai-box ai-enhance">
              <div className="ai-box__head">
                <div>
                  <strong>{aiEditedCount > 0 ? "AI has polished your question" : "Make it great with AI"}</strong>
                  <small>
                    {aiEditedCount > 0
                      ? "Review the fields marked ✨ above. Next keeps them; Undo any you don't like."
                      : "One tap fixes grammar, sharpens the question, writes the description and resolution criteria, and suggests when voting should close."}
                  </small>
                </div>
                <AiButton onClick={enhance} loading={enhancing} disabled={len(draft.title) < 5}>
                  {aiEditedCount > 0 ? "Enhance again" : "Enhance with AI"}
                </AiButton>
              </div>
              {len(draft.title) < 5 && <small className="muted-text">Type your question first, even roughly.</small>}
              {enhanceError && <small className="error-text">{enhanceError}</small>}
              {aiEditedCount > 0 && (
                <button
                  type="button"
                  className="ask-link ai-enhance__revert"
                  onClick={() => undoAi(Object.keys(aiBefore) as AiFieldKey[])}
                >
                  Keep my original for everything
                </button>
              )}
            </div>
          )}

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
            <p className="ask-sub">Where it's filed and who can take part.</p>
          </div>

          <label className="ask-field">
            <span className="ask-field__label">
              Category *{"category" in aiBefore && <AiEditedTag onUndo={() => undoAi(["category"])} />}
            </span>
            <input list="ask-categories" placeholder="e.g. Sports" value={draft.category} onChange={(e) => set("category", e.target.value)} maxLength={LIMITS.category} />
            <datalist id="ask-categories">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
            {errors.category && <small className="error-text">{errors.category}</small>}
          </label>

          {leagues.length > 0 && (
            <div className="ask-field">
              <span className="ask-field__label">League</span>
              <div className="ask-presets" role="radiogroup" aria-label="League">
                <button type="button" role="radio" aria-checked={draft.leagueId === null} className={`ask-chip${draft.leagueId === null ? " is-on" : ""}`} onClick={() => pickLeague(null)}>
                  None
                </button>
                {leagues.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    role="radio"
                    aria-checked={draft.leagueId === l.id}
                    className={`ask-chip${draft.leagueId === l.id ? " is-on" : ""}`}
                    onClick={() => pickLeague(l.id)}
                  >
                    {l.shortName}
                  </button>
                ))}
              </div>
              <small className="ask-field__foot">
                {selectedLeague
                  ? draft.groupId
                    ? `Tagged ${selectedLeague.shortName}. Circle questions stay inside the circle and don't appear in the league arena.`
                    : `Shows in the ${selectedLeague.shortName} arena and counts towards its standings once resolved.`
                  : "Optional. Tag a cricket or football question to put it in that league's arena."}
              </small>
            </div>
          )}

          {(selectedLeague || draft.matchFixture) && (
            <label className="ask-field">
              <span className="ask-field__label">Match</span>
              <input
                placeholder="e.g. RCB vs MI, Match 42"
                value={draft.matchFixture}
                onChange={(e) => set("matchFixture", e.target.value)}
                maxLength={LIMITS.matchFixture}
              />
              <small className="ask-field__foot">Optional. Shown on the card so fans can find tonight's game.</small>
            </label>
          )}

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

          {draft.groupId !== null && (
            <fieldset className="ask-votemode">
              <legend>Who picked what</legend>
              <div className="ask-votemode__seg" role="radiogroup" aria-label="Who picked what">
                {VOTE_MODES.map((m) => (
                  <label key={m.id} className={`ask-votemode__opt${draft.voteMode === m.id ? " is-selected" : ""}`}>
                    <input type="radio" name="voteMode" checked={draft.voteMode === m.id} onChange={() => set("voteMode", m.id)} />
                    {m.label}
                  </label>
                ))}
              </div>
              <small>
                {VOTE_MODES.find((m) => m.id === draft.voteMode)!.hint}
                {draft.voteMode !== "open" && ` The crowd split shows once ${HIDDEN_SPLIT_MIN_VOTES} people have called.`} Can't be changed
                after publishing.
              </small>
            </fieldset>
          )}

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
            <dd>
              {selectedGroup ? `🔒 Private group: ${selectedGroup.name}` : "🌍 Public"}
              {selectedGroup && ` · ${VOTE_MODES.find((m) => m.id === draft.voteMode)!.label.toLowerCase()}`}
            </dd>
            <dt>Closes</dt>
            <dd>
              {draft.flash
                ? `⚡ Flash room: ${flashLength(draft.flash)} after it goes live${draft.groupId ? "" : " (the clock starts once it's approved)"}`
                : formatClose(closesAt)}
            </dd>
            <dt>Resolution criteria</dt>
            <dd className="ask-summary__text">
              {draft.resolutionCriteria.trim()}{" "}
              <button type="button" className="ask-link" onClick={() => goTo("question")}>
                Edit
              </button>
            </dd>
          </dl>
          {aiOn && <AiCheckBox buildDraft={aiDraft} onEdit={editField} />}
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
