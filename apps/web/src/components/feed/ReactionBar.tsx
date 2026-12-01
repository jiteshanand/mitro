import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { QuestionSummaryDTO, ReactionKey } from "@predictor/shared";
import { api } from "../../lib/api.js";

export const REACTIONS: { key: ReactionKey; emoji: string; label: string }[] = [
  { key: "fire", emoji: "🔥", label: "Hot debate" },
  { key: "target", emoji: "🎯", label: "Spot on" },
  { key: "popcorn", emoji: "🍿", label: "Watching this" },
];

interface ReactionBarProps {
  question: QuestionSummaryDTO;
  loggedIn: boolean;
  onChange: (patch: Pick<QuestionSummaryDTO, "reactions" | "myReactions">) => void;
  /** How many of the three reactions to show (cards show two). */
  count?: number;
  dark?: boolean;
}

/** Emoji reactions that toggle per viewer, updated optimistically. */
export function ReactionBar({ question: q, loggedIn, onChange, count = 3, dark }: ReactionBarProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const [busy, setBusy] = useState<ReactionKey | null>(null);

  const toggle = async (kind: ReactionKey) => {
    if (!loggedIn) {
      navigate("/login", { state: { from: location } });
      return;
    }
    if (busy) return;
    const had = q.myReactions.includes(kind);
    const before = { reactions: q.reactions, myReactions: q.myReactions };
    onChange({
      reactions: { ...q.reactions, [kind]: Math.max(0, q.reactions[kind] + (had ? -1 : 1)) },
      myReactions: had ? q.myReactions.filter((k) => k !== kind) : [...q.myReactions, kind],
    });
    setBusy(kind);
    try {
      onChange(await api.toggleReaction(q.id, kind));
    } catch {
      onChange(before);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className={`reactions${dark ? " is-dark" : ""}`}>
      {REACTIONS.slice(0, count).map((r) => {
        const on = q.myReactions.includes(r.key);
        return (
          <button
            key={r.key}
            type="button"
            className={`reaction${on ? " is-on" : ""}`}
            aria-pressed={on}
            aria-label={`${r.label} (${q.reactions[r.key]})`}
            title={r.label}
            onClick={() => toggle(r.key)}
          >
            <span aria-hidden="true">{r.emoji}</span>
            <span className="num">{q.reactions[r.key]}</span>
          </button>
        );
      })}
    </div>
  );
}
