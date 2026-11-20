import type {
  QuestionStatus,
  QuestionType,
  VoteDirection,
  Resolution,
  UserRole,
  NotificationType,
  DisputeStatus,
  ReportTargetType,
  ReportStatus,
  ChallengeParticipantStatus,
} from "./enums.js";
import type { QuestionOutcomes } from "./outcomes.js";

export interface PublicUser {
  id: string;
  displayName: string;
  role: UserRole;
  accuracyScore: number | null;
  referralCode: string | null;
}

export interface ReferralStatsDTO {
  referralCode: string;
  clickCount: number;
  signupCount: number;
  firstPredictionCount: number;
}

export interface AggregateSnapshotDTO {
  timestamp: string;
  yesWeightedPct: number;
  totalVotes: number;
}

export interface QuestionQuality {
  avgRating: number;
  ratingCount: number;
}

export interface MyVote {
  direction: VoteDirection;
  confidence: number;
  hotTake: string | null;
}

export interface QuestionSummaryDTO {
  id: string;
  title: string;
  category: string;
  status: QuestionStatus;
  closesAt: string;
  createdAt: string;
  updatedAt: string;
  author: PublicUser;
  aggregate: {
    yesWeightedPct: number;
    totalVotes: number;
  };
  quality: QuestionQuality;
  commentCount: number;
  myVote: MyVote | null;
  isFollowing: boolean;
  groupId: string | null;
  groupName: string | null;
  /** The group's invite code — sharing a group question doubles as an invite. */
  groupInviteCode: string | null;
  type: QuestionType;
  /** Set only for AB questions: the labels for YES (A) and NO (B). */
  optionA: string | null;
  optionB: string | null;
  /** The question's own cover photo; null until it's generated (show the category photo). */
  imageUrl: string | null;
}

export interface QuestionDetailDTO extends QuestionSummaryDTO {
  description: string;
  resolutionCriteria: string;
  resolution: Resolution | null;
  resolvedAt: string | null;
  resolutionNote: string | null;
  resolutionSourceUrl: string | null;
  rejectionReason: string | null;
  myRating: number | null;
  /** True when the viewer owns this question's private group — they can
   * resolve, withdraw, and delete comments on it. */
  viewerIsGroupOwner: boolean;
  /** How many locked-in predictions matched the resolution — null until resolved. */
  outcome: { correctCount: number; totalCount: number } | null;
  /** The viewer's resolution score (100 × (1 − Brier)) — null until resolved. */
  myScore: number | null;
}

export interface MyQuestionDTO extends QuestionSummaryDTO {
  resolution: Resolution | null;
  resolutionNote: string | null;
  resolutionSourceUrl: string | null;
  rejectionReason: string | null;
}

