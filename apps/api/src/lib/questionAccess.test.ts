import { describe, it, expect, vi, beforeEach } from "vitest";
import { canAccessQuestion } from "./questionAccess.js";
import { prisma } from "./prisma.js";

vi.mock("./prisma.js", () => ({
  prisma: {
    groupMember: { findUnique: vi.fn() },
    user: { findUnique: vi.fn() },
  },
}));

describe("canAccessQuestion", () => {
  beforeEach(() => {
    vi.mocked(prisma.groupMember.findUnique).mockReset();
    vi.mocked(prisma.user.findUnique).mockReset();
  });

  it("allows anyone, even logged out, to access a public question", async () => {
    await expect(canAccessQuestion({ groupId: null }, undefined)).resolves.toBe(true);
    expect(prisma.groupMember.findUnique).not.toHaveBeenCalled();
  });

  it("denies a logged-out viewer on a group question", async () => {
    await expect(canAccessQuestion({ groupId: "group-1" }, undefined)).resolves.toBe(false);
    expect(prisma.groupMember.findUnique).not.toHaveBeenCalled();
  });

  it("denies a logged-in user who isn't a member of the question's group", async () => {
    vi.mocked(prisma.groupMember.findUnique).mockResolvedValue(null);
    await expect(canAccessQuestion({ groupId: "group-1" }, "outsider")).resolves.toBe(false);
    expect(prisma.groupMember.findUnique).toHaveBeenCalledWith({
      where: { groupId_userId: { groupId: "group-1", userId: "outsider" } },
    });
  });

  it("allows a member of the question's group", async () => {
    vi.mocked(prisma.groupMember.findUnique).mockResolvedValue({
      groupId: "group-1",
      userId: "member-1",
    } as never);
    await expect(canAccessQuestion({ groupId: "group-1" }, "member-1")).resolves.toBe(true);
  });

  it("hides a pending question from everyone but its author and admins", async () => {
    const pending = { groupId: null, status: "PENDING", authorId: "author-1" };
    await expect(canAccessQuestion(pending, undefined)).resolves.toBe(false);
    await expect(canAccessQuestion(pending, "author-1")).resolves.toBe(true);

    vi.mocked(prisma.user.findUnique).mockResolvedValue({ role: "USER" } as never);
    await expect(canAccessQuestion(pending, "stranger")).resolves.toBe(false);

    vi.mocked(prisma.user.findUnique).mockResolvedValue({ role: "ADMIN" } as never);
    await expect(canAccessQuestion(pending, "admin-1")).resolves.toBe(true);
  });
});
