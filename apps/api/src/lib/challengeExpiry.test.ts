import { describe, it, expect } from "vitest";
import { isStaleParticipant } from "./challengeExpiry.js";

describe("isStaleParticipant", () => {
  const now = new Date("2026-06-15T12:00:00Z");

  it("is stale once the question's close time has passed while still OPENED", () => {
    expect(isStaleParticipant("OPENED", new Date("2026-06-15T11:59:59Z"), now)).toBe(true);
  });

  it("treats the exact close instant as already expired", () => {
    expect(isStaleParticipant("OPENED", now, now)).toBe(true);
  });

  it("is not stale while the question is still open", () => {
    expect(isStaleParticipant("OPENED", new Date("2026-06-15T12:00:01Z"), now)).toBe(false);
  });

  it("never reclassifies a participant who already accepted", () => {
    expect(isStaleParticipant("ACCEPTED", new Date("2020-01-01T00:00:00Z"), now)).toBe(false);
  });

  it("never reclassifies a participant who already declined", () => {
    expect(isStaleParticipant("DECLINED", new Date("2020-01-01T00:00:00Z"), now)).toBe(false);
  });
});