export interface DisputeDTO {
  id: string;
  questionId: string;
  questionTitle: string;
  /** How to label the stored YES/NO directions and resolution. */
  outcomes: QuestionOutcomes;
  raisedBy: PublicUser;
  reason: string;
  status: DisputeStatus;
  adminNote: string | null;
  currentResolution: Resolution | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface ReportDTO {
  id: string;
  targetType: ReportTargetType;
  targetId: string;
  targetPreview: string;
  reporter: PublicUser;
  reason: string;
  status: ReportStatus;
  createdAt: string;
  reviewedAt: string | null;
}

export interface MyKarmaDTO {
  creator: {
    score: number;
    questionCount: number;
    avgRating: number;
    qualifies: boolean;
    rank: number | null;
  };
  accuracy: {
    // % of resolved predictions called correctly — kept distinct from
    // forecastScore per the scoring spec ("accuracy and Brier score must
    // remain separate metrics"), never blended into one number.
    accuracyScore: number;
    // Brier-derived: 100 * (1 - average Brier score). Rewards calibration,
    // not just which side you picked.
    forecastScore: number;
    resolvedVoteCount: number;
    qualifies: boolean;
    rank: number | null;
    forecastRank: number | null;
  };
  isFoundingMember: boolean;
}

export interface PublicProfileDTO extends MyKarmaDTO {
  id: string;
  displayName: string;
  memberSince: string;
}

export interface StreakDTO {
  currentStreak: number;
  longestStreak: number;
  votedToday: boolean;
}

export type PredictionResult = "CORRECT" | "INCORRECT" | "PENDING" | "CANCELLED";

export interface VoteEventDTO {
  id: string;
  direction: VoteDirection;
  confidence: number;
  type: "CREATED" | "UPDATED";
  version: number;
  createdAt: string;
}

export interface PredictionHistoryEntryDTO {
  questionId: string;
  title: string;
  /** How to label the stored YES/NO directions and resolution. */
  outcomes: QuestionOutcomes;
  category: string;
  groupId: string | null;
  groupName: string | null;
  questionStatus: QuestionStatus;
  direction: VoteDirection;
  confidence: number;
  firstCastAt: string;
  lastUpdatedAt: string;
  changeCount: number;
  hotTake: string | null;
  /** 100 × (1 − Brier) for this prediction — null until resolved. */
  score: number | null;
  resolution: Resolution | null;
  resolutionNote: string | null;
  resolutionSourceUrl: string | null;
  result: PredictionResult;
}

export interface QuestionEventDTO {
  id: string;
  type:
    | "CREATED"
    | "APPROVED"
    | "REJECTED"
    | "AUTO_CLOSED"
    | "RESOLVED"
    | "DISPUTE_RAISED"
    | "DISPUTE_UPHELD"
    | "DISPUTE_DISMISSED"
    | "WITHDRAWN";
  actor: PublicUser | null;
  fromStatus: QuestionStatus | null;
  toStatus: QuestionStatus;
  detail: string | null;
  createdAt: string;
}

export interface ChallengeDTO {
  id: string;
  inviteCode: string;
  questionId: string;
  createdAt: string;
  participantCount: number;
}

export interface ChallengePreviewDTO {
  questionId: string;
  questionTitle: string;
  /** How to label the stored YES/NO directions and resolution. */
  outcomes: QuestionOutcomes;
  questionCategory: string;
  questionStatus: QuestionStatus;
  closesAt: string;
  resolution: Resolution | null;
  aggregate: { yesWeightedPct: number; totalVotes: number };
  challengerDisplayName: string;
  challengerVote: { direction: VoteDirection; confidence: number };
  myStatus: ChallengeParticipantStatus | null;
  myVote: MyVote | null;
}

export interface ChallengeParticipantEntryDTO {
  displayName: string;
  status: ChallengeParticipantStatus;
  direction: VoteDirection | null;
  confidence: number | null;
  correct: boolean | null;
  agreesWithChallenger: boolean | null;
}

export interface ChallengeComparisonDTO {
  questionId: string;
  questionTitle: string;
  /** How to label the stored YES/NO directions and resolution. */
  outcomes: QuestionOutcomes;
  questionStatus: QuestionStatus;
  resolution: Resolution | null;
  challenger: {
    displayName: string;
    direction: VoteDirection;
    confidence: number;
    correct: boolean | null;
  };
  participants: ChallengeParticipantEntryDTO[];
}

export interface MyChallengeDTO {
  id: string;
  inviteCode: string;
  questionId: string;
  questionTitle: string;
  questionStatus: QuestionStatus;
  createdAt: string;
  participantCount: number;
  acceptedCount: number;
}

export interface GroupSummaryDTO {
  id: string;
  name: string;
  memberCount: number;
  isOwner: boolean;
  inviteCode: string;
  createdAt: string;
}

export interface GroupMemberDTO {
  userId: string;
  displayName: string;
  role: "OWNER" | "MEMBER";
  joinedAt: string;
}

export interface GroupDetailDTO extends GroupSummaryDTO {
  members: GroupMemberDTO[];
}

export interface GroupPreviewDTO {
  name: string;
  memberCount: number;
  /** Set when the invite was shared from one of the group's questions. */
  question: { id: string; title: string; totalVotes: number } | null;
}

export interface CommentDTO {
  id: string;
  questionId: string;
  author: PublicUser;
  body: string;
  createdAt: string;
  /** Set when this comment is the author's hot take — the pick it came with. */
  hotTake: { direction: VoteDirection; confidence: number } | null;
}

export interface NotificationDTO {
  id: string;
  type: NotificationType;
  questionId: string;
  message: string;
  createdAt: string;
  readAt: string | null;
}

export interface NotificationsResponse {
  notifications: NotificationDTO[];
  unreadCount: number;
}

export interface AdminAnalyticsDTO {
  totalsByStatus: Record<QuestionStatus, number>;
  totalUsers: number;
  totalVotes: number;
  approvalRate: number;
  categoryBreakdown: { category: string; count: number }[];
  mostContested: QuestionSummaryDTO[];
  overdue: QuestionSummaryDTO[];
}

export interface CreatorLeaderboardEntryDTO {
  userId: string;
  displayName: string;
  score: number;
  questionCount: number;
  avgRating: number;
}

export interface AccuracyLeaderboardEntryDTO {
  userId: string;
  displayName: string;
  accuracyScore: number;
  resolvedVoteCount: number;
}

export interface ForecasterLeaderboardEntryDTO {
  userId: string;
  displayName: string;
  forecastScore: number;
  resolvedVoteCount: number;
}

export interface CategoryBreakdownEntryDTO {
  category: string;
  resolvedVoteCount: number;
  correctCount: number;
  accuracyPct: number;
}

export interface CalibrationBucketDTO {
  bucketLabel: string; // e.g. "70-79%"
  count: number;
  avgConfidence: number;
  actualAccuracyPct: number;
}

export type ForecastBadge = "ORACLE" | "CONTRARIAN" | "HOT_STREAK" | "DEEP_THINKER" | "SPECIALIST";

export interface ForecastStatsDTO {
  totalPredictions: number;
  resolvedPredictions: number;
  correctPredictions: number;
  incorrectPredictions: number;
  cancelledPredictions: number;
  accuracyPct: number;
  forecastScore: number;
  categoryBreakdown: CategoryBreakdownEntryDTO[];
  calibration: CalibrationBucketDTO[];
  badges: ForecastBadge[];
}

export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  user: PublicUser;
  needsOnboarding: boolean;
}

