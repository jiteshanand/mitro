import { useEffect, useState, type FormEvent } from "react";
import type { LeagueDTO, QuestionLeagueDTO } from "@predictor/shared";
import { api } from "../lib/api.js";

export interface QuestionFormValues {
  title: string;
  description: string;
  resolutionCriteria: string;
  category: string;
  closesAt: string;
  leagueId: string | null;
  matchFixture: string;
}

interface QuestionFormProps {
  initial?: Partial<QuestionFormValues> & { closesAtIso?: string; league?: QuestionLeagueDTO | null };
  lockCriteriaAndClose?: boolean;
  lockTitleAndDescription?: boolean;
  submitLabel: string;
  submittingLabel: string;
  onSubmit: (values: QuestionFormValues) => Promise<void>;
  onCancel?: () => void;
}

function isoToLocalInputValue(iso: string | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function QuestionForm({
  initial,
  lockCriteriaAndClose = false,
  lockTitleAndDescription = false,
  submitLabel,
  submittingLabel,
  onSubmit,
  onCancel,
}: QuestionFormProps) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [resolutionCriteria, setResolutionCriteria] = useState(initial?.resolutionCriteria ?? "");
  const [category, setCategory] = useState(initial?.category ?? "");
  const [closesAt, setClosesAt] = useState(initial?.closesAt ?? isoToLocalInputValue(initial?.closesAtIso));
  const [leagueId, setLeagueId] = useState<string | null>(initial?.league?.id ?? null);
  const [matchFixture, setMatchFixture] = useState(initial?.matchFixture ?? "");
  const [leagues, setLeagues] = useState<LeagueDTO[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    api.getLeagues().then(setLeagues).catch(() => {});
  }, []);

  const currentLeague = initial?.league;
  const leagueOptions =
    currentLeague && !leagues.some((l) => l.id === currentLeague.id)
      ? [...leagues.map((l) => ({ id: l.id, shortName: l.shortName })), { id: currentLeague.id, shortName: `${currentLeague.shortName} (retired)` }]
      : leagues.map((l) => ({ id: l.id, shortName: l.shortName }));

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await onSubmit({ title, description, resolutionCriteria, category, closesAt, leagueId, matchFixture });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form className="form-grid" onSubmit={handleSubmit}>
      <input
        placeholder="Will ... ? (min 10 characters)"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        required
        minLength={10}
        disabled={lockTitleAndDescription}
      />
      <textarea
        placeholder="Description / context"
        rows={3}
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        required
        minLength={10}
        disabled={lockTitleAndDescription}
      />
      <textarea
        placeholder="Resolution criteria — exactly how/when this resolves YES or NO"
        rows={3}
        value={resolutionCriteria}
        onChange={(e) => setResolutionCriteria(e.target.value)}
        required
        minLength={10}
        disabled={lockCriteriaAndClose}
      />
      <input placeholder="Category" value={category} onChange={(e) => setCategory(e.target.value)} required />
      {leagueOptions.length > 0 && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <select value={leagueId ?? ""} onChange={(e) => setLeagueId(e.target.value || null)} aria-label="League" style={{ flex: "0 0 auto" }}>
            <option value="">No league</option>
            {leagueOptions.map((l) => (
              <option key={l.id} value={l.id}>
                {l.shortName}
              </option>
            ))}
          </select>
          <input
            placeholder="Match (optional), e.g. RCB vs MI"
            value={matchFixture}
            onChange={(e) => setMatchFixture(e.target.value)}
            maxLength={80}
            aria-label="Match"
            style={{ flex: "1 1 200px" }}
          />
        </div>
      )}
      <label style={{ fontSize: 13, color: "var(--text-secondary)" }}>
        Closes at
        <input
          type="datetime-local"
          value={closesAt}
          onChange={(e) => setClosesAt(e.target.value)}
          required
          disabled={lockCriteriaAndClose}
          style={{ display: "block", marginTop: 4 }}
        />
      </label>
      {lockCriteriaAndClose && (
        <p className="muted-text" style={{ margin: 0 }}>
          {lockTitleAndDescription ? "The wording, resolution criteria and close date are" : "Resolution criteria and close date are"}{" "}
          locked once a question has votes — changing what people voted on wouldn't be fair to them.
        </p>
      )}
      {error && <div className="error-text">{error}</div>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button className="btn" type="submit" disabled={submitting}>
          {submitting ? submittingLabel : submitLabel}
        </button>
        {onCancel && (
          <button type="button" className="btn btn--ghost" onClick={onCancel} disabled={submitting}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
