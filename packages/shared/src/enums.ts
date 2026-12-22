export const QuestionStatus = {
  PENDING: "PENDING",
  OPEN: "OPEN",
  REJECTED: "REJECTED",
  CLOSED: "CLOSED",
  RESOLVED: "RESOLVED",
  DISPUTED: "DISPUTED",
  WITHDRAWN: "WITHDRAWN",
  VOID: "VOID",
} as const;
export type QuestionStatus = (typeof QuestionStatus)[keyof typeof QuestionStatus];

export const VoteDirection = {
  YES: "YES",
  NO: "NO",
} as const;
export type VoteDirection = (typeof VoteDirection)[keyof typeof VoteDirection];

// AB questions reuse YES/NO everywhere a direction or resolution is stored:
// YES means Option A, NO means Option B. Only the labels differ, so voting,
// consensus, scoring and challenges work identically for both types.
export const QuestionType = {
  YES_NO: "YES_NO",
  AB: "AB",
} as const;
export type QuestionType = (typeof QuestionType)[keyof typeof QuestionType];

export const Resolution = {
  YES: "YES",
  NO: "NO",
} as const;
export type Resolution = (typeof Resolution)[keyof typeof Resolution];

export const UserRole = {
  USER: "USER",
  ADMIN: "ADMIN",
} as const;
export type UserRole = (typeof UserRole)[keyof typeof UserRole];

export const NotificationType = {
  QUESTION_APPROVED: "QUESTION_APPROVED",
  QUESTION_RESOLVED: "QUESTION_RESOLVED",
  QUESTION_WITHDRAWN: "QUESTION_WITHDRAWN",
  QUESTION_DISPUTED: "QUESTION_DISPUTED",
  DISPUTE_RESOLVED: "DISPUTE_RESOLVED",
  CHALLENGE_ACCEPTED: "CHALLENGE_ACCEPTED",
  CIRCLE_WEEKLY_WINNER: "CIRCLE_WEEKLY_WINNER",
  MILESTONE_REACHED: "MILESTONE_REACHED",
  FOLLOWED_CALL_RESOLVED: "FOLLOWED_CALL_RESOLVED",
  CLOSING_SOON: "CLOSING_SOON",
  CIRCLE_NEW_QUESTION: "CIRCLE_NEW_QUESTION",
  CIRCLE_MEMBER_JOINED: "CIRCLE_MEMBER_JOINED",
  CIRCLE_NUDGE: "CIRCLE_NUDGE",
  NEW_FOLLOWER: "NEW_FOLLOWER",
  SYSTEM_NOTICE: "SYSTEM_NOTICE",
  FLASH_LIVE: "FLASH_LIVE",
} as const;
export type NotificationType = (typeof NotificationType)[keyof typeof NotificationType];

export const NotificationCategory = {
  RESULTS: "RESULTS",
  CIRCLES: "CIRCLES",
  SOCIAL: "SOCIAL",
  SYSTEM: "SYSTEM",
} as const;
export type NotificationCategory = (typeof NotificationCategory)[keyof typeof NotificationCategory];

export function notificationCategoryOf(type: NotificationType): NotificationCategory {
  switch (type) {
    case "QUESTION_RESOLVED":
    case "QUESTION_WITHDRAWN":
    case "CLOSING_SOON":
    case "MILESTONE_REACHED":
      return "RESULTS";
    case "CIRCLE_WEEKLY_WINNER":
    case "CIRCLE_NEW_QUESTION":
    case "CIRCLE_MEMBER_JOINED":
    case "CIRCLE_NUDGE":
    case "FLASH_LIVE":
      return "CIRCLES";
    case "CHALLENGE_ACCEPTED":
    case "FOLLOWED_CALL_RESOLVED":
    case "NEW_FOLLOWER":
      return "SOCIAL";
    case "QUESTION_APPROVED":
    case "QUESTION_DISPUTED":
    case "DISPUTE_RESOLVED":
    case "SYSTEM_NOTICE":
    default:
      return "SYSTEM";
  }
}

