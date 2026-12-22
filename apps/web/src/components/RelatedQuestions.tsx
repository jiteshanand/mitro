import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { QuestionSummaryDTO } from "@mitro/shared";
import { api } from "../lib/api.js";
import { photoFallback, questionPhotoUrl } from "../lib/apiBase.js";
import { iconForCategory } from "../lib/categoryColors.js";
import { closesInLabel } from "../lib/time.js";
import { trackEvent } from "../lib/analytics.js";
import { ConsensusGauge } from "./ConsensusGauge.js";

const COUNT = 3;

/** Other open questions in the same category (falling back to any open questions), most active first. */
export function RelatedQuestions({
  questionId,
  category,
  isResult = false,
}: {
  questionId: string;
  category: string;
  isResult?: boolean;
}) {
  const [rows, setRows] = useState<QuestionSummaryDTO[]>([]);

  useEffect(() => {
    let active = true;
    api
      .listQuestions({ status: "OPEN", sort: "active", category })
      .then(async (sameCat) => {
        const picked = sameCat.filter((q) => q.id !== questionId).slice(0, COUNT);
        if (picked.length > 0 || !isResult) {
          if (active) setRows(picked);
          return;
        }
        // On a resolved result page, always show open questions to call next even if this category is quiet.
        const anyOpen = await api.listQuestions({ status: "OPEN", sort: "active" });
        if (active) setRows(anyOpen.filter((q) => q.id !== questionId).slice(0, COUNT));
      })
      .catch(() => {
        if (active) setRows([]);
      });
    return () => {
      active = false;
    };
  }, [questionId, category, isResult]);

  if (rows.length === 0) return null;

  return (
    <section className="related">
      <div className="section-head">
        <h2>{isResult ? "Call the next one" : `More in ${category}`}</h2>
        <Link
          to="/questions"
          className="see-all"
          onClick={() => {
            if (isResult) trackEvent("next_call_after_result", { questionId, meta: { target: "all_questions" } });
          }}
        >
          See all →
        </Link>
      </div>
      <div className="related__grid">
        {rows.map((q) => (
          <Link
            key={q.id}
            to={`/questions/${q.id}`}
            className="related-card"
            onClick={() => {
              if (isResult) trackEvent("next_call_after_result", { questionId: q.id, meta: { fromQuestionId: questionId } });
            }}
          >
            <div className="related-card__img">
              <img src={questionPhotoUrl(q)} alt="" loading="lazy" onError={photoFallback(q.category)} />
              <span className="glass-chip">
                <span aria-hidden="true">{iconForCategory(q.category)}</span> {q.category}
              </span>
            </div>
            <div className="related-card__body">
              <h3>{q.title}</h3>
              <ConsensusGauge yesWeightedPct={q.aggregate.yesWeightedPct} outcomes={q} totalVotes={q.aggregate.totalVotes} sentenceOnly />
              <div className="related-card__meta">
                {q.aggregate.totalVotes} call{q.aggregate.totalVotes === 1 ? "" : "s"} · {closesInLabel(q.closesAt)}
              </div>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
