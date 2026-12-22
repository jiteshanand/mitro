import { z } from "zod";
import { QuestionStatus, QuestionType, VoteDirection, Resolution, ReportTargetType, ModerationActionType, LeagueState } from "./enums.js";

const emailField = z.string().trim().toLowerCase().pipe(z.string().email().max(254));
const passwordField = z.string().min(8, "Password must be at least 8 characters").max(128);
const displayNameField = z.string().trim().min(2).max(40);
const codeField = z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code");

export const registerSchema = z.object({
  email: emailField,
  password: passwordField,
  displayName: displayNameField,
  referredByCode: z.string().optional(),
  turnstileToken: z.string().optional(),
  // Honeypot: a field real users never see. Anything in it marks the request as a bot.
  website: z.string().optional(),
});
export type RegisterInput = z.input<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailField,
  password: z.string().min(1),
});
export type LoginInput = z.input<typeof loginSchema>;

export const verifyEmailSchema = z.object({ email: emailField, code: codeField });
export type VerifyEmailInput = z.input<typeof verifyEmailSchema>;

export const emailOnlySchema = z.object({ email: emailField, turnstileToken: z.string().optional() });
export type EmailOnlyInput = z.input<typeof emailOnlySchema>;

export const resetPasswordSchema = z.object({ email: emailField, code: codeField, password: passwordField });
export type ResetPasswordInput = z.input<typeof resetPasswordSchema>;

export const INTEREST_OPTIONS = [
  "Cricket",
  "Sports",
  "Politics",
  "Business",
  "Finance",
  "Tech",
  "Bollywood",
  "Entertainment",
  "Science",
  "Health",
  "Education",
  "Environment",
  "Weather",
  "Law",
  "World",
  "College",
] as const;

export const LANGUAGE_OPTIONS = [
  "English",
  "Hindi",
  "Hinglish",
  "Bengali",
  "Marathi",
  "Telugu",
  "Tamil",
  "Gujarati",
  "Urdu",
  "Kannada",
  "Malayalam",
  "Odia",
  "Punjabi",
  "Assamese",
] as const;

export const MIN_RECOMMENDED_INTERESTS = 3;

/** On hidden-votes questions the crowd split stays hidden until this many calls, so it can't give one person's pick away. */
export const HIDDEN_SPLIT_MIN_VOTES = 3;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => (s === "" ? null : s))
    .nullable()
    .optional();

export const onboardingSchema = z.object({
  displayName: displayNameField,
  preferredLanguage: optionalText(40),
  country: optionalText(60),
  region: optionalText(80),
  interests: z.array(z.enum(INTEREST_OPTIONS)).max(INTEREST_OPTIONS.length).default([]),
});
export type OnboardingInput = z.input<typeof onboardingSchema>;

const questionFieldsSchema = z.object({
  title: z.string().min(10).max(200),
  description: z.string().min(10).max(2000),
  resolutionCriteria: z.string().min(10).max(1000),
  category: z.string().min(2).max(40),
  closesAt: z.string().datetime(),
  groupId: z.string().uuid().optional(),
  type: z.nativeEnum(QuestionType).default(QuestionType.YES_NO),
  optionA: z.string().trim().min(1).max(40).optional(),
  optionB: z.string().trim().min(1).max(40).optional(),
  // null clears it on edit.
  leagueId: z.string().uuid().nullable().optional(),
  matchFixture: z.string().trim().max(80).nullable().optional(),
});

const optionsMatchType = (data: { type?: QuestionType; optionA?: string; optionB?: string }, ctx: z.RefinementCtx) => {
  if (data.type === QuestionType.AB) {
    if (!data.optionA) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Option A is required", path: ["optionA"] });
    if (!data.optionB) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Option B is required", path: ["optionB"] });
    if (data.optionA && data.optionB && data.optionA.toLowerCase() === data.optionB.toLowerCase()) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Options must be different", path: ["optionB"] });
    }
  } else if (data.optionA !== undefined || data.optionB !== undefined) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Options are only for A/B questions", path: ["optionA"] });
  }
};

// A valid ISO datetime isn't enough on its own — a closesAt in the past (or
// right now) would create a question that's effectively already closed, just
// not yet caught by the lazy-close sweep. Only checked when closesAt is
// actually present, so the partial update schema below can still omit it.
const closesAtMustBeFuture = (data: { closesAt?: string }, ctx: z.RefinementCtx) => {
  if (data.closesAt !== undefined && new Date(data.closesAt).getTime() <= Date.now()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "closesAt must be in the future",
      path: ["closesAt"],
    });
  }
};

/** Flash room lengths, in minutes. */
export const FLASH_ROOM_MINUTES = [15, 30, 60, 180] as const;