/** Returned instead of a session when the account's email still needs a code. */
export interface VerificationRequiredResponse {
  verificationRequired: true;
  email: string;
}

export interface AuthConfigDTO {
  google: boolean;
  /** Cloudflare Turnstile site key; null when bot checks are off (local dev). */
  turnstileSiteKey: string | null;
  /** AI writing help in the Ask wizard is configured. */
  ai: boolean;
}

/** One AI pass over the question page; options are null for Yes/No questions. */
export interface AiEnhanceDTO {
  title: string;
  /** Other wordings of the same question (more specific, more engaging). */
  altTitles: string[];
  description: string;
  optionA: string | null;
  optionB: string | null;
  /** Always in Mitro's fixed "Resolves … if / Source / Void if" format. */
  resolutionCriteria: string;
  /** Suggested voting close (ISO); null when nothing in the question pins a date. */
  closesAt: string | null;
  category: string;
}

export type AiCheckField = "title" | "description" | "options" | "resolutionCriteria" | "closesAt" | "category";

export interface AiCheckIssueDTO {
  field: AiCheckField;
  /** "warning" = likely to cause disputes or rejection; "suggestion" = would make it better. */
  severity: "warning" | "suggestion";
  message: string;
}

export interface AiCheckDTO {
  issues: AiCheckIssueDTO[];
}

export interface LinkedProviderDTO {
  provider: string;
  email: string | null;
  linkedAt: string;
  lastLoginAt: string | null;
}

export interface AccountDTO {
  id: string;
  email: string;
  emailVerified: boolean;
  hasPassword: boolean;
  providers: LinkedProviderDTO[];
  displayName: string;
  preferredLanguage: string | null;
  country: string | null;
  region: string | null;
  interests: string[];
  onboarded: boolean;
  /** Current public profile, so clients can refresh a cached copy (e.g. after a role change). */
  user: PublicUser;
}

export interface SuspiciousSignupDTO {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
  emailVerified: boolean;
  signupIp: string | null;
  riskFlags: string[];
  voteCount: number;
  questionCount: number;
}

export interface QuestionUpdateEvent {
  questionId: string;
  yesWeightedPct: number;
  totalVotes: number;
  snapshot: AggregateSnapshotDTO;
}

export interface QuestionResolvedEvent {
  questionId: string;
  resolution: Resolution;
  resolvedAt: string;
}

export interface ServerToClientEvents {
  "question:update": (payload: QuestionUpdateEvent) => void;
  "question:resolved": (payload: QuestionResolvedEvent) => void;
}

export interface ClientToServerEvents {
  /** `accessToken` is required to join a private group question's room. */
  "question:join": (questionId: string, accessToken?: string | null) => void;
  "question:leave": (questionId: string) => void;
}
