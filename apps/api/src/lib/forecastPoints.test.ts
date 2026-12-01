import { describe, expect, it } from "vitest";
import { crowdShareFor, forecastPoints, resolvedPoints } from "@predictor/shared";

describe("forecastPoints", () => {
  it("rewards confidence on a right call and punishes it harder on a wrong one", () => {
    const sure = forecastPoints({ confidence: 100, crowdPct: 80 });
    const hedge = forecastPoints({ confidence: 60, crowdPct: 80 });
    expect(sure.ifRight).toBe(50);
    expect(sure.ifWrong).toBe(-150);
    expect(hedge.ifRight).toBeGreaterThan(5);
    expect(hedge.ifRight).toBeLessThan(sure.ifRight);
    expect(hedge.ifWrong).toBeGreaterThan(sure.ifWrong);
  });

  it("floors a coin-flip call at ±5", () => {
    const flip = forecastPoints({ confidence: 50, crowdPct: 50 });
    expect(flip.baseIfRight).toBe(5);
    expect(flip.baseIfWrong).toBe(-5);
  });

  it("multiplies up to 2× when the crowd was against you, never below 1×", () => {
    expect(forecastPoints({ confidence: 80, crowdPct: 90 }).crowdMultiplier).toBe(1);
    expect(forecastPoints({ confidence: 80, crowdPct: 70 }).crowdMultiplier).toBe(1);
    expect(forecastPoints({ confidence: 80, crowdPct: 15 }).crowdMultiplier).toBe(2);
    const mid = forecastPoints({ confidence: 80, crowdPct: 40 }).crowdMultiplier;
    expect(mid).toBeGreaterThan(1);
    expect(mid).toBeLessThan(2);
  });

  it("caps hot-take receipts at +10", () => {
    expect(forecastPoints({ confidence: 80, crowdPct: 80, receiptUpvotes: 3 }).receiptBonus).toBe(6);
    expect(forecastPoints({ confidence: 80, crowdPct: 80, receiptUpvotes: 40 }).receiptBonus).toBe(10);
  });
});

describe("resolvedPoints", () => {
  it("applies the multiplier and receipts only to a right call", () => {
    const right = resolvedPoints({ direction: "NO", confidence: 80, resolution: "NO", crowdPct: 20, receiptUpvotes: 2 });
    const wrong = resolvedPoints({ direction: "NO", confidence: 80, resolution: "YES", crowdPct: 20, receiptUpvotes: 2 });
    const base = forecastPoints({ confidence: 80, crowdPct: 20 });
    expect(right.correct).toBe(true);
    expect(right.points).toBe(Math.round(base.baseIfRight * base.crowdMultiplier) + 4);
    expect(wrong.correct).toBe(false);
    expect(wrong.points).toBe(base.baseIfWrong);
    expect(wrong.crowdMultiplier).toBe(1);
  });

  it("scores an unknown crowd as an even split", () => {
    const unknown = resolvedPoints({ direction: "YES", confidence: 75, resolution: "YES", crowdPct: null });
    const even = resolvedPoints({ direction: "YES", confidence: 75, resolution: "YES", crowdPct: 50 });
    expect(unknown.points).toBe(even.points);
  });

  it("reads the crowd share from the side you picked", () => {
    expect(crowdShareFor("YES", 70)).toBe(70);
    expect(crowdShareFor("NO", 70)).toBe(30);
  });
});