export const createQuestionSchema = questionFieldsSchema
  .extend({
    // The server sets closesAt from this, so the client's closesAt is only a fallback.
    flashMinutes: z
      .number()
      .int()
      .refine((m) => (FLASH_ROOM_MINUTES as readonly number[]).includes(m), "Flash rooms last 15m, 30m, 1h, or 3h")
      .optional(),
    hiddenVotes: z.boolean().optional(),
    revealVotesAtClose: z.boolean().optional(),
  })
  .superRefine(closesAtMustBeFuture)
  .superRefine(optionsMatchType);

/** A question as it stands mid-wizard, sent for AI help — any field may still be rough or empty. */
export const aiDraftSchema = z.object({
  type: z.nativeEnum(QuestionType),
  title: z.string().trim().min(5).max(300),
  description: z.string().trim().max(2000).default(""),
  optionA: z.string().trim().max(60).optional(),
  optionB: z.string().trim().max(60).optional(),
  resolutionCriteria: z.string().trim().max(1000).optional(),
  category: z.string().trim().max(40).optional(),
  closesAt: z.string().datetime().optional(),
});
export type AiDraftInput = z.input<typeof aiDraftSchema>;
export type CreateQuestionInput = z.input<typeof createQuestionSchema>;

// A question's type is fixed once created; option labels may still be edited
// on AB questions (the route checks the stored type).
export const updateQuestionSchema = questionFieldsSchema
  .omit({ type: true })
  .partial()
  .superRefine(closesAtMustBeFuture)
  .superRefine((data, ctx) => {
    if (data.optionA && data.optionB && data.optionA.toLowerCase() === data.optionB.toLowerCase()) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Options must be different", path: ["optionB"] });
    }
  });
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
  // Omitted = leave any existing hot take as-is; "" = remove it.
  hotTake: z.string().trim().max(280).optional(),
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

const GENERIC_NOTE_RE = /^(resolved|yes|no|done|confirmed|resolved against|see source|as expected|test|ok)\b[\s.!]*$/i;

/** Public resolutions require the full evidence trio: specific fact + clickable http(s) source URL + source date. */
export const publicResolveQuestionSchema = z.object({
  resolution: z.nativeEnum(Resolution),
  sourceUrl: z
    .string()
    .trim()
    .url("Provide a valid official source URL (https://…)")
    .max(500)
    .refine((u) => /^https?:\/\//i.test(u), "Source URL must start with http:// or https://"),
  sourceDate: z
    .string()
    .trim()
    .refine((d) => !Number.isNaN(Date.parse(d)), "Provide a valid source date (YYYY-MM-DD)"),
  note: z
    .string()
    .trim()
    .min(15, "Provide a specific evidence sentence (at least 15 characters)")
    .max(1000)
    .refine((n) => !GENERIC_NOTE_RE.test(n), "Evidence sentence must state the specific deciding fact, not generic boilerplate"),
  resolverNote: z.string().trim().max(1000).optional(),
  criteriaConfirmed: z.boolean().optional(),
});
export type PublicResolveQuestionInput = z.infer<typeof publicResolveQuestionSchema>;

export const voidQuestionSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(10, "Provide a clear reason for voiding (at least 10 characters)")
    .max(1000),
  sourceUrl: z
    .string()
    .trim()
    .url("Provide a valid source URL (https://…)")
    .max(500)
    .refine((u) => /^https?:\/\//i.test(u), "Source URL must start with http:// or https://")
    .optional(),
  sourceDate: z
    .string()
    .trim()
    .refine((d) => !Number.isNaN(Date.parse(d)), "Provide a valid source date")
    .optional(),
  resolverNote: z.string().trim().max(1000).optional(),
});
export type VoidQuestionInput = z.infer<typeof voidQuestionSchema>;

export const rejectQuestionSchema = z.object({
  reason: z.string().min(5).max(500),
});
export type RejectQuestionInput = z.infer<typeof rejectQuestionSchema>;

export const createDisputeSchema = z.object({
  reason: z.string().trim().min(10).max(1000),
  evidenceUrl: z
    .string()
    .trim()
    .url("Provide a valid evidence URL (https://…)")
    .max(500)
    .refine((u) => /^https?:\/\//i.test(u), "Evidence URL must start with http:// or https://")
    .optional(),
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
  reason: z.string().min(3).max(80),
  note: z.string().trim().max(500).optional(),
  targetUrl: z.string().max(300).optional(),
});
export type CreateReportInput = z.infer<typeof createReportSchema>;

export const moderationGroupActionSchema = z.object({
  targetType: z.nativeEnum(ReportTargetType),
  targetId: z.string().uuid(),
  action: z.nativeEnum(ModerationActionType),
  reasonCode: z.string().trim().min(2).max(80),
  note: z.string().trim().max(500).optional(),
});
export type ModerationGroupActionInput = z.infer<typeof moderationGroupActionSchema>;

export const safetyAppealSchema = z.object({
  message: z.string().trim().min(10).max(1000),
});
export type SafetyAppealInput = z.infer<typeof safetyAppealSchema>;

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
  /** A league slug, e.g. "ipl". */
  league: z.string().max(40).optional(),
});
export type ListQuestionsQuery = z.infer<typeof listQuestionsQuerySchema>;

