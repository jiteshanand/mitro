import { useState } from "react";
import { api } from "../lib/api.js";
import { useAuth } from "../lib/AuthContext.js";
import { trackEvent } from "../lib/analytics.js";
import { getChallengeShareUrl } from "../lib/apiBase.js";
import { ShareMenu } from "./ShareMenu.js";
import { outcomeLabel, type QuestionOutcomes } from "@mitro/shared";

interface ChallengeButtonProps {
  questionId: string;
  title: string;
  myVote: { direction: "YES" | "NO"; confidence: number } | null;
  outcomes: QuestionOutcomes;
}

/** Only shows once the user has voted — a challenge needs the challenger's
 * own prediction to frame "do you agree with me?" around. */
export function ChallengeButton({ questionId, title, myVote, outcomes }: ChallengeButtonProps) {
  const { user } = useAuth();
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  if (!user || !myVote) return null;

  const handleClick = async () => {
    if (inviteCode) return;
    setCreating(true);
    setError(null);
    try {
      const challenge = await api.createChallenge(questionId);
      setInviteCode(challenge.inviteCode);
      trackEvent("invite_sent", { questionId, meta: { kind: "challenge" } });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't create a challenge link");
    } finally {
      setCreating(false);
    }
  };

  if (inviteCode) {
    const url = getChallengeShareUrl(inviteCode, user.referralCode);
    const summary = `I think ${outcomeLabel(outcomes, myVote.direction)} at ${myVote.confidence}% — do you agree?`;
    return <ShareMenu url={url} title={title} summary={summary} label="Share challenge" />;
  }

  return (
    <div>
      <button className="btn" onClick={handleClick} disabled={creating}>
        {creating ? "Creating…" : "⚔️ Challenge a friend"}
      </button>
      {error && <p className="error-text">{error}</p>}
    </div>
  );
}
