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
  /** Set for private group questions — the shared link also invites the recipient to the group. */
  groupInvite?: GroupInvite | null;
  compact?: boolean;
  pill?: boolean;
  dropUp?: boolean;
}

export function ShareButton({ questionId, title, summary, groupInvite, compact, pill, dropUp }: ShareButtonProps) {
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
  return (
    <ShareMenu
      url={url}
      title={title}
      summary={summary}
      questionId={questionId}
      whatsappText="What's your call? Vote on Mitro 👇"
      compact={compact}
      pill={pill}
      dropUp={dropUp}
    />
  );
}
