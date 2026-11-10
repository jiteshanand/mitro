import { z } from "zod";
import { QuestionStatus, VoteDirection, Resolution, ReportTargetType } from "./enums.js";

export const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
  displayName: z.string().min(2).max(40),
  referredByCode: z.string().optional(),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const createQuestionSchema = z.object({
  title: z.string().min(10).max(200),
  description: z.string().min(10).max(2000),
  resolutionCriteria: z.string().min(10).max(1000),
  category: z.string().min(2).max(40),
  closesAt: z.string().datetime(),
  groupId: z.string().uuid().optional(),
});
export type CreateQuestionInput = z.infer<typeof createQuestionSchema>;

export const updateQuestionSchema = createQuestionSchema.partial();
export type UpdateQuestionInput = z.infer<typeof updateQuestionSchema>;

export const castVoteSchema = z.object({
  direction: z.nativeEnum(VoteDirection),
  // 50 is the floor, not 0: confidence is "how sure you are of the direction
  // you picked," so anything below 50 would mean you're actually more
  // confident in the other direction — that should flip `direction`, not
  // produce a contradictory vote. The aggregate's confidence-weighted Yes%
  // also assumes this floor; a vote cast at 10 isn't a weak Yes, it's a
  // mislabeled No, and would otherwise skew the aggregate silently.
  confidence: z.number().int().min(50).max(100),
});
export type CastVoteInput = z.infer<typeof castVoteSchema>;

export const rateQuestionSchema = z.object({
  rating: z.number().int().min(1).max(5),
});
export type RateQuestionInput = z.infer<typeof rateQuestionSchema>;

// Every resolution needs a recorded, verifiable basis — either a source link
// or a written note explaining the evidence — never just a bare YES/NO with
// nothing backing it up.
const resolutionEvidenceRefinement = <T extends { sourceUrl?: string; note?: string }>(data: T, ctx: z.RefinementCtx) => {
  if (!data.sourceUrl && !data.note) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Provide a source URL or a note explaining the evidence for this resolution",
      path: ["sourceUrl"],
    });
  }
};

export const resolveQuestionSchema = z
  .object({
    resolution: z.nativeEnum(Resolution),
    sourceUrl: z.string().url().max(500).optional(),
    note: z.string().max(1000).optional(),
  })
  .superRefine(resolutionEvidenceRefinement);
export type ResolveQuestionInput = z.infer<typeof resolveQuestionSchema>;

export const rejectQuestionSchema = z.object({
  reason: z.string().min(5).max(500),
});
export type RejectQuestionInput = z.infer<typeof rejectQuestionSchema>;

export const createDisputeSchema = z.object({
  reason: z.string().min(10).max(1000),
});
export type CreateDisputeInput = z.infer<typeof createDisputeSchema>;

export const upholdDisputeSchema = z
  .object({
    resolution: z.nativeEnum(Resolution),
    sourceUrl: z.string().url().max(500).optional(),
    note: z.string().max(1000).optional(),
  })
  .superRefine(resolutionEvidenceRefinement);
export type UpholdDisputeInput = z.infer<typeof upholdDisputeSchema>;

export const dismissDisputeSchema = z.object({
  adminNote: z.string().max(1000).optional(),
});
export type DismissDisputeInput = z.infer<typeof dismissDisputeSchema>;

export const createReportSchema = z.object({
  targetType: z.nativeEnum(ReportTargetType),
  targetId: z.string().uuid(),
  reason: z.string().min(3).max(500),
});
export type CreateReportInput = z.infer<typeof createReportSchema>;

export const reviewReportSchema = z.object({
  note: z.string().max(500).optional(),
});
export type ReviewReportInput = z.infer<typeof reviewReportSchema>;

export const listQuestionsQuerySchema = z.object({
  status: z.nativeEnum(QuestionStatus).optional(),
  category: z.string().optional(),
  search: z.string().optional(),
  sort: z.enum(["quality", "active", "closing", "newest"]).default("quality"),
  authorId: z.string().uuid().optional(),
});
export type ListQuestionsQuery = z.infer<typeof listQuestionsQuerySchema>;

export const historyQuerySchema = z.object({
  range: z.enum(["1h", "24h", "7d", "all"]).default("24h"),
});
export type HistoryQuery = z.infer<typeof historyQuerySchema>;

export const createCommentSchema = z.object({
  body: z.string().min(1).max(1000),
});
export type CreateCommentInput = z.infer<typeof createCommentSchema>;

export const createGroupSchema = z.object({
  name: z.string().min(2).max(60),
});
export type CreateGroupInput = z.infer<typeof createGroupSchema>;
