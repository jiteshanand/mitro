import { useEffect, useRef, useState, type ReactNode } from "react";
import type { AiCheckDTO, AiCheckField, AiDraftInput } from "@predictor/shared";
import { api } from "../lib/api.js";

/** Runs one AI request at a time and keeps its result/error. */
function useAiCall<T>() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<T | null>(null);
  const run = async (call: () => Promise<T>) => {
    setLoading(true);
    setError(null);
    try {
      setResult(await call());
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI help failed. Please try again.");
    } finally {
      setLoading(false);
    }
  };
  return { loading, error, result, run, clear: () => setResult(null) };
}

export function AiButton({
  onClick,
  loading,
  disabled,
  small,
  children,
}: {
  onClick: () => void;
  loading: boolean;
  disabled?: boolean;
  small?: boolean;
  children: ReactNode;
}) {
  return (
    <button type="button" className={`ai-btn${small ? " ai-btn--sm" : ""}`} onClick={onClick} disabled={loading || disabled}>
      <span aria-hidden="true">✨</span> {loading ? "Thinking…" : children}
    </button>
  );
}

/** Marks a field the AI rewrote; Undo puts the asker's own text back. */
export function AiEditedTag({ onUndo }: { onUndo: () => void }) {
  return (
    <span className="ai-tag">
      ✨ AI edited ·{" "}
      <button type="button" className="ask-link" onClick={onUndo}>
        Undo
      </button>
    </span>
  );
}

const FIELD_NAMES: Record<AiCheckField, string> = {
  title: "Question",
  description: "Description",
  options: "Options",
  resolutionCriteria: "Resolution criteria",
  closesAt: "Closing time",
  category: "Category",
};

/** Preview step: runs once automatically; never blocks publishing. */
export function AiCheckBox({
  buildDraft,
  onEdit,
}: {
  buildDraft: () => AiDraftInput;
  onEdit: (field: AiCheckField) => void;
}) {
  const ai = useAiCall<AiCheckDTO>();
  const started = useRef(false);
  const check = () => ai.run(() => api.aiCheckQuestion(buildDraft()));

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void check();
    // Once per visit to the preview step.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const issues = ai.result?.issues ?? [];
  return (
    <div className="ai-box ai-check">
      <div className="ai-box__head">
        <div>
          <strong>✨ AI check</strong>
          <small>
            {ai.loading
              ? "Reading your question for anything that could cause disputes…"
              : ai.result
                ? issues.length === 0
                  ? "Looks clear and checkable. Nice."
                  : "A few things to consider. You can still publish as is."
                : "Checks for vague wording, unclear outcomes and timing problems."}
          </small>
        </div>
        {!ai.loading && ai.result && (
          <button type="button" className="ask-link" onClick={check}>
            Re-check
          </button>
        )}
      </div>
      {ai.error && <small className="error-text">{ai.error}</small>}
      {issues.length > 0 && (
        <ul className="ai-issues">
          {issues.map((i, n) => (
            <li key={n} className={`ai-issue ai-issue--${i.severity}`}>
              <span className="ai-issue__icon" aria-hidden="true">
                {i.severity === "warning" ? "⚠️" : "💡"}
              </span>
              <span className="ai-issue__body">
                <b>{FIELD_NAMES[i.field]}</b> {i.message}
              </span>
              <button type="button" className="ask-link" onClick={() => onEdit(i.field)}>
                Edit
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
