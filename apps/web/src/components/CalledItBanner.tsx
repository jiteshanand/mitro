import { outcomeLabel, type MyVote, type QuestionOutcomes, type Resolution } from "@predictor/shared";
import { useEffect } from "react";
import { warmShareCard } from "../lib/apiBase.js";
import { usePredictionShare } from "../lib/usePredictionShareUrl.js";
import { ShareMenu } from "./ShareMenu.js";
import { whatsappShareUrl } from "./ShareIcons.js";

interface CalledItBannerProps {
  questionId: string;
  title: string;
  myVote: MyVote;
  outcomes: QuestionOutcomes;
  resolution: Resolution;
  outcome: { correctCount: number; totalCount: number } | null;
  /** Forecast points the viewer earned (negative for a miss). */
  points: number | null;
  /** Private group questions have no public share card — they share a plain
   * link instead, which only the group's members can open. */
  shareable: boolean;
}

/** The resolution moment is the most shareable one in the app — the viewer
 * gets their result, score, and hot take back as a card they can post. A
 * correct call gets the celebration and a one-tap WhatsApp brag; a wrong one
 * stays low-key but can still be shared (owning a bad take is half the fun). */
export function CalledItBanner({ questionId, title, myVote, outcomes, resolution, outcome, points, shareable }: CalledItBannerProps) {
  const share = usePredictionShare(questionId);
  const correct = myVote.direction === resolution;
  const pick = outcomeLabel(outcomes, myVote.direction);
  const pctRight = outcome && outcome.totalCount > 0 ? Math.round((100 * outcome.correctCount) / outcome.totalCount) : null;
  const beatTheCrowd = correct && pctRight !== null && pctRight < 50;
  const crowdLine = pctRight === null ? null : `${beatTheCrowd ? "Only " : ""}${pctRight}% of predictors got this right.`;
  const pointsLabel = points === null ? null : `${points >= 0 ? "+" : ""}${points} pts`;

  const message = correct
    ? `🎯 I called it on Mitro! I predicted ${pick} at ${myVote.confidence}%${
        beatTheCrowd ? ` — only ${pctRight}% got it right` : ""
      }${pointsLabel ? `. ${pointsLabel}` : ""}.`
    : `I predicted ${pick} at ${myVote.confidence}% on Mitro and got it wrong${
        pointsLabel ? ` (${pointsLabel})` : ""
      }. Can you do better?`;
  const shareText = myVote.hotTake ? `${message}\nMy hot take: “${myVote.hotTake}”` : message;
  const linkToShare = shareable ? share?.url : `${window.location.origin}/questions/${questionId}`;
  useEffect(() => warmShareCard(share?.url), [share?.url]);
  // A shareable link previews with the question; the plain fallback link doesn't, so it names it.
  const whatsappUrl = linkToShare ? whatsappShareUrl(linkToShare, shareable ? shareText : `${shareText}\n"${title}"`) : null;

  return (
    <div className={`card called-it ${correct ? "called-it--win" : "called-it--miss"}`}>
      <div className="called-it__top">
        <div>
          {correct ? <div className="called-it__headline">🎯 You called it!</div> : <strong>Not this time</strong>}
          <p>
            You said <strong>{pick}</strong> at {myVote.confidence}% and it resolved {outcomeLabel(outcomes, resolution)}.
            {crowdLine ? ` ${crowdLine}` : ""}
          </p>
        </div>
        {points !== null && (
          <div className="called-it__score" title="Forecast points: confidence, multiplied for beating the crowd, plus hot-take receipts">
            <span className="called-it__score-value num">
              {points >= 0 ? "+" : ""}
              {points}
            </span>
            <span className="called-it__score-label">points</span>
          </div>
        )}
      </div>

      {myVote.hotTake && (
        <blockquote className="called-it__hot-take">
          <span className="called-it__hot-take-label">🔥 Your hot take</span>“{myVote.hotTake}”
        </blockquote>
      )}

      {shareable && share && (
        <a href={share.imageUrl} target="_blank" rel="noreferrer" className="called-it__card-preview">
          <img src={share.imageUrl} alt="Your shareable prediction card" loading="lazy" />
        </a>
      )}

      {whatsappUrl && (
        <div className="called-it__actions">
          <a
            className={correct ? "btn called-it__whatsapp" : "btn btn--ghost"}
            href={whatsappUrl}
            target="_blank"
            rel="noreferrer"
          >
            {shareable
              ? correct
                ? "Share on WhatsApp"
                : "Share my card anyway"
              : correct
                ? "Brag in the group chat"
                : "Own it in the group chat"}
          </a>
          {shareable && share && <ShareMenu url={share.url} title={title} summary={shareText} label="More ways to share" />}
        </div>
      )}
    </div>
  );
}
