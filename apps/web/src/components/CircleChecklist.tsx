import { useState } from "react";
import { Link } from "react-router-dom";
import type { CircleChallengeDTO, GroupDetailDTO, QuestionSummaryDTO } from "@mitro/shared";

interface CircleChecklistProps {
  group: GroupDetailDTO;
  questions: QuestionSummaryDTO[];
  challenge: CircleChallengeDTO | null;
  standingsViewed: boolean;
  onInvite: () => void;
  onViewStandings: () => void;
}

const DISMISS_KEY = (id: string) => `mitro.circleChecklistDismissed.${id}`;
export const REVEAL_KEY = (id: string) => `mitro.circleReveal.${id}`;
export const STANDINGS_VIEWED_KEY = (id: string) => `mitro.circleStandingsViewed.${id}`;

/** First-run setup checklist derived strictly from real circle state:
 * 1. Circle created
 * 2. First question added
 * 3. 3+ members joined
 * 4. First result or weekly standings viewed
 * Completed steps show ticked; the first incomplete step is highlighted as the primary CTA. */
export function CircleChecklist({
  group,
  questions,
  challenge,
  standingsViewed,
  onInvite,
  onViewStandings,
}: CircleChecklistProps) {
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(DISMISS_KEY(group.id)) === "1";
    } catch {
      return false;
    }
  });

  const stepCreatedDone = true;
  const stepQuestionDone = questions.length >= 1;
  const stepMembersDone = group.memberCount >= 3;
  const stepResultOrStandingsDone =
    standingsViewed ||
    questions.some((q) => q.status === "RESOLVED") ||
    (challenge?.standings.length ?? 0) > 0;

  const steps = [
    { id: "created", done: stepCreatedDone },
    { id: "question", done: stepQuestionDone },
    { id: "members", done: stepMembersDone },
    { id: "standings", done: stepResultOrStandingsDone },
  ] as const;

  const doneCount = steps.filter((s) => s.done).length;
  const nextStepId = steps.find((s) => !s.done)?.id ?? null;

  if (dismissed || doneCount === steps.length) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY(group.id), "1");
    } catch {
      // Ignore storage errors.
    }
    setDismissed(true);
  };

  return (
    <section className="card ccheck" aria-label="Circle setup checklist">
      <div className="ccheck__head">
        <div>
          <span className="ccheck__kicker">
            First-run checklist · {doneCount}/{steps.length} done
          </span>
          <h2>Get {group.name} rolling in 2 minutes</h2>
        </div>
        <button type="button" className="ccheck__dismiss" onClick={dismiss} aria-label="Dismiss checklist">
          ×
        </button>
      </div>

      <ol className="ccheck__list">
        <li className="is-done">
          <span className="ccheck__mark" aria-hidden="true">
            ✓
          </span>
          <div className="ccheck__copy">
            <strong>Circle created</strong>
            <span>{group.name} is live and private to your crew.</span>
          </div>
        </li>

        <li className={stepQuestionDone ? "is-done" : nextStepId === "question" ? "is-next" : ""}>
          <span className="ccheck__mark" aria-hidden="true">
            {stepQuestionDone ? "✓" : "2"}
          </span>
          <div className="ccheck__copy">
            <strong>First question added {stepQuestionDone ? `(${questions.length} live)` : ""}</strong>
            <span>Give friends a live call waiting the second they join.</span>
          </div>
          {!stepQuestionDone && (
            <Link
              to={`/new?groupId=${group.id}`}
              className={`btn ${nextStepId === "question" ? "" : "btn--ghost"} ccheck__btn`}
            >
              + Add first question
            </Link>
          )}
        </li>

        <li className={stepMembersDone ? "is-done" : nextStepId === "members" ? "is-next" : ""}>
          <span className="ccheck__mark" aria-hidden="true">
            {stepMembersDone ? "✓" : "3"}
          </span>
          <div className="ccheck__copy">
            <strong>3+ members joined ({Math.min(group.memberCount, 3)}/3 in)</strong>
            <span>Drop your invite card in WhatsApp so everyone jumps in together.</span>
          </div>
          {!stepMembersDone && (
            <button
              type="button"
              className={`btn ${nextStepId === "members" ? "btn--whatsapp" : "btn--ghost"} ccheck__btn`}
              onClick={onInvite}
            >
              Invite on WhatsApp
            </button>
          )}
        </li>

        <li className={stepResultOrStandingsDone ? "is-done" : nextStepId === "standings" ? "is-next" : ""}>
          <span className="ccheck__mark" aria-hidden="true">
            {stepResultOrStandingsDone ? "✓" : "4"}
          </span>
          <div className="ccheck__copy">
            <strong>First result or weekly standings viewed</strong>
            <span>Check the Sunday IST standings board once calls settle.</span>
          </div>
          {!stepResultOrStandingsDone && (
            <button
              type="button"
              className={`btn ${nextStepId === "standings" ? "" : "btn--ghost"} ccheck__btn`}
              onClick={onViewStandings}
            >
              View standings
            </button>
          )}
        </li>
      </ol>
    </section>
  );
}
