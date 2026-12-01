import { describe, it, expect } from "vitest";
import { visibleAggregate, weighTally } from "./aggregate.js";

describe("weighTally", () => {
  it("returns neutral 50 when there are no votes", () => {
    expect(weighTally([])).toEqual({ yesWeightedPct: 50, totalVotes: 0 });
  });

  it("computes a confidence-weighted YES share across both directions", () => {
    const result = weighTally([
      { direction: "YES", confidenceSum: 180, voteCount: 2 }, // avg 90
      { direction: "NO", confidenceSum: 20, voteCount: 1 }, // avg 20
    ]);
    expect(result.totalVotes).toBe(3);
    expect(result.yesWeightedPct).toBeCloseTo((180 / 200) * 100, 5);
  });

  it("is dominated by a single high-confidence vote over many low-confidence ones", () => {
    const result = weighTally([
      { direction: "YES", confidenceSum: 100, voteCount: 1 },
      { direction: "NO", confidenceSum: 5 * 10, voteCount: 10 },
    ]);
    expect(result.yesWeightedPct).toBeCloseTo((100 / 150) * 100, 5);
  });

  it("returns 0 when every vote is NO", () => {
    const result = weighTally([{ direction: "NO", confidenceSum: 60, voteCount: 3 }]);
    expect(result.yesWeightedPct).toBe(0);
  });
});

describe("visibleAggregate", () => {
  it("leaves normal questions untouched", () => {
    expect(visibleAggregate({ yesWeightedPct: 0, totalVotes: 1 }, false)).toEqual({ yesWeightedPct: 0, totalVotes: 1 });
  });

  it("hides a hidden-votes split below the minimum number of calls", () => {
    expect(visibleAggregate({ yesWeightedPct: 0, totalVotes: 2 }, true)).toEqual({ yesWeightedPct: 50, totalVotes: 2, splitHidden: true });
  });

  it("shows a hidden-votes split once enough people have called", () => {
    expect(visibleAggregate({ yesWeightedPct: 30, totalVotes: 3 }, true)).toEqual({ yesWeightedPct: 30, totalVotes: 3 });
  });
});
