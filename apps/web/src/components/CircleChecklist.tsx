import { useState } from "react";
import { Link } from "react-router-dom";
import type { GroupDetailDTO, QuestionSummaryDTO } from "@mitro/shared";

interface CircleChecklistProps {
  group: GroupDetailDTO;
  questions: QuestionSummaryDTO[];
  onInvite: () => void;
}

const DISMISS_KEY = (id: string) => `mitro.circleChecklistDismissed.${id}`;
export const REVEAL_KEY = (id: string) => `mitro.circleReveal.${id}`;

/** First-run setup checklist for a new circle: invite 3 friends, add first question, set weekly reveal. */
export function CircleChecklist({ group, questions, onInvite }: CircleChecklistProps) {
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(DISMISS_KEY(group.id)) === "1";
    } catch {
      return false;
    }
  });
  const [revealSet, setRevealSet] = useState(() => {
    try {
      return (
        localStorage.getItem(REVEAL_KEY(group.id)) === "1" ||
        questions.some((q) => q.revealVotesAtClose || q.hiddenVotes)
      );
    } catch {
      return questions.some((q) => q.revealVotesAtClose || q.hiddenVotes);
    }
  });

  const invitedFriends = Math.max(0, group.memberCount - 1);
  const stepInviteDone = invitedFriends >= 3;
  const stepQuestionDone = questions.length >= 1;
  const stepRevealDone = revealSet || questions.some((q) => q.revealVotesAtClose || q.hiddenVotes);
  const doneCount = [stepInviteDone, stepQuestionDone, stepRevealDone].filter(Boolean).length;

  if (dismissed || doneCount === 3) return null;

  const confirmWeeklyReveal = () => {
    try {
      localStorage.setItem(REVEAL_KEY(group.id), "1");
    } catch {
      // Ignore storage errors.
    }
    setRevealSet(true);
  };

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
          <span className="ccheck__kicker">First-run checklist · {doneCount}/3 done</span>
          <h2>Get {group.name} rolling in 2 minutes</h2>
        </div>
        <button type="button" className="ccheck__dismiss" onClick={dismiss} aria-label="Dismiss checklist">
          ×
        </button>
      </div>

      <ol className="ccheck__list">
        <li className={stepInviteDone ? "is-done" : ""}>
          <span className="ccheck__mark" aria-hidden="true">
            {stepInviteDone ? "✓" : "1"}
          </span>
          <div className="ccheck__copy">
            <strong>Invite 3 friends ({Math.min(invitedFriends, 3)}/3 joined)</strong>
            <span>Drop your invite card in the WhatsApp group so everyone jumps in together.</span>
          </div>
          {!stepInviteDone && (
            <button type="button" className="btn btn--whatsapp ccheck__btn" onClick={onInvite}>
              Invite on WhatsApp
            </button>
          )}
        </li>

        <li className={stepQuestionDone ? "is-done" : ""}>
          <span className="ccheck__mark" aria-hidden="true">
            {stepQuestionDone ? "✓" : "2"}
          </span>
          <div className="ccheck__copy">
            <strong>Add your first question</strong>
            <span>Give friends a live call waiting the second they join.</span>
          </div>
          {!stepQuestionDone && (
            <Link to={`/new?groupId=${group.id}`} className="btn btn--ghost ccheck__btn">
              + Add question
            </Link>
          )}
        </li>

        <li className={stepRevealDone ? "is-done" : ""}>
          <span className="ccheck__mark" aria-hidden="true">
            {stepRevealDone ? "✓" : "3"}
          </span>
          <div className="ccheck__copy">
            <strong>Set weekly reveal</strong>
            <span>Keep votes hidden until close and crown a champion every Sunday night IST.</span>
          </div>
          {!stepRevealDone && (
            <button type="button" className="btn btn--ghost ccheck__btn" onClick={confirmWeeklyReveal}>
              Enable Sunday reveal
            </button>
          )}
        </li>
      </ol>
    </section>
  );
}