const optionalLeagueText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => s || null)
    .nullable()
    .optional();

export const leagueSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, numbers and dashes")
    .min(2)
    .max(30),
  shortName: z.string().trim().min(2).max(12),
  name: z.string().trim().min(3).max(60),
  category: z.string().trim().min(2).max(40),
  season: optionalLeagueText(20),
  tagline: optionalLeagueText(200),
  state: z.nativeEnum(LeagueState).default("UPCOMING"),
  seasonStartAt: z.string().datetime().nullable().optional(),
  seasonEndAt: z.string().datetime().nullable().optional(),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(999).default(0),
});
export type LeagueInput = z.input<typeof leagueSchema>;
export const updateLeagueSchema = leagueSchema.partial();
export type UpdateLeagueInput = z.input<typeof updateLeagueSchema>;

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

export const ANALYTICS_EVENTS = [
  "detail_view",
  "result_view",
  "reveal_open",
  "resolved_filter_click",
  "share_click",
  "share_landing_view",
  "next_call_after_result",
  "circle_join_after_result",
  "login_prompt",
  "login_success",
  "login_success_return",
  "first_call",
  "first_call_after_login",
  "invite_sent",
  "invite_join_after_login",
  "profile_view",
  "profile_share",
  "follow_click",
  "challenge_click",
  "privacy_toggle",
  "leaderboard_profile_click",
  "signup_after_profile",
  "notification_created",
  "notification_open",
  "notification_deep_link_click",
  "mark_all_read",
  "mute_type",
  "mute_circle",
  "return_after_notification",
  "call_after_notification",
  "flash_view",
  "flash_call",
  "time_to_close_at_call",
  "reveal_open",
  "next_flash_call",
  "circle_join_after_flash",
  "report_submitted",
  "report_reviewed",
  "block_created",
  "mute_created",
  "auto_hide_triggered",
  "appeal_submitted",
  "league_list_view",
  "league_view",
  "league_question_click",
  "league_follow_click",
  "league_share_click",
  "signup_after_league",
  "resolution_started",
  "resolved",
  "voided",
  "disputed",
  "re_resolved",
  "time_to_resolve",
  "signup_started",
  "signup_completed",
  "interests_selected",
  "starter_call_made",
  "starter_call_skipped",
  "time_to_first_call",
  "circle_created",
  "circle_joined",
  "circle_invited",
  "notification_optin",
  "landing_view",
  "share_landing_view",
  "invite_landing_view",
  "first_call_made",
  "call_made",
  "question_created",
  "question_closed",
  "question_resolved",
  "reveal_open",
  "next_call_after_result",
  "challenge_sent",
  "league_notify_me",
  "session_start",
  "report_submitted",
  "report_reviewed",
  "dispute_opened",
  "grievance_submitted",
] as const;
export type AnalyticsEventName = (typeof ANALYTICS_EVENTS)[number];

export const updateProfilePrivacySchema = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_]{3,24}$/, "3–24 lowercase letters, numbers, or underscores")
    .nullable()
    .optional(),
  profileVisibility: z.enum(["PUBLIC", "MEMBERS_ONLY", "PRIVATE"]).optional(),
  showCity: z.boolean().optional(),
  showRecentResolved: z.boolean().optional(),
  showOpenCalls: z.boolean().optional(),
  showCirclesCount: z.boolean().optional(),
});
export type UpdateProfilePrivacyInput = z.infer<typeof updateProfilePrivacySchema>;

export const updateNotificationPrefsSchema = z.object({
  notifyInApp: z.boolean().optional(),
  notifyResults: z.boolean().optional(),
  notifyFlash: z.boolean().optional(),
  notifyClosingSoon: z.boolean().optional(),
  notifyCircles: z.boolean().optional(),
  notifyCircleWeekly: z.boolean().optional(),
  notifySocial: z.boolean().optional(),
  notifyMilestones: z.boolean().optional(),
  notifySystem: z.boolean().optional(),
  emailDigest: z.enum(["OFF", "DAILY", "WEEKLY"]).optional(),
  quietHoursStart: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  quietHoursEnd: z.string().regex(/^\d{2}:\d{2}$/).optional(),
});
export type UpdateNotificationPrefsInput = z.infer<typeof updateNotificationPrefsSchema>;

export const trackEventSchema = z.object({
  name: z.enum(ANALYTICS_EVENTS),
  questionId: z.string().uuid().optional(),
  anonId: z.string().min(4).max(64).optional(),
  meta: z.record(z.string(), z.union([z.string().max(120), z.number(), z.boolean()])).optional(),
});
export type TrackEventInput = z.infer<typeof trackEventSchema>;
