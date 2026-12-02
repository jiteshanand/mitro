import { describe, expect, it } from "vitest";
import { addWeeks, istWeekStart, votesHiddenNow } from "@predictor/shared";

describe("istWeekStart", () => {
  it("starts Monday 00:00 IST, which is Sunday 18:30 UTC", () => {
    // Wednesday 3 Dec 2025, 12:00 IST.
    expect(istWeekStart(new Date("2025-12-03T06:30:00Z")).toISOString()).toBe("2025-11-30T18:30:00.000Z");
  });

  it("counts late Sunday night IST in the week that's ending", () => {
    // Sunday 7 Dec 2025, 23:59 IST.
    expect(istWeekStart(new Date("2025-12-07T18:29:00Z")).toISOString()).toBe("2025-11-30T18:30:00.000Z");
  });

  it("rolls over at Monday midnight IST", () => {
    const start = istWeekStart(new Date("2025-12-07T18:30:00Z"));
    expect(start.toISOString()).toBe("2025-12-07T18:30:00.000Z");
    expect(addWeeks(start, -1).toISOString()).toBe("2025-11-30T18:30:00.000Z");
  });
});

describe("votesHiddenNow", () => {
  const now = Date.parse("2025-12-03T06:30:00Z");
  const future = "2025-12-04T00:00:00Z";
  const past = "2025-12-02T00:00:00Z";

  it("never hides open-vote questions", () => {
    expect(votesHiddenNow({ hiddenVotes: false, revealVotesAtClose: false, status: "OPEN", closesAt: future }, now)).toBe(false);
  });

  it("hides secret-forever questions even after resolution", () => {
    expect(votesHiddenNow({ hiddenVotes: true, revealVotesAtClose: false, status: "RESOLVED", closesAt: past }, now)).toBe(true);
  });

  it("hides until-close questions only while voting is open", () => {
    const q = { hiddenVotes: true, revealVotesAtClose: true };
    expect(votesHiddenNow({ ...q, status: "OPEN", closesAt: future }, now)).toBe(true);
    expect(votesHiddenNow({ ...q, status: "OPEN", closesAt: past }, now)).toBe(false);
    expect(votesHiddenNow({ ...q, status: "CLOSED", closesAt: future }, now)).toBe(false);
    expect(votesHiddenNow({ ...q, status: "RESOLVED", closesAt: past }, now)).toBe(false);
  });
});
