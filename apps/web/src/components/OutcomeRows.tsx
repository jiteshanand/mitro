import type { CSSProperties } from "react";
import { Link } from "react-router-dom";
import { outcomeLabel, type QuestionOutcomes, type VoteDirection } from "@mitro/shared";

interface OutcomeRowsProps {
  outcomes: QuestionOutcomes;
  yesWeightedPct: number;
  /** The viewer's current pick, marked on its row. */
  myDirection?: VoteDirection | null;
  /** Rows become vote buttons. */
  onPick?: (direction: VoteDirection) => void;
  /** Rows link here instead (e.g. to log in). */
  to?: string;
  /** Tint each row up to its share, like a bar chart (photo cards). */
  fill?: boolean;
  /** True when there are zero calls (or split is hidden): hide fake 50/50 bars and show "–". */
  empty?: boolean;
}

/** The gauge's legend: one row per outcome with its full name and share. */
export function OutcomeRows({ outcomes, yesWeightedPct, myDirection, onPick, to, fill, empty = false }: OutcomeRowsProps) {
  const yes = Math.max(0, Math.min(100, yesWeightedPct));
  const ab = outcomes.type === "AB" ? " is-ab" : "";
  const interactive = Boolean(onPick || to);

  return (
    <div className={`outcome-rows${ab}${interactive ? " is-interactive" : ""}${fill ? " is-filled" : ""}`}>
      {(["YES", "NO"] as const).map((d) => {
        const pct = d === "YES" ? yes : 100 - yes;
        const mine = myDirection === d;
        const className = `outcome-row outcome-row--${d.toLowerCase()}${mine ? " is-mine" : ""}`;
        const style = fill ? ({ "--share": empty ? "0%" : `${pct}%` } as CSSProperties) : undefined;
        const body = (
          <>
            <i className="outcome-row__dot" aria-hidden="true" />
            <span className="outcome-row__name">
              {outcomeLabel(outcomes, d)}
              {mine && <span className="outcome-row__mine">✓ Your pick</span>}
            </span>
            <b className="outcome-row__pct">{empty ? "–" : `${pct.toFixed(0)}%`}</b>
          </>
        );
        if (onPick) {
          return (
            <button key={d} type="button" className={className} style={style} onClick={() => onPick(d)}>
              {body}
            </button>
          );
        }
        if (to) {
          return (
            <Link key={d} to={to} className={className} style={style}>
              {body}
            </Link>
          );
        }
        return (
          <div key={d} className={className} style={style}>
            {body}
          </div>
        );
      })}
    </div>
  );
}
