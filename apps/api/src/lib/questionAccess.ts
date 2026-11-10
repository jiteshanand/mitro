import type { FastifyRequest } from "fastify";
import { prisma } from "./prisma.js";

export async function optionalViewerId(request: FastifyRequest): Promise<string | undefined> {
  try {
    const payload = await request.jwtVerify<{ sub: string }>();
    return payload.sub;
  } catch {
    return undefined;
  }
}

/** A question tied to a group is only visible/actionable by that group's
 * members — admins excepted, since moderation stays platform-wide. Returns
 * false (not an error) for a non-member so read endpoints can 404 instead of
 * leaking that a private question exists. */
export async function canAccessQuestion(
  question: { groupId: string | null },
  viewerId: string | undefined,
): Promise<boolean> {
  if (!question.groupId) return true;
  if (!viewerId) return false;
  const member = await prisma.groupMember.findUnique({
    where: { groupId_userId: { groupId: question.groupId, userId: viewerId } },
  });
  return Boolean(member);
}
