import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { QuestionSummaryDTO } from "@predictor/shared";
import { api } from "../lib/api.js";
import { photoFallback, questionPhotoUrl } from "../lib/apiBase.js";
import { iconForCategory } from "../lib/categoryColors.js";
import { closesInLabel } from "../lib/time.js";
import { ConsensusGauge } from "./ConsensusGauge.js";

const COUNT = 3;

/** Other open questions in the same category, most active first. */
export function RelatedQuestions({ questionId, category }: { questionId: string; category: string }) {
  const [rows, setRows] = useState<QuestionSummaryDTO[]>([]);

  useEffect(() => {
    api
      .listQuestions({ status: "OPEN", sort: "active", category })
      .then((all) => setRows(all.filter((q) => q.id !== questionId).slice(0, COUNT)))
      .catch(() => setRows([]));
  }, [questionId, category]);

  if (rows.length === 0) return null;

  return (
    <section className="related">
      <div className="section-head">
        <h2>More in {category}</h2>
        <Link to="/questions" className="see-all">
          See all →
        </Link>
      </div>
      <div className="related__grid">
        {rows.map((q) => (
          <Link key={q.id} to={`/questions/${q.id}`} className="related-card">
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
                {q.aggregate.totalVotes} prediction{q.aggregate.totalVotes === 1 ? "" : "s"} · {closesInLabel(q.closesAt)}
              </div>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
