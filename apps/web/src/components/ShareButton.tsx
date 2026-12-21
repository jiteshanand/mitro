import { outcomeLabel, type QuestionOutcomes, type QuestionStatus, type Resolution } from "@mitro/shared";
import { getGroupQuestionShareUrl, getShareUrl } from "../lib/apiBase.js";
import { useAuth } from "../lib/AuthContext.js";
import { ShareMenu } from "./ShareMenu.js";

export interface GroupInvite {
  inviteCode: string;
  groupName: string;
}

interface ShareButtonProps {
  questionId: string;
  title: string;
  summary: string;
  /** Set on resolved/withdrawn questions so the share copy reflects the outcome instead of "What's your call?". */
  status?: QuestionStatus;
  resolution?: Resolution | null;
  outcomes?: QuestionOutcomes;
  /** True only when both an evidence sentence and a clickable source URL exist. */
  hasEvidence?: boolean;
  /** Set for private group questions — the shared link also invites the recipient to the group. */
  groupInvite?: GroupInvite | null;
  compact?: boolean;
  pill?: boolean;
  dropUp?: boolean;
}

export function ShareButton({
  questionId,
  title,
  summary,
  status,
  resolution,
  outcomes,
  hasEvidence = false,
  groupInvite,
  compact,
  pill,
  dropUp,
}: ShareButtonProps) {
  const { user } = useAuth();
  if (groupInvite) {
    return (
      <ShareMenu
        url={getGroupQuestionShareUrl(groupInvite.inviteCode, questionId, user?.referralCode)}
        title={title}
        summary={`Join our private group “${groupInvite.groupName}” on Mitro and make your call 👇`}
        questionId={questionId}
        note={`🔒 This link also invites them to ${groupInvite.groupName}.`}
        compact={compact}
        pill={pill}
        dropUp={dropUp}
      />
    );
  }
  const url = getShareUrl(questionId, user?.referralCode);
  const resolvedLabel = status === "RESOLVED" && resolution && outcomes ? outcomeLabel(outcomes, resolution) : null;
  const whatsappText = resolvedLabel
    ? hasEvidence
      ? `Resolved: ${resolvedLabel} — see the crowd result & evidence on Mitro. Call the next one 👇`
      : `Resolved: ${resolvedLabel} — see the crowd result on Mitro. Call the next one 👇`
    : status === "WITHDRAWN"
      ? "Voided on Mitro — see the note & call the next one 👇"
      : "What's your call? Vote on Mitro 👇";
  const effectiveSummary = resolvedLabel && !summary.startsWith("Resolved:") ? `Resolved: ${resolvedLabel} · ${summary}` : summary;
  return (
    <ShareMenu
      url={url}
      title={title}
      summary={effectiveSummary}
      questionId={questionId}
      whatsappText={whatsappText}
      compact={compact}
      pill={pill}
      dropUp={dropUp}
    />
  );
}
