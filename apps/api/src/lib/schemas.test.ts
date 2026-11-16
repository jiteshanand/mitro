import { describe, it, expect } from "vitest";
import {
  castVoteSchema,
  createQuestionSchema,
  updateQuestionSchema,
  resolveQuestionSchema,
  createDisputeSchema,
  upholdDisputeSchema,
} from "@predictor/shared";

describe("castVoteSchema", () => {
  it("accepts a valid YES vote at the confidence floor", () => {
    expect(castVoteSchema.safeParse({ direction: "YES", confidence: 50 }).success).toBe(true);
  });

  it("accepts a valid vote at full confidence", () => {
    expect(castVoteSchema.safeParse({ direction: "NO", confidence: 100 }).success).toBe(true);
  });

  it("rejects confidence below 50 — a vote that should have flipped direction instead", () => {
    expect(castVoteSchema.safeParse({ direction: "YES", confidence: 49 }).success).toBe(false);
  });

  it("rejects confidence above 100", () => {
    expect(castVoteSchema.safeParse({ direction: "YES", confidence: 101 }).success).toBe(false);
  });

  it("rejects a non-integer confidence", () => {
    expect(castVoteSchema.safeParse({ direction: "YES", confidence: 75.5 }).success).toBe(false);
  });

  it("rejects a direction outside the enum", () => {
    expect(castVoteSchema.safeParse({ direction: "MAYBE", confidence: 80 }).success).toBe(false);
  });
});

describe("createQuestionSchema (lifecycle/deadline shape)", () => {
  const base = {
    title: "Will it rain in Mumbai tomorrow?",
    description: "A simple weather prediction question for testing.",
    resolutionCriteria: "Resolves YES if official IMD data shows rainfall.",
    category: "Weather",
    closesAt: new Date(Date.now() + 86_400_000).toISOString(),
  };

  it("accepts a well-formed question", () => {
    expect(createQuestionSchema.safeParse(base).success).toBe(true);
  });

  it("defaults the type to YES_NO", () => {
    const result = createQuestionSchema.safeParse(base);
    expect(result.success && result.data.type).toBe("YES_NO");
  });

  it("accepts an A/B question with two distinct options", () => {
    expect(createQuestionSchema.safeParse({ ...base, type: "AB", optionA: "India", optionB: "Australia" }).success).toBe(true);
  });

  it("rejects an A/B question missing an option", () => {
    expect(createQuestionSchema.safeParse({ ...base, type: "AB", optionA: "India" }).success).toBe(false);
  });

  it("rejects an A/B question whose options match (case-insensitively)", () => {
    expect(createQuestionSchema.safeParse({ ...base, type: "AB", optionA: "India", optionB: " india " }).success).toBe(false);
  });

  it("rejects options on a Yes/No question", () => {
    expect(createQuestionSchema.safeParse({ ...base, optionA: "India", optionB: "Australia" }).success).toBe(false);
  });

  it("rejects a closesAt that isn't a valid ISO datetime", () => {
    expect(createQuestionSchema.safeParse({ ...base, closesAt: "tomorrow" }).success).toBe(false);
  });

  it("rejects a title that's too short to be a real question", () => {
    expect(createQuestionSchema.safeParse({ ...base, title: "Rain?" }).success).toBe(false);
  });

  it("accepts an optional groupId when it's a valid UUID", () => {
    expect(
      createQuestionSchema.safeParse({ ...base, groupId: "11111111-1111-1111-1111-111111111111" }).success,
    ).toBe(true);
  });

  it("rejects a malformed groupId", () => {
    expect(createQuestionSchema.safeParse({ ...base, groupId: "not-a-uuid" }).success).toBe(false);
  });

  it("rejects a closesAt already in the past", () => {
    const result = createQuestionSchema.safeParse({ ...base, closesAt: new Date(Date.now() - 1000).toISOString() });
    expect(result.success).toBe(false);
  });

  it("rejects a closesAt of right now", () => {
    const result = createQuestionSchema.safeParse({ ...base, closesAt: new Date().toISOString() });
    expect(result.success).toBe(false);
  });

  it("applies the same future-only rule when editing closesAt", () => {
    expect(updateQuestionSchema.safeParse({ closesAt: new Date(Date.now() - 1000).toISOString() }).success).toBe(
      false,
    );
    expect(updateQuestionSchema.safeParse({ closesAt: new Date(Date.now() + 86_400_000).toISOString() }).success).toBe(
      true,
    );
  });

  it("doesn't require closesAt at all for a partial edit that doesn't touch it", () => {
    expect(updateQuestionSchema.safeParse({ title: "Will it rain in Chennai next week?" }).success).toBe(true);
  });
});

describe("resolution evidence requirement (resolve + dispute uphold)", () => {
  it("rejects a resolution with neither a source URL nor a note", () => {
    const result = resolveQuestionSchema.safeParse({ resolution: "YES" });
    expect(result.success).toBe(false);
  });

  it("accepts a resolution backed by a source URL", () => {
    expect(resolveQuestionSchema.safeParse({ resolution: "YES", sourceUrl: "https://example.com/proof" }).success).toBe(
      true,
    );
  });

  it("accepts a resolution backed by a note alone", () => {
    expect(resolveQuestionSchema.safeParse({ resolution: "NO", note: "Confirmed via official results." }).success).toBe(
      true,
    );
  });

  it("applies the same evidence requirement to upholding a dispute", () => {
    expect(upholdDisputeSchema.safeParse({ resolution: "YES" }).success).toBe(false);
    expect(upholdDisputeSchema.safeParse({ resolution: "YES", note: "Corrected per new evidence." }).success).toBe(
      true,
    );
  });
});

describe("createDisputeSchema", () => {
  it("requires a substantive reason, not a one-word complaint", () => {
    expect(createDisputeSchema.safeParse({ reason: "wrong" }).success).toBe(false);
  });

  it("accepts a real explanation", () => {
    expect(createDisputeSchema.safeParse({ reason: "The source cited doesn't actually confirm this outcome." }).success).toBe(
      true,
    );
  });
});
