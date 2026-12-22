export const QuestionStatus = {
  PENDING: "PENDING",
  OPEN: "OPEN",
  REJECTED: "REJECTED",
  CLOSED: "CLOSED",
  RESOLVED: "RESOLVED",
  DISPUTED: "DISPUTED",
  WITHDRAWN: "WITHDRAWN",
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
} as const;
export type NotificationType = (typeof NotificationType)[keyof typeof NotificationType];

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
} as const;
export type ReportTargetType = (typeof ReportTargetType)[keyof typeof ReportTargetType];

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
