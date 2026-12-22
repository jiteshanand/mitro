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
  ProfileVisibility,
  NotificationCategory,
  EmailDigestFrequency,
  ModerationActionType,
  LeagueState,
} from "./enums.js";
import type { QuestionOutcomes } from "./outcomes.js";

export interface PublicUser {
  id: string;
  displayName: string;
  username?: string | null;
  profileVisible?: boolean;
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
    /** Hidden-votes question under HIDDEN_SPLIT_MIN_VOTES calls: yesWeightedPct is a neutral 50, not the real split. */
    splitHidden?: boolean;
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
  /** Populated on resolved/withdrawn questions so list cards can show outcome & evidence. */
  resolution?: Resolution | null;
  resolvedAt?: string | null;
  resolutionNote?: string | null;
  resolutionSourceUrl?: string | null;
  resolvedByAdmin?: boolean;
  /** The question's own cover photo; null until it's generated (show the category photo). */
  imageUrl: string | null;
  reactions: Record<ReactionKey, number>;
  myReactions: ReactionKey[];
  /** Initials of the most recent voters, newest first (at most 3). Never their picks. */
  voterInitials: string[];
  /** The newest hot take, shown as the card's quote. */
  featuredTake: FeaturedTakeDTO | null;
  /** Set on flash rooms (15m–3h questions): the room's length in minutes. */
  flashMinutes: number | null;
  /** Real server-computed social proof for live flash rooms (never fabricated). */
  flashPulse?: {
    callsLast5m: number;
    swingSinceOpen: number;
  } | null;
  league: QuestionLeagueDTO | null;
  /** e.g. "RCB vs MI · Chinnaswamy". */
  matchFixture: string | null;
  /** Circle questions only: voter names, avatars and the picks behind hot takes are withheld right now. */
  hiddenVotes: boolean;
  /** Hidden picks open up once voting closes (otherwise they stay secret for good). */
  revealVotesAtClose: boolean;
  /** Picks were hidden while voting was open and are now revealed. */
  votesRevealed: boolean;
}

export interface QuestionLeagueDTO {
  id: string;
  slug: string;
  shortName: string;
}

export interface LeagueDTO {
  id: string;
  slug: string;
  shortName: string;
  name: string;
  category: string;
  season: string | null;
  tagline: string | null;
  state: LeagueState;
  seasonStartAt: string | null;
  seasonEndAt: string | null;
  isActive: boolean;
  sortOrder: number;
  /** Public questions in this league still open for calls. */
  openQuestionCount: number;
  /** Public resolved questions in this league (used to hide empty off-season archives). */
  resolvedQuestionCount: number;
  /** Soonest close time among open questions in this league. */
  nextCloseAt: string | null;
  isFollowing?: boolean;
  followerCount?: number;
}

export interface LeagueDetailDTO extends LeagueDTO {
  stats: {
    activeCalls: number;
    totalVotes: number;
    /** Open questions here the viewer has called; 0 when logged out. */
    myPicks: number;
  };
}

/** Ranked by points, then hit rate, then average confidence, then who called first. */
export interface StandingDTO {
  rank: number;
  userId: string;
  displayName: string;
  username?: string | null;
  profileVisible?: boolean;
  earlySample?: boolean;
  points: number;
  resolvedCalls: number;
  hits: number;
  hitRatePct: number;
  avgConfidence: number;
}
export type LeagueStandingDTO = StandingDTO;

export type ReactionKey = "fire" | "target" | "popcorn";

export interface FeaturedTakeDTO {
  authorName: string;
  direction: VoteDirection;
  body: string;
}

export interface QuestionDetailDTO extends QuestionSummaryDTO {
  description: string;
  resolutionCriteria: string;
  resolution: Resolution | null;
  resolvedAt: string | null;
  resolutionNote: string | null;
  resolutionSourceUrl: string | null;
  resolutionSourceDate?: string | null;
  rejectionReason: string | null;
  myRating: number | null;
  /** True when the viewer owns this question's private group — they can
   * resolve, withdraw, and delete comments on it. */
  viewerIsGroupOwner: boolean;
  /** How many locked-in predictions matched the resolution — null until resolved. */
  outcome: { correctCount: number; totalCount: number } | null;
  /** The viewer's resolution score (100 × (1 − Brier)) — null until resolved. */
  myScore: number | null;
  /** Forecast points the viewer earned here — null until resolved. */
  myPoints: number | null;
  /** Crowd share on the viewer's side when they picked it; kept while they stay on that side. */
  myCrowdPct: number | null;
  /** Yes-weighted % roughly seven days ago (or at the first snapshot), for the "+N% over 7d" line. */
  weekAgoYesPct: number | null;
}