export const EmailDigestFrequency = {
  OFF: "OFF",
  DAILY: "DAILY",
  WEEKLY: "WEEKLY",
} as const;
export type EmailDigestFrequency = (typeof EmailDigestFrequency)[keyof typeof EmailDigestFrequency];

export const ProfileVisibility = {
  PUBLIC: "PUBLIC",
  MEMBERS_ONLY: "MEMBERS_ONLY",
  PRIVATE: "PRIVATE",
} as const;
export type ProfileVisibility = (typeof ProfileVisibility)[keyof typeof ProfileVisibility];

export const ChallengeParticipantStatus = {
  OPENED: "OPENED",
  ACCEPTED: "ACCEPTED",
  DECLINED: "DECLINED",
  EXPIRED: "EXPIRED",
} as const;
export type ChallengeParticipantStatus = (typeof ChallengeParticipantStatus)[keyof typeof ChallengeParticipantStatus];

export const DisputeStatus = {
  OPEN: "OPEN",
  UPHELD: "UPHELD",
  DISMISSED: "DISMISSED",
} as const;
export type DisputeStatus = (typeof DisputeStatus)[keyof typeof DisputeStatus];

export const ReportTargetType = {
  QUESTION: "QUESTION",
  COMMENT: "COMMENT",
  USER: "USER",
  GROUP: "GROUP",
} as const;
export type ReportTargetType = (typeof ReportTargetType)[keyof typeof ReportTargetType];

export const ReportReason = {
  SPAM_SCAM: "SPAM_SCAM",
  HARASSMENT_ABUSE: "HARASSMENT_ABUSE",
  HATE: "HATE",
  SEXUAL_CONTENT: "SEXUAL_CONTENT",
  MISINFORMATION: "MISINFORMATION",
  IMPERSONATION: "IMPERSONATION",
  ILLEGAL_CONTENT: "ILLEGAL_CONTENT",
  OTHER: "OTHER",
} as const;
export type ReportReason = (typeof ReportReason)[keyof typeof ReportReason];

export const REPORT_REASON_LABELS: Record<ReportReason, string> = {
  SPAM_SCAM: "Spam or scam",
  HARASSMENT_ABUSE: "Harassment or abuse",
  HATE: "Hate speech",
  SEXUAL_CONTENT: "Sexual content",
  MISINFORMATION: "Misinformation on a resolved/closing question",
  IMPERSONATION: "Impersonation",
  ILLEGAL_CONTENT: "Illegal content",
  OTHER: "Other",
};

export const ModerationActionType = {
  DISMISS: "DISMISS",
  HIDE: "HIDE",
  DELETE: "DELETE",
  WARN: "WARN",
  SUSPEND_7D: "SUSPEND_7D",
  SUSPEND_PERMANENT: "SUSPEND_PERMANENT",
  RESTORE: "RESTORE",
} as const;
export type ModerationActionType = (typeof ModerationActionType)[keyof typeof ModerationActionType];

export const LeagueState = {
  LIVE: "LIVE",
  UPCOMING: "UPCOMING",
  OFF_SEASON: "OFF_SEASON",
  HIDDEN: "HIDDEN",
} as const;
export type LeagueState = (typeof LeagueState)[keyof typeof LeagueState];

export const ReportStatus = {
  PENDING: "PENDING",
  DISMISSED: "DISMISSED",
  ACTIONED: "ACTIONED",
} as const;
export type ReportStatus = (typeof ReportStatus)[keyof typeof ReportStatus];

// RESOLVED: the initial resolution's score. DISPUTE_CORRECTION: a later
// version appended after a dispute changed the resolution — the prior
// version's row is never edited or deleted, so it stays as the audit trail.
export const PredictionScoreReason = {
  RESOLVED: "RESOLVED",
  DISPUTE_CORRECTION: "DISPUTE_CORRECTION",
} as const;
export type PredictionScoreReason = (typeof PredictionScoreReason)[keyof typeof PredictionScoreReason];
