import { getShareUrl } from "../lib/apiBase.js";
import { useAuth } from "../lib/AuthContext.js";
import { ShareMenu } from "./ShareMenu.js";

interface ShareButtonProps {
  questionId: string;
  title: string;
  summary: string;
  compact?: boolean;
}

export function ShareButton({ questionId, title, summary, compact }: ShareButtonProps) {
  const { user } = useAuth();
  const url = getShareUrl(questionId, user?.referralCode);
  return <ShareMenu url={url} title={title} summary={summary} compact={compact} />;
}