export interface MyQuestionDTO extends QuestionSummaryDTO {
  resolution: Resolution | null;
  resolutionNote: string | null;
  resolutionSourceUrl: string | null;
  resolutionSourceDate?: string | null;
  rejectionReason: string | null;
}

export interface ResolutionAuditLogDTO {
  id: string;
  questionId: string;
  questionTitle: string;
  resolverId: string;
  resolverName: string;
  outcome: "YES" | "NO" | "VOID";
  previousOutcome: string | null;
  evidence: string;
  sourceUrl: string | null;
  sourceDate: string | null;
  resolverNote: string | null;
  disputeId: string | null;
  createdAt: string;
}

export interface ResolutionQueueItemDTO {
  id: string;
  title: string;
  type: QuestionType;
  optionA: string | null;
  optionB: string | null;
  category: string;
  status: QuestionStatus;
  resolutionCriteria: string;
  closesAt: string;
  overdueMinutes: number;
  callsCount: number;
  flashMinutes: number | null;
  league: { id: string; slug: string; shortName: string } | null;
  audience: "public" | "league" | "flash";
  creatorCallCount: number;
  disputeCount: number;
  sensitiveCategory: boolean;
}

export interface ResolutionQueueResponseDTO {
  counts: {
    totalOverdue: number;
    oldestOverdueMinutes: number | null;
    resolvedToday: number;
    medianResolutionMinutes: number | null;
  };
  items: ResolutionQueueItemDTO[];
}

export interface ResolutionMetricsBucketDTO {
  label: string;
  count: number;
  medianMinutes: number;
  p95Minutes: number;
}

export interface ResolutionMetricsDTO {
  overall: ResolutionMetricsBucketDTO | null;
  byCategory: ResolutionMetricsBucketDTO[];
  byFormat: ResolutionMetricsBucketDTO[];
}

export type FounderWindow = "today" | "7d" | "28d" | "90d" | "all";

export interface FounderFunnelStepDTO {
  step: string;
  count: number;
  pctOfTop: number | null;
  pctOfPrev: number | null;
  note?: string;
}

export interface FounderDailyPointDTO {
  date: string;
  signups: number;
  firstCalls: number;
  calls: number;
  shares: number;
  circleJoins: number;
}

export interface FounderRetentionCellDTO {
  day: "D1" | "D3" | "D7" | "D14" | "D28";
  mature: boolean;
  returned: number;
  eligible: number;
  pct: number | null;
}

export interface FounderRetentionRowDTO {
  cohortLabel: string;
  cohortSize: number;
  cells: FounderRetentionCellDTO[];
}

export interface FounderDashboardDTO {
  window: FounderWindow;
  generatedAt: string;
  previousPeriod: {
    signups: number;
    callsMade: number;
    questionsResolved: number;
    shareClicks: number;
  } | null;
  kpis: {
    signups: number;
    activatedEver: number;
    activatedUnder60s: number;
    activationRatePct: number | null;
    activationUnder60sPct: number | null;
    starterCallsMade: number;
    dau: number;
    wau: number;
    callsMade: number;
    callsPerActiveUser: number | null;
    questionsCreated: number;
    questionsResolved: number;
    medianMinutesToResolve: number | null;
    medianHoursToResolve: number | null;
    overdueBacklog: number;
    flashViews: number;
    flashCalls: number;
    flashCallEvents: number;
    flashViewToCallPct: number | null;
    flashSharePct: number | null;
    trackedVisitors: number;
    avgQuestionQuality: number | null;
    ratedQuestionCount: number;
  };
  viral: {
    shareClicks: number;
    shareLandings: number;
    inviteLandings: number;
    inviteJoins: number;
    signupsFromShareOrInvite: number;
    viralCoeffEstimate: number | null;
  };
  funnel: FounderFunnelStepDTO[];
  dailyTrend: FounderDailyPointDTO[];
  retention: {
    d1Eligible: number;
    d1Returned: number;
    d1Pct: number | null;
    d1CohortLabel: string;
    d1ImmatureCount: number;
    d7Eligible: number;
    d7Returned: number;
    d7Pct: number | null;
    d7CohortLabel: string;
    d7ImmatureCount: number;
  };
  retentionHeatmap: FounderRetentionRowDTO[];
  overdueBuckets: { bucket: "<24h" | "1-3d" | "3-7d" | ">7d"; count: number }[];
  qualityDistribution: { stars: number; count: number }[];
  flashFunnel: { step: string; count: number }[];
  circlesHealth: {
    totalCircles: number;
    activeCircles: number;
    activeCirclesPct: number | null;
    avgMembersPerCircle: number | null;
    questionsPerCircle: number | null;
    circlesCreatedInWindow: number;
  };
  topCategories: { category: string; calls: number }[];
  trustOps: {
    reportsSubmitted: number;
    reportsReviewed: number;
    autoHides: number;
    disputesOpened: number;
    overdueBacklog: number;
  };
}

