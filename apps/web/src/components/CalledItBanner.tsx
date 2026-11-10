import type { MyVote, Resolution } from "@predictor/shared";
import { usePredictionShareUrl } from "../lib/usePredictionShareUrl.js";
import { ShareMenu } from "./ShareMenu.js";

interface CalledItBannerProps {
  questionId: string;
  title: string;
  myVote: MyVote;
  resolution: Resolution;
  outcome: { correctCount: number; totalCount: number } | null;
  /** Private group questions have no public share card — they share a plain
   * link instead, which only the group's members can open. */
  shareable: boolean;
}

/** The resolution moment is the most shareable one in the app — a correct
 * call gets a celebration and a one-tap WhatsApp brag; a wrong one gets a
 * light-touch note instead of nothing. */
export function CalledItBanner({ questionId, title, myVote, resolution, outcome, shareable }: CalledItBannerProps) {
  const shareUrl = usePredictionShareUrl(questionId);
  const correct = myVote.direction === resolution;
  const pctRight = outcome && outcome.totalCount > 0 ? Math.round((100 * outcome.correctCount) / outcome.totalCount) : null;
  const crowdLine =
    pctRight === null ? null : correct ? `Only ${pctRight}% of predictors got this right.` : `${pctRight}% of predictors got this right.`;

  if (!correct) {
    return (
      <div className="card called-it called-it--miss">
        <strong>Not this time</strong>
        <p>
          You said {myVote.direction} at {myVote.confidence}% and it resolved {resolution}.{crowdLine ? ` ${crowdLine}` : ""}
        </p>
      </div>
    );
  }

  const brag = `🎯 I called it on Mitro! I predicted ${myVote.direction} at ${myVote.confidence}%${
    pctRight !== null ? ` — only ${pctRight}% got it right` : ""
  }.`;
  const linkToShare = shareable ? shareUrl : `${window.location.origin}/questions/${questionId}`;
  const whatsappUrl = linkToShare ? `https://wa.me/?text=${encodeURIComponent(`${brag}\n"${title}"\n${linkToShare}`)}` : null;

  return (
    <div className="card called-it called-it--win">
      <div className="called-it__headline">🎯 You called it!</div>
      <p>
        You said <strong>{myVote.direction}</strong> at {myVote.confidence}% and it resolved {resolution}.
        {crowdLine ? ` ${crowdLine}` : ""}
      </p>
      {whatsappUrl && (
        <div className="called-it__actions">
          <a className="btn called-it__whatsapp" href={whatsappUrl} target="_blank" rel="noreferrer">
            {shareable ? "Share on WhatsApp" : "Brag in the group chat"}
          </a>
          {shareable && shareUrl && <ShareMenu url={shareUrl} title={title} summary={brag} label="More ways to share" />}
        </div>
      )}
    </div>
  );
}
