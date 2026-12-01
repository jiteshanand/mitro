import { useEffect, useState } from "react";
import { outcomeLabel, type MyVote, type QuestionOutcomes } from "@predictor/shared";
import { getGroupQuestionShareUrl, getShareUrl, warmShareCard } from "../lib/apiBase.js";
import type { GroupInvite } from "./ShareButton.js";
import { useAuth } from "../lib/AuthContext.js";
import { LinkedInIcon, LinkIcon, WhatsAppIcon, XIcon, shareLinks } from "./ShareIcons.js";

interface AskFriendsPromptProps {
  questionId: string;
  title: string;
  myVote: MyVote;
  outcomes: QuestionOutcomes;
  yesWeightedPct: number;
  totalVotes: number;
  /** Private group question — the link invites the recipient to the group. */
  groupInvite?: GroupInvite | null;
  onDismiss: () => void;
}

/** Shown on a card right after the viewer votes — the moment they've just
 * taken a side is when they're most likely to pull friends in. */
export function AskFriendsPrompt({ questionId, title, myVote, outcomes, yesWeightedPct, totalVotes, groupInvite, onDismiss }: AskFriendsPromptProps) {
  const { user } = useAuth();
  const [copied, setCopied] = useState(false);
  const url = groupInvite
    ? getGroupQuestionShareUrl(groupInvite.inviteCode, questionId, user?.referralCode)
    : getShareUrl(questionId, user?.referralCode);
  useEffect(() => warmShareCard(url), [url]);

  const pick = outcomeLabel(outcomes, myVote.direction);
  const agreePct = Math.round(myVote.direction === "YES" ? yesWeightedPct : 100 - yesWeightedPct);
  const first = totalVotes <= 1;
  const minority = !first && agreePct < 50;
  const subline = first
    ? "You're the first to call it. Get your friends in."
    : minority
      ? `Only ${agreePct}% agree with you. Can your friends back you up?`
      : `${agreePct}% agree with you. What would your friends say?`;
  const crowdLine = first ? "I'm the first to call it on Mitro" : minority ? `Only ${agreePct}% on Mitro agree with me` : `${agreePct}% on Mitro agree`;
  const callout = groupInvite
    ? `Join our group “${groupInvite.groupName}” on Mitro and make your call 👇`
    : `${crowdLine}. What's your call? 👇`;
  const message = `I said ${pick} (${myVote.confidence}% sure) 🤔\n“${title}”\n${callout}`;
  const links = shareLinks(url, message, `I said ${pick} (${myVote.confidence}% sure) 🤔\n${callout}`);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="ask-friends" onClick={(e) => e.stopPropagation()}>
      <button type="button" className="ask-friends__dismiss" onClick={onDismiss} aria-label="Dismiss">
        ×
      </button>
      <div className="ask-friends__headline">
        ✅ Locked in: {pick} · {myVote.confidence}%
      </div>
      <div className="ask-friends__sub">{subline}</div>
      <div className="ask-friends__channels">
        <a className="ask-friends__whatsapp" href={links.whatsapp} target="_blank" rel="noreferrer">
          <span className="ask-friends__whatsapp-icon">
            <WhatsAppIcon />
          </span>
          WhatsApp
        </a>
        <a className="share-channel share-channel--x share-channel--btn" href={links.x} target="_blank" rel="noreferrer" aria-label="Share on X" title="Share on X">
          <XIcon />
        </a>
        <a
          className="share-channel share-channel--linkedin share-channel--btn"
          href={links.linkedin}
          target="_blank"
          rel="noreferrer"
          aria-label="Share on LinkedIn"
          title="Share on LinkedIn"
        >
          <LinkedInIcon />
        </a>
        <button type="button" className="share-channel share-channel--link share-channel--btn" onClick={handleCopy} aria-label="Copy link" title="Copy link">
          <LinkIcon />
        </button>
        {copied && <span className="ask-friends__copied">Link copied!</span>}
      </div>
      {groupInvite && <div className="ask-friends__note">🔒 The link also invites them to {groupInvite.groupName}.</div>}
    </div>
  );
}