export interface DisputeDTO {
  id: string;
  questionId: string;
  questionTitle: string;
  /** How to label the stored YES/NO directions and resolution. */
  outcomes: QuestionOutcomes;
  raisedBy: PublicUser;
  reason: string;
  evidenceUrl: string | null;
  status: DisputeStatus;
  adminNote: string | null;
  currentResolution: Resolution | null;
  latestAudit?: ResolutionAuditLogDTO | null;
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

export interface ProfilePrivacyDTO {
  username: string | null;
  profileVisibility: ProfileVisibility;
  showCity: boolean;
  showRecentResolved: boolean;
  showOpenCalls: boolean;
  showCirclesCount: boolean;
}

export interface ProfileRecentCallDTO {
  questionId: string;
  title: string;
  category: string;
  outcome: Resolution;
  outcomeLabel: string;
  userDirection: VoteDirection;
  userPickLabel: string;
  correct: boolean;
  points: number | null;
  resolvedAt: string;
}

export interface ProfileOpenCallDTO {
  questionId: string;
  title: string;
  category: string;
  direction: VoteDirection;
  pickLabel: string;
  closesAt: string;
}

export interface ProfileTrackRecordDTO {
  totalCalls: number;
  resolvedCalls: number;
  correctCalls: number;
  hitRate: number | null;
  points: number;
  currentStreak: number;
  bestCategory: string | null;
  avgConfidence: number | null;
  calibrationNote: string | null;
  badges: string[];
}

export interface PublicProfileDTO extends MyKarmaDTO {
  id: string;
  displayName: string;
  username: string | null;
  memberSince: string;
  /** Set when the viewer cannot access this profile (`PRIVATE` or `MEMBERS_ONLY`). */
  restricted?: "PRIVATE" | "MEMBERS_ONLY";
  profileVisibility?: ProfileVisibility;
  city?: string | null;
  language?: string | null;
  circlesCount?: number | null;
  followerCount?: number;
  followingCount?: number;
  isFollowing?: boolean;
  trackRecord?: ProfileTrackRecordDTO;
  recentResolvedCalls?: ProfileRecentCallDTO[];
  openCalls?: ProfileOpenCallDTO[];
}

export interface StreakDTO {
  currentStreak: number;
  longestStreak: number;
  votedToday: boolean;
  /** Questions called since Monday 00:00 IST. */
  weeklyCalls: number;
  /** Calls needed in a week to rank on the weekly board. */
  weeklyTarget: number;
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
  openQuestionCount: number;
  /** Up to 4, owner first. */
  memberInitials: string[];
}

export interface GroupMemberDTO {
  userId: string;
  displayName: string;
  role: "OWNER" | "MEMBER";
  joinedAt: string;
  /** Points from this circle's resolved questions only. */
  points: number;
  resolvedCalls: number;
  hits: number;
}

export interface GroupDetailDTO extends GroupSummaryDTO {
  members: GroupMemberDTO[];
}

export interface GroupPreviewDTO {
  name: string;
  memberCount: number;
  /** The first few members, oldest first. */
  memberInitials: string[];
  /** Whoever shared the link (by referral code) if they're a member, else the owner. */
  inviterName: string | null;
  /** Set when the invite was shared from one of the group's questions. */
  question: { id: string; title: string; totalVotes: number } | null;
  /** True when the authenticated viewer is already a member (or owner) of this circle. */
  alreadyMember?: boolean;
  /** Set only when `alreadyMember` is true so the UI can link directly to `/groups/:id`. */
  groupId?: string;
}

export interface CommentDTO {
  id: string;
  questionId: string;
  author: PublicUser;
  body: string;
  createdAt: string;
  /** Set when this comment is the author's hot take — the pick it came with. */
  hotTake: { direction: VoteDirection; confidence: number } | null;
  upvotes: number;
  myUpvoted: boolean;
}

export interface NotificationDTO {
  id: string;
  type: NotificationType;
  category: NotificationCategory;
  title: string;
  questionId: string | null;
  groupId: string | null;
  groupName?: string | null;
  deepLink: string;
  message: string;
  createdAt: string;
  readAt: string | null;
}

export interface CircleMuteDTO {
  groupId: string;
  name: string;
  muted: boolean;
}

export interface NotificationPrefsDTO {
  notifyInApp: boolean;
  notifyResults: boolean;
  notifyFlash: boolean;
  notifyClosingSoon: boolean;
  notifyCircles: boolean;
  notifyCircleWeekly: boolean;
  notifySocial: boolean;
  notifyMilestones: boolean;
  notifySystem: boolean;
  emailDigest: EmailDigestFrequency;
  quietHoursStart: string;
  quietHoursEnd: string;
  circles?: CircleMuteDTO[];
}

export interface NotificationAuditRowDTO {
  id: string;
  type: NotificationType;
  userId: string;
  recipientName: string;
  createdAt: string;
  readAt: string | null;
  deepLink: string;
}

export interface NotificationsResponse {
  notifications: NotificationDTO[];
  unreadCount: number;
}

export interface BlockedMutedUserDTO {
  userId: string;
  displayName: string;
  username: string | null;
  createdAt: string;
}

export interface SafetyListDTO {
  blocked: BlockedMutedUserDTO[];
  muted: BlockedMutedUserDTO[];
}

export interface GroupedReportDTO {
  targetType: ReportTargetType;
  targetId: string;
  targetUrl: string | null;
  reporterCount: number;
  reasonMix: Record<string, number>;
  severity: "HIGH" | "MEDIUM" | "NORMAL";
  oldestCreatedAt: string;
  overdue: boolean;
  snapshot: Record<string, unknown> | null;
  currentContent: string | null;
  isHidden: boolean;
  hasOpenDispute: boolean;
  notes: string[];
  author: {
    id: string;
    displayName: string;
    createdAt: string;
    totalCalls: number;
    points: number;
    priorReports: number;
    priorActions: number;
    suspendedUntil: string | null;
  } | null;
}

export interface ModerationAuditDTO {
  id: string;
  adminName: string;
  targetType: ReportTargetType;
  targetId: string;
  targetAuthorId: string | null;
  action: ModerationActionType;
  reasonCode: string;
  note: string | null;
  createdAt: string;
}

export interface AdminAnalyticsDTO {
  totalsByStatus: Record<QuestionStatus, number>;
  totalUsers: number;
  totalVotes: number;
  approvalRate: number;
  categoryBreakdown: { category: string; count: number }[];
  mostContested: QuestionSummaryDTO[];
  overdue: QuestionSummaryDTO[];
  funnel?: {
    last7d: Record<string, number>;
    total: Record<string, number>;
  };
}

export interface CreatorLeaderboardEntryDTO {
  userId: string;
  displayName: string;
  username?: string | null;
  profileVisible?: boolean;
  score: number;
  questionCount: number;
  avgRating: number;
}

export interface AccuracyLeaderboardEntryDTO {
  userId: string;
  displayName: string;
  username?: string | null;
  profileVisible?: boolean;
  accuracyScore: number;
  resolvedVoteCount: number;
}

export interface ForecasterLeaderboardEntryDTO {
  userId: string;
  displayName: string;
  username?: string | null;
  profileVisible?: boolean;
  forecastScore: number;
  resolvedVoteCount: number;
}

export interface PointsLeaderboardEntryDTO {
  userId: string;
  displayName: string;
  username?: string | null;
  profileVisible?: boolean;
  points: number;
  resolvedVoteCount: number;
  correctCount: number;
}

/** One line of a question's public Activity tab. Votes are anonymous unless
 * the voter posted a hot take, which already names their side. */
export interface QuestionActivityDTO {
  id: string;
  kind: "STATUS" | "VOTE" | "HOT_TAKE";
  actorName: string | null;
  text: string;
  detail: string | null;
  createdAt: string;
}

/** One member's pick on a circle question, listed once voting is over. */
export interface CircleCallDTO {
  userId: string;
  displayName: string;
  direction: VoteDirection;
  confidence: number;
  /** null until resolved. */
  correct: boolean | null;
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
  splitHidden?: boolean;
  /** Null while a hidden-votes split is withheld, so the chart gets no point that gives a pick away. */
  snapshot: AggregateSnapshotDTO | null;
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

/** A circle's "best predictor this week" race: points from circle questions resolved Monday–Sunday IST. */
export interface CircleChallengeDTO {
  weekStartsAt: string;
  weekEndsAt: string;
  standings: StandingDTO[];
  /** Open circle questions closing before the week ends — what's still up for grabs. */
  closingThisWeek: number;
  lastWeek: { startsAt: string; champion: StandingDTO | null };
  /** Signed token for the public aggregates-only weekly standings page (never grants join access). */
  shareToken?: string;
}

/** Public aggregates-only weekly standings summary for a private circle. Zero member names, scores, or invite codes. */
export interface PublicCircleStandingsDTO {
  weekStartsAt: string;
  weekEndsAt: string;
  totalMembers: number;
  activePlayers: number;
  leadMargin: number | null;
  closingThisWeek: number;
  openQuestions?: number;
  resolvedThisWeek: number;
  hasLastWeekChampion: boolean;
}
