import { describe, it, expect, vi } from "vitest";

vi.mock("./prisma.js", () => ({ prisma: {} }));

const { isDisposableEmail, riskFlagsFor } = await import("./signupRisk.js");
const { registerSchema, onboardingSchema, verifyEmailSchema } = await import("@predictor/shared");

describe("isDisposableEmail", () => {
  it("rejects known throwaway domains and their subdomains", () => {
    expect(isDisposableEmail("a@mailinator.com")).toBe(true);
    expect(isDisposableEmail("a@x.mailinator.com")).toBe(true);
  });

  it("accepts ordinary providers", () => {
    expect(isDisposableEmail("a@gmail.com")).toBe(false);
    expect(isDisposableEmail("a@company.co.in")).toBe(false);
  });
});

describe("riskFlagsFor", () => {
  it("flags nothing for an ordinary signup", () => {
    expect(riskFlagsFor({ email: "priya@gmail.com", displayName: "Priya S", recentSignupsFromIp: 0 })).toEqual([]);
  });

  it("flags the third signup from one network in a day", () => {
    expect(riskFlagsFor({ email: "a@gmail.com", displayName: "Asha", recentSignupsFromIp: 1 })).toEqual([]);
    expect(riskFlagsFor({ email: "a@gmail.com", displayName: "Asha", recentSignupsFromIp: 2 })).toContain("ip_burst");
  });

  it("flags +aliases and random-looking names", () => {
    expect(riskFlagsFor({ email: "a+1@gmail.com", displayName: "Asha", recentSignupsFromIp: 0 })).toContain("email_alias");
    expect(riskFlagsFor({ email: "a@gmail.com", displayName: "user48213", recentSignupsFromIp: 0 })).toContain("odd_name");
    expect(riskFlagsFor({ email: "a@gmail.com", displayName: "xkcdqwrt", recentSignupsFromIp: 0 })).toContain("odd_name");
  });
});

describe("auth schemas", () => {
  it("normalises email case and whitespace", () => {
    const parsed = registerSchema.parse({ email: "  Priya@Gmail.COM ", password: "longenough", displayName: "Priya" });
    expect(parsed.email).toBe("priya@gmail.com");
  });

  it("only accepts 6-digit codes", () => {
    expect(verifyEmailSchema.safeParse({ email: "a@b.co", code: "123456" }).success).toBe(true);
    expect(verifyEmailSchema.safeParse({ email: "a@b.co", code: "12345" }).success).toBe(false);
    expect(verifyEmailSchema.safeParse({ email: "a@b.co", code: "12a456" }).success).toBe(false);
  });

  it("onboarding: blank optional fields become null, unknown interests are refused", () => {
    const parsed = onboardingSchema.parse({ displayName: "Priya", country: "  ", interests: ["Cricket"] });
    expect(parsed.country).toBeNull();
    expect(onboardingSchema.safeParse({ displayName: "Priya", interests: ["Knitting"] }).success).toBe(false);
  });
});
