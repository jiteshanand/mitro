import { outcomeLabel, type MyVote, type QuestionOutcomes, type Resolution } from "@mitro/shared";
import { useEffect, useRef } from "react";
import { warmShareCard } from "../lib/apiBase.js";
import { usePredictionShare } from "../lib/usePredictionShareUrl.js";
import { trackEvent } from "../lib/analytics.js";
import { ShareMenu } from "./ShareMenu.js";
import { whatsappShareUrl } from "./ShareIcons.js";

interface CalledItBannerProps {
  questionId: string;
  title: string;
  status: "RESOLVED" | "WITHDRAWN" | "DISPUTED";
  myVote: MyVote;
  outcomes: QuestionOutcomes;
  resolution: Resolution | null;
  crowdSummary?: string;
  outcome: { correctCount: number; totalCount: number } | null;
  /** Forecast points the viewer earned (negative for a miss). */
  points: number | null;
  /** True when this question was a live flash room (shows separate +25% flash bonus + live brag copy). */
  isFlash?: boolean;
  /** Private group questions have no public share card — they share a plain
   * link instead, which only the group's members can open. */
  shareable: boolean;
}

/** The resolution moment is the most shareable one in the app — the viewer
 * gets their result, score, crowd contrast, and hot take back as a card they
 * can post. Voided and disputed calls show neutral status with zero brag copy. */
export function CalledItBanner({
  questionId,
  title,
  status,
  myVote,
  outcomes,
  resolution,
  crowdSummary,
  outcome,
  points,
  isFlash = false,
  shareable,
}: CalledItBannerProps) {
  const share = usePredictionShare(questionId);
  const trackedReveal = useRef(false);

  useEffect(() => {
    if (trackedReveal.current) return;
    trackedReveal.current = true;
    trackEvent("reveal_open", { questionId, meta: { status } });
  }, [questionId, status]);

  useEffect(() => {
    if (status === "RESOLVED") warmShareCard(share?.url);
  }, [status, share?.url]);

  const pick = outcomeLabel(outcomes, myVote.direction);

  if (status === "WITHDRAWN") {
    return (
      <div className="card called-it called-it--neutral">
        <div className="called-it__top">
          <div>
            <strong>Question voided · points returned</strong>
            <p>
              You predicted <strong>{pick}</strong> at {myVote.confidence}%. This question was voided, so no points were
              gained or lost.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (status === "DISPUTED" || !resolution) {
    return (
      <div className="card called-it called-it--neutral">
        <div className="called-it__top">
          <div>
            <strong>Result under dispute</strong>
            <p>
              You predicted <strong>{pick}</strong> at {myVote.confidence}%. A moderator is reviewing this resolution —
              final points will settle once the review closes.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const correct = myVote.direction === resolution;
  const resolvedLabel = outcomeLabel(outcomes, resolution);
  const pctRight = outcome && outcome.totalCount > 0 ? Math.round((100 * outcome.correctCount) / outcome.totalCount) : null;
  const beatTheCrowd = correct && pctRight !== null && pctRight < 50;
  const crowdLine = pctRight === null ? null : `${beatTheCrowd ? "Only " : ""}${pctRight}% of predictors got this right.`;
  const pointsLabel = points === null ? null : `${points >= 0 ? "+" : ""}${points} pts`;

  const flashBonusPts = isFlash && correct && points !== null && points > 0 ? Math.round(points - points / 1.25) : 0;
  const contrast = crowdSummary ? `Crowd said ${crowdSummary}, result: ${resolvedLabel}.` : `Result: ${resolvedLabel}.`;
  const message = correct
    ? isFlash
      ? `⚡ I called it live on Mitro! ${contrast}${pointsLabel ? ` (${pointsLabel}, incl. 1.25× flash bonus)` : ""} Think you can call the next flash?`
      : `🎯 I called it on Mitro. ${contrast}${pointsLabel ? ` (${pointsLabel})` : ""} Think you can call better?`
    : `I got this wrong on Mitro. ${contrast}${pointsLabel ? ` (${pointsLabel})` : ""} Crowd knew better. Call the next one:`;
  const shareText = myVote.hotTake ? `${message}\nMy hot take: “${myVote.hotTake}”` : message;
  const linkToShare = shareable ? share?.url : `${window.location.origin}/questions/${questionId}`;
  const whatsappUrl = linkToShare ? whatsappShareUrl(linkToShare, shareable ? shareText : `${shareText}\n"${title}"`) : null;

  return (
    <div className={`card called-it ${correct ? "called-it--win" : "called-it--miss"}`}>
      <div className="called-it__top">
        <div>
          {correct ? <div className="called-it__headline">🎯 You called it!</div> : <strong>Not this time</strong>}
          <p>
            You said <strong>{pick}</strong> at {myVote.confidence}% and it resolved {resolvedLabel}.
            {crowdLine ? ` ${crowdLine}` : ""}
          </p>
        </div>
        {points !== null && (
          <div className="called-it__score" title="Forecast points: confidence, multiplied for beating the crowd, plus hot-take receipts and 1.25× flash bonus">
            <span className="called-it__score-value num">
              {points >= 0 ? "+" : ""}
              {points}
            </span>
            <span className="called-it__score-label">points</span>
            {flashBonusPts > 0 && (
              <span className="called-it__flash-bonus">⚡ +{flashBonusPts} flash bonus (1.25×)</span>
            )}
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
            onClick={() => trackEvent("share_click", { questionId, meta: { channel: "whatsapp", kind: "personal_reveal" } })}
          >
            {shareable
              ? correct
                ? "Share on WhatsApp"
                : "Share my card anyway"
              : correct
                ? "Brag in the group chat"
                : "Own it in the group chat"}
          </a>
          {shareable && share && (
            <ShareMenu url={share.url} title={title} summary={shareText} questionId={questionId} label="More ways to share" />
          )}
        </div>
      )}
    </div>
  );
}
