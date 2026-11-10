import type { FastifyRequest } from "fastify";
import { prisma } from "./prisma.js";

export async function optionalViewer(request: FastifyRequest): Promise<{ sub: string; role: "USER" | "ADMIN" } | undefined> {
  try {
    return await request.jwtVerify<{ sub: string; role: "USER" | "ADMIN" }>();
  } catch {
    return undefined;
  }
}

export async function optionalViewerId(request: FastifyRequest): Promise<string | undefined> {
  return (await optionalViewer(request))?.sub;
}

/** Group owners moderate their own group's content (withdraw questions,
 * delete comments) since platform admins never see it. */
export async function isGroupOwnerOf(groupId: string | null, userId: string | undefined): Promise<boolean> {
  if (!groupId || !userId) return false;
  const member = await prisma.groupMember.findUnique({ where: { groupId_userId: { groupId, userId } } });
  return member?.role === "OWNER";
}

async function isAdmin(userId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  return user?.role === "ADMIN";
}

/** A question tied to a group is only visible/actionable by that group's
 * members. A PENDING/REJECTED question hasn't passed moderation, so it's only
 * visible to its author and admins. Returns false (not an error) so read
 * endpoints can 404 instead of leaking that the question exists. */
export async function canAccessQuestion(
  question: { groupId: string | null; status?: string; authorId?: string },
  viewerId: string | undefined,
): Promise<boolean> {
  if (question.status === "PENDING" || question.status === "REJECTED") {
    if (!viewerId) return false;
    if (question.authorId !== viewerId && !(await isAdmin(viewerId))) return false;
  }
  if (!question.groupId) return true;
  if (!viewerId) return false;
  const member = await prisma.groupMember.findUnique({
    where: { groupId_userId: { groupId: question.groupId, userId: viewerId } },
  });
  return Boolean(member);
}
