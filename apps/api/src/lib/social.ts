import { initialsOf, type FeaturedTakeDTO, type ReactionKey } from "@predictor/shared";
import type { ReactionKind } from "@prisma/client";
import { prisma } from "./prisma.js";

export interface SocialFields {
  reactions: Record<ReactionKey, number>;
  myReactions: ReactionKey[];
  voterInitials: string[];
  featuredTake: FeaturedTakeDTO | null;
}

export const REACTION_KEYS: ReactionKey[] = ["fire", "target", "popcorn"];
const KIND_TO_KEY: Record<ReactionKind, ReactionKey> = { FIRE: "fire", TARGET: "target", POPCORN: "popcorn" };
export const KEY_TO_KIND: Record<ReactionKey, ReactionKind> = { fire: "FIRE", target: "TARGET", popcorn: "POPCORN" };

const AVATARS_SHOWN = 3;

export function emptySocial(): SocialFields {
  return { reactions: { fire: 0, target: 0, popcorn: 0 }, myReactions: [], voterInitials: [], featuredTake: null };
}

/** Reactions, recent-voter avatars and the newest hot take for a batch of questions.
 * Questions with hidden votes get neither avatars nor a featured take. */
export async function loadSocial(questionIds: string[], viewerId: string | undefined): Promise<Map<string, SocialFields>> {
  const out = new Map<string, SocialFields>(questionIds.map((id) => [id, emptySocial()]));
  if (questionIds.length === 0) return out;

  const [counts, mine, recentVotes, takes] = await Promise.all([
    prisma.questionReaction.groupBy({
      by: ["questionId", "kind"],
      where: { questionId: { in: questionIds } },
      _count: { _all: true },
    }),
    viewerId
      ? prisma.questionReaction.findMany({
          where: { questionId: { in: questionIds }, userId: viewerId },
          select: { questionId: true, kind: true },
        })
      : Promise.resolve([]),
    // Newest voters per question; a window function keeps it to a few rows each.
    // Both queries skip questions whose picks are hidden right now (votesHiddenNow in SQL).
    prisma.$queryRaw<{ questionId: string; displayName: string }[]>`
      SELECT "questionId", "displayName" FROM (
        SELECT v."questionId", u."displayName",
               ROW_NUMBER() OVER (PARTITION BY v."questionId" ORDER BY v."updatedAt" DESC) AS rn
        FROM "Vote" v JOIN "User" u ON u.id = v."userId" JOIN "Question" q ON q.id = v."questionId"
        WHERE v."questionId" = ANY(${questionIds}) AND NOT (q."hiddenVotes" AND NOT (q."revealVotesAtClose" AND (q.status NOT IN ('OPEN', 'PENDING') OR q."closesAt" <= now())))
      ) ranked
      WHERE rn <= ${AVATARS_SHOWN}
      ORDER BY "questionId", rn`,
    prisma.$queryRaw<{ questionId: string; displayName: string; body: string; direction: "YES" | "NO" }[]>`
      SELECT DISTINCT ON (c."questionId") c."questionId", u."displayName", c.body, v.direction
      FROM "Comment" c
      JOIN "User" u ON u.id = c."userId"
      JOIN "Vote" v ON v."questionId" = c."questionId" AND v."userId" = c."userId"
      JOIN "Question" q ON q.id = c."questionId"
      WHERE c."questionId" = ANY(${questionIds}) AND NOT (q."hiddenVotes" AND NOT (q."revealVotesAtClose" AND (q.status NOT IN ('OPEN', 'PENDING') OR q."closesAt" <= now()))) AND c."isHotTake" = true AND c."deletedAt" IS NULL
      ORDER BY c."questionId", c."createdAt" DESC`,
  ]);

  for (const row of counts) out.get(row.questionId)!.reactions[KIND_TO_KEY[row.kind]] = row._count._all;
  for (const row of mine) out.get(row.questionId)!.myReactions.push(KIND_TO_KEY[row.kind]);
  for (const row of recentVotes) out.get(row.questionId)!.voterInitials.push(initialsOf(row.displayName));
  for (const row of takes) {
    out.get(row.questionId)!.featuredTake = {
      authorName: row.displayName.split(/\s+/)[0] ?? row.displayName,
      direction: row.direction,
      body: row.body,
    };
  }
  return out;
}
