import type { QuestionStatus } from "@mitro/shared";

export interface PublicLifecycleState {
  label: string;
  tone: "open" | "closing" | "resolving" | "overdue" | "resolved" | "void";
  hint: string;
}

/** Canonical public lifecycle state & expected resolution window copy (aggregates only). */
export function getPublicLifecycleState(status: QuestionStatus, closesAtIso: string): PublicLifecycleState {
  const now = Date.now();
  const closesMs = new Date(closesAtIso).getTime();
  const msUntilClose = closesMs - now;
  const hoursPastClose = (now - closesMs) / 3_600_000;

  if (status === "VOID") {
    return {
      label: "Void",
      tone: "void",
      hint: "Voided — no points awarded or deducted.",
    };
  }
  if (status === "RESOLVED") {
    return {
      label: "Resolved",
      tone: "resolved",
      hint: "Outcome verified with official evidence.",
    };
  }
  if (status === "DISPUTED") {
    return {
      label: "Disputed · under review",
      tone: "overdue",
      hint: "Outcome is under moderator review; points update if the ruling changes.",
    };
  }
  if (status === "CLOSED" || (status === "OPEN" && msUntilClose <= 0)) {
    if (hoursPastClose >= 24) {
      return {
        label: "Overdue · resolving",
        tone: "overdue",
        hint: "Resolution is taking longer than expected — moderator verification is in progress.",
      };
    }
    return {
      label: "Calls locked · resolving soon",
      tone: "resolving",
      hint: "Calls are locked. Expected resolution within 24 hours of close.",
    };
  }
  if (status === "OPEN" && msUntilClose <= 24 * 3_600_000) {
    return {
      label: "Closing soon",
      tone: "closing",
      hint: "Calls lock at close; verified outcome follows shortly after.",
    };
  }
  return {
    label: "Open",
    tone: "open",
    hint: "Open for public calls.",
  };
}
