import { describe, it, expect } from "vitest";
import { probabilityOfYes, brierScore } from "./forecastStats.js";

describe("probabilityOfYes", () => {
  it("reads a YES vote's confidence directly as the probability of YES", () => {
    expect(probabilityOfYes("YES", 90)).toBeCloseTo(0.9, 10);
  });

  it("inverts a NO vote's confidence into a probability of YES", () => {
    expect(probabilityOfYes("NO", 90)).toBeCloseTo(0.1, 10);
  });

  it("treats the 50% floor identically regardless of direction", () => {
    expect(probabilityOfYes("YES", 50)).toBeCloseTo(0.5, 10);
    expect(probabilityOfYes("NO", 50)).toBeCloseTo(0.5, 10);
  });
});

describe("brierScore", () => {
  it("scores a fully confident, correct YES prediction as perfect (0)", () => {
    expect(brierScore("YES", 100, "YES")).toBe(0);
  });

  it("scores a fully confident, wrong prediction as maximally bad (1)", () => {
    expect(brierScore("YES", 100, "NO")).toBe(1);
  });

  it("scores a correct NO prediction as perfect (0)", () => {
    expect(brierScore("NO", 100, "NO")).toBe(0);
  });

  it("scores a 50/50 hedge the same regardless of outcome", () => {
    expect(brierScore("YES", 50, "YES")).toBeCloseTo(0.25, 10);
    expect(brierScore("YES", 50, "NO")).toBeCloseTo(0.25, 10);
  });

  it("penalizes high-confidence wrong calls more than low-confidence ones", () => {
    const confidentWrong = brierScore("YES", 95, "NO");
    const hedgedWrong = brierScore("YES", 55, "NO");
    expect(confidentWrong).toBeGreaterThan(hedgedWrong);
  });
});
