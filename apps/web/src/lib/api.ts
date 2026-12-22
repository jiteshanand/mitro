import type {
  AiCheckDTO,
  AiDraftInput,
  AiEnhanceDTO,
  MyVote,
  AuthResponse,
  QuestionSummaryDTO,
  QuestionDetailDTO,
  QuestionQuality,
  FounderDashboardDTO,
  FounderWindow,
  ResolutionAuditLogDTO,
  ResolutionMetricsDTO,
  ResolutionQueueResponseDTO,
  AggregateSnapshotDTO,
  RegisterInput,
  LoginInput,
  CreateQuestionInput,
  UpdateQuestionInput,
  CastVoteInput,
  Resolution,
  CreatorLeaderboardEntryDTO,
  AccuracyLeaderboardEntryDTO,
  CommentDTO,
  NotificationsResponse,
  NotificationAuditRowDTO,
  NotificationPrefsDTO,
  GroupedReportDTO,
  ModerationAuditDTO,
  ModerationGroupActionInput,
  SafetyListDTO,
  AdminAnalyticsDTO,
  DisputeDTO,
  ReportDTO,
  ReportTargetType,
  MyQuestionDTO,
  MyKarmaDTO,
  StreakDTO,
  PublicProfileDTO,
  ProfilePrivacyDTO,
  GroupSummaryDTO,
  GroupDetailDTO,
  PublicCircleStandingsDTO,
  GroupPreviewDTO,
  CreateGroupInput,
  QuestionEventDTO,
  PredictionHistoryEntryDTO,
  VoteEventDTO,
  ForecasterLeaderboardEntryDTO,
  ForecastStatsDTO,
  ReferralStatsDTO,
  ChallengeDTO,
  ChallengePreviewDTO,
  ChallengeComparisonDTO,
  MyChallengeDTO,
  VerificationRequiredResponse,
  VerifyEmailInput,
  EmailOnlyInput,
  ResetPasswordInput,
  AuthConfigDTO,
  AccountDTO,
  OnboardingInput,
  PublicUser,
  SuspiciousSignupDTO,
  ReactionKey,
  QuestionActivityDTO,
  CircleCallDTO,
  CircleChallengeDTO,
  PointsLeaderboardEntryDTO,
  SiteSettingsDTO,
  UpdateSiteSettingsInput,
  LeagueDTO,
  LeagueDetailDTO,
  LeagueStandingDTO,
  StandingDTO,
  LeagueInput,
  UpdateLeagueInput,
} from "@mitro/shared";
import { resolveApiBase } from "./apiBase.js";

const API_BASE = resolveApiBase();

let accessToken: string | null = localStorage.getItem("accessToken");
let refreshToken: string | null = localStorage.getItem("refreshToken");

export function setTokens(tokens: { accessToken: string; refreshToken?: string } | null) {
  accessToken = tokens?.accessToken ?? null;
  refreshToken = tokens?.refreshToken ?? refreshToken;
  if (accessToken) localStorage.setItem("accessToken", accessToken);
  else localStorage.removeItem("accessToken");
  if (tokens?.refreshToken) localStorage.setItem("refreshToken", tokens.refreshToken);
  if (!tokens) localStorage.removeItem("refreshToken");
}

export function getAccessToken(): string | null {
  return accessToken;
}

/** A non-2xx response; `body` keeps any extra fields (e.g. verificationRequired, retryAfter). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: { error?: string; verificationRequired?: boolean; email?: string; retryAfter?: number },
  ) {
    super(body.error ?? "Request failed");
  }
}

async function request<T>(path: string, options: RequestInit = {}, retry = true): Promise<T> {
  const headers = new Headers(options.headers);
  // Body-less mutations must still carry a JSON body: through a proxy (e.g. the
  // Cloudflare tunnel) an empty POST can arrive looking like it has a body of
  // no declared type, which Fastify rejects with 415.
  const method = (options.method ?? "GET").toUpperCase();
  if (!options.body && method !== "GET" && method !== "HEAD") options = { ...options, body: "{}" };
  if (options.body) headers.set("Content-Type", "application/json");
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });

  if (res.status === 401 && retry && refreshToken) {
    const refreshed = await fetch(`${API_BASE}/auth/refresh`, {
      method: "POST",
      headers: { Authorization: `Bearer ${refreshToken}`, "Content-Type": "application/json" },
      body: "{}",
    });
    if (refreshed.ok) {
      const data = (await refreshed.json()) as { accessToken: string };
      setTokens({ accessToken: data.accessToken });
      return request<T>(path, options, false);
    }
    // Both the access token and the refresh token are dead (e.g. the server's signing
    // secret changed, or the refresh token itself expired) — there's no way back short
    // of a fresh login. Clear local session state and let the UI react, rather than
    // leaving the user looking logged-in while every authenticated call 401s.
    setTokens(null);
    window.dispatchEvent(new Event("mitro:session-expired"));
    throw new Error("Your session has expired. Please log in again.");
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiError(res.status, body);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

// An API that predates reactions/points omits these fields; render them as empty rather than crash.
function withSocialDefaults<T extends QuestionSummaryDTO>(q: T): T {
  return {
    ...q,
    reactions: q.reactions ?? { fire: 0, target: 0, popcorn: 0 },
    myReactions: q.myReactions ?? [],
    voterInitials: q.voterInitials ?? [],
    featuredTake: q.featuredTake ?? null,
    league: q.league ?? null,
    matchFixture: q.matchFixture ?? null,
    hiddenVotes: q.hiddenVotes ?? false,
    revealVotesAtClose: q.revealVotesAtClose ?? false,
    votesRevealed: q.votesRevealed ?? false,
  };
}

function withGroupDefaults<T extends GroupSummaryDTO>(g: T): T {
  return { ...g, openQuestionCount: g.openQuestionCount ?? 0, memberInitials: g.memberInitials ?? [] };
}

const withMemberStats = (g: GroupDetailDTO): GroupDetailDTO => ({
  ...withGroupDefaults(g),
  members: g.members.map((m) => ({ ...m, points: m.points ?? 0, resolvedCalls: m.resolvedCalls ?? 0, hits: m.hits ?? 0 })),
});

function withDetailDefaults(q: QuestionDetailDTO): QuestionDetailDTO {
  return { ...withSocialDefaults(q), myPoints: q.myPoints ?? null, myCrowdPct: q.myCrowdPct ?? null, weekAgoYesPct: q.weekAgoYesPct ?? null };
}

const withUpvoteDefaults = (c: CommentDTO): CommentDTO => ({ ...c, upvotes: c.upvotes ?? 0, myUpvoted: c.myUpvoted ?? false });

export const api = {
  register: (input: RegisterInput) =>
    request<VerificationRequiredResponse>("/auth/register", { method: "POST", body: JSON.stringify(input) }),
  login: (input: LoginInput) =>
    request<AuthResponse>("/auth/login", { method: "POST", body: JSON.stringify(input) }),
  verifyEmail: (input: VerifyEmailInput) =>
    request<AuthResponse>("/auth/verify-email", { method: "POST", body: JSON.stringify(input) }),
  resendVerification: (email: string) =>
    request<{ ok: true }>("/auth/verify-email/resend", { method: "POST", body: JSON.stringify({ email }) }),
  forgotPassword: (input: EmailOnlyInput) =>
    request<{ ok: true }>("/auth/password/forgot", { method: "POST", body: JSON.stringify(input) }),
  resetPassword: (input: ResetPasswordInput) =>
    request<AuthResponse>("/auth/password/reset", { method: "POST", body: JSON.stringify(input) }),
  getAuthConfig: () => request<AuthConfigDTO>("/auth/providers"),
  exchangeOAuthCode: (code: string) =>
    request<AuthResponse>("/auth/oauth/exchange", { method: "POST", body: JSON.stringify({ code }) }),
  getAccount: () => request<AccountDTO>("/me/account"),
  saveProfile: (input: OnboardingInput) =>
    request<{ account: AccountDTO; user: PublicUser }>("/me/profile", { method: "PUT", body: JSON.stringify(input) }),
  startGoogleLink: () => request<{ link: string }>("/me/providers/google/link", { method: "POST" }),
  unlinkProvider: (provider: string) => request<AccountDTO>(`/me/providers/${provider}`, { method: "DELETE" }),
  sendPasswordCode: () => request<{ email: string }>("/me/password/code", { method: "POST" }),
  listSuspiciousSignups: () => request<SuspiciousSignupDTO[]>("/admin/signups/suspicious"),

  listQuestions: (
    params: { status?: string; category?: string; search?: string; sort?: string; authorId?: string; league?: string } = {},
  ) => {
    const qs = new URLSearchParams(params as Record<string, string>).toString();
    return request<QuestionSummaryDTO[]>(`/questions${qs ? `?${qs}` : ""}`).then((list) => list.map(withSocialDefaults));
  },
  listStarterQuestions: (interests?: string[]) => {
    const qs = interests && interests.length > 0 ? `?interests=${encodeURIComponent(interests.join(","))}` : "";
    return request<QuestionSummaryDTO[]>(`/questions/starter${qs}`).then((list) => list.map(withSocialDefaults));
  },
  getCategories: () => request<string[]>("/categories"),
  getMyQuestions: () => request<MyQuestionDTO[]>("/questions/mine"),
  getQuestion: (id: string) => request<QuestionDetailDTO>(`/questions/${id}`).then(withDetailDefaults),
  getHistory: (id: string, range: string = "24h") =>
    request<AggregateSnapshotDTO[]>(`/questions/${id}/history?range=${range}`),
  getQuestionEvents: (id: string) => request<QuestionEventDTO[]>(`/questions/${id}/events`),
  getQuestionActivity: (id: string) => request<QuestionActivityDTO[]>(`/questions/${id}/activity`),
  getCircleCalls: (id: string) => request<{ calls: CircleCallDTO[] }>(`/questions/${id}/calls`).then((r) => r.calls),
  getMyPredictions: () => request<PredictionHistoryEntryDTO[]>("/users/me/predictions"),
  getVoteHistory: (id: string) => request<VoteEventDTO[]>(`/questions/${id}/vote-history`),
  createQuestion: (input: CreateQuestionInput & { groupId?: string }) =>
    request<{ id: string; status: string }>("/questions", { method: "POST", body: JSON.stringify(input) }),
  aiEnhanceQuestion: (draft: AiDraftInput) =>
    request<AiEnhanceDTO>("/ai/question/enhance", { method: "POST", body: JSON.stringify(draft) }),
  aiCheckQuestion: (draft: AiDraftInput) =>
    request<AiCheckDTO>("/ai/question/check", { method: "POST", body: JSON.stringify(draft) }),
  resolveOwnQuestion: (id: string, resolution: Resolution, sourceUrl?: string, note?: string) =>
    request(`/questions/${id}/resolve`, { method: "POST", body: JSON.stringify({ resolution, sourceUrl, note }) }),
  updateQuestion: (id: string, input: Partial<UpdateQuestionInput>) =>
    request<QuestionDetailDTO>(`/questions/${id}`, { method: "PATCH", body: JSON.stringify(input) }).then(withDetailDefaults),
  withdrawQuestion: (id: string) =>
    request<{ id: string; status: string }>(`/questions/${id}/withdraw`, { method: "POST" }),
  castVote: (id: string, input: CastVoteInput) =>
    request<{ aggregate: QuestionSummaryDTO["aggregate"]; myVote: MyVote; commentCount: number }>(`/questions/${id}/vote`, {
      method: "POST",
      body: JSON.stringify(input),
    }),

  approveQuestion: (id: string) => request(`/admin/questions/${id}/approve`, { method: "POST" }),
  regenerateQuestionImage: (id: string) => request(`/admin/questions/${id}/image/regenerate`, { method: "POST" }),
  removeQuestionImage: (id: string) => request(`/admin/questions/${id}/image/remove`, { method: "POST" }),
  rejectQuestion: (id: string, reason: string) =>
    request(`/admin/questions/${id}/reject`, { method: "POST", body: JSON.stringify({ reason }) }),
  resolveQuestion: (
    id: string,
    resolution: Resolution,
    sourceUrl?: string,
    note?: string,
    opts?: { sourceDate?: string; resolverNote?: string; criteriaConfirmed?: boolean },
  ) =>
    request(`/admin/questions/${id}/resolve`, {
      method: "POST",
      body: JSON.stringify({
        resolution,
        sourceUrl,
        note,
        sourceDate: opts?.sourceDate ?? new Date().toISOString().slice(0, 10),
        resolverNote: opts?.resolverNote,
        criteriaConfirmed: opts?.criteriaConfirmed,
      }),
    }),
  voidQuestion: (
    id: string,
    body: { reason: string; sourceUrl?: string; sourceDate?: string; resolverNote?: string },
  ) =>
    request<{ id: string; status: "VOID" }>(`/admin/questions/${id}/void`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  getAdminResolutions: (params?: { category?: string; scope?: string; ageBucket?: string; disputed?: string }) => {
    const qs = new URLSearchParams();
    if (params?.category) qs.set("category", params.category);
    if (params?.scope && params.scope !== "all") qs.set("scope", params.scope);
    if (params?.ageBucket && params.ageBucket !== "all") qs.set("ageBucket", params.ageBucket);
    if (params?.disputed) qs.set("disputed", params.disputed);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<ResolutionQueueResponseDTO>(`/admin/resolutions${suffix}`);
  },
  getResolutionAudit: (questionId?: string) =>
    request<ResolutionAuditLogDTO[]>(`/admin/resolutions/audit${questionId ? `?questionId=${encodeURIComponent(questionId)}` : ""}`),
  getResolutionMetrics: () => request<ResolutionMetricsDTO>("/admin/resolutions/metrics"),

  disputeQuestion: (id: string, reason: string, evidenceUrl?: string) =>
    request<{ id: string; status: string }>(`/questions/${id}/dispute`, {
      method: "POST",
      body: JSON.stringify({ reason, ...(evidenceUrl ? { evidenceUrl } : {}) }),
    }),
  submitReport: (targetType: ReportTargetType, targetId: string, reason: string) =>
    request<{ id: string; status: string }>("/reports", {
      method: "POST",
      body: JSON.stringify({ targetType, targetId, reason }),
    }),

  listDisputes: () => request<DisputeDTO[]>("/admin/disputes"),
  upholdDispute: (id: string, resolution: Resolution, sourceUrl?: string, note?: string) =>
    request(`/admin/disputes/${id}/uphold`, { method: "POST", body: JSON.stringify({ resolution, sourceUrl, note }) }),
  dismissDispute: (id: string, adminNote?: string) =>
    request(`/admin/disputes/${id}/dismiss`, { method: "POST", body: JSON.stringify({ adminNote }) }),

  listReports: (status: string = "PENDING") => request<ReportDTO[]>(`/admin/reports?status=${status}`),
  dismissReport: (id: string) => request(`/admin/reports/${id}/dismiss`, { method: "POST", body: "{}" }),
  actionReport: (id: string) => request(`/admin/reports/${id}/action`, { method: "POST", body: "{}" }),

  rateQuestion: (id: string, rating: number) =>
    request<{ quality: QuestionQuality }>(`/questions/${id}/rating`, {
      method: "POST",
      body: JSON.stringify({ rating }),
    }),

  getCreatorLeaderboard: (range: "all" | "week" = "all") =>
    request<CreatorLeaderboardEntryDTO[]>(`/leaderboard/creators?range=${range}`),
  getAccuracyLeaderboard: (range: "all" | "week" = "all") =>
    request<AccuracyLeaderboardEntryDTO[]>(`/leaderboard/accuracy?range=${range}`),
  getForecasterLeaderboard: () => request<ForecasterLeaderboardEntryDTO[]>("/leaderboard/forecaster"),
  getPointsLeaderboard: (range: "all" | "week" = "all") =>
    request<PointsLeaderboardEntryDTO[]>(`/leaderboard/points?range=${range}`),
  getCategoryLeaderboard: (category: string) =>
    request<AccuracyLeaderboardEntryDTO[]>(`/leaderboard/category/${encodeURIComponent(category)}`),
  getMyKarma: () => request<MyKarmaDTO>("/leaderboard/me"),
  getMyStreak: () => request<StreakDTO>("/users/me/streak"),
  getPublicProfile: (userId: string) => request<PublicProfileDTO>(`/users/${encodeURIComponent(userId)}/public-profile`),
  getMyPrivacy: () => request<ProfilePrivacyDTO>("/users/me/privacy"),
  updateMyPrivacy: (body: Partial<ProfilePrivacyDTO>) =>
    request<ProfilePrivacyDTO>("/users/me/privacy", { method: "PATCH", body: JSON.stringify(body) }),
  followUser: (userId: string) =>
    request<{ following: boolean; followerCount: number }>(`/users/${encodeURIComponent(userId)}/follow`, { method: "POST" }),
  unfollowUser: (userId: string) =>
    request<{ following: boolean; followerCount: number }>(`/users/${encodeURIComponent(userId)}/follow`, { method: "DELETE" }),
  getMyForecastStats: () => request<ForecastStatsDTO>("/users/me/forecast-stats"),
  getMyReferrals: () => request<ReferralStatsDTO>("/users/me/referrals"),

  createChallenge: (questionId: string) =>
    request<ChallengeDTO>(`/questions/${questionId}/challenges`, { method: "POST" }),
  getMyChallenges: () => request<MyChallengeDTO[]>("/users/me/challenges"),
  getChallengePreview: (code: string) => request<ChallengePreviewDTO>(`/challenges/${code}`),
  acceptChallenge: (code: string) => request<{ status: string }>(`/challenges/${code}/accept`, { method: "POST" }),
  declineChallenge: (code: string) => request<{ status: string }>(`/challenges/${code}/decline`, { method: "POST" }),
  getChallengeComparison: (code: string) => request<ChallengeComparisonDTO>(`/challenges/${code}/comparison`),
  getForecastStats: (userId: string) => request<ForecastStatsDTO>(`/users/${userId}/forecast-stats`),

  getComments: (questionId: string) =>
    request<CommentDTO[]>(`/questions/${questionId}/comments`).then((list) => list.map(withUpvoteDefaults)),
  toggleCommentUpvote: (questionId: string, commentId: string) =>
    request<{ upvotes: number; myUpvoted: boolean }>(`/questions/${questionId}/comments/${commentId}/upvote`, {
      method: "POST",
    }),
  postComment: (questionId: string, body: string) =>
    request<CommentDTO>(`/questions/${questionId}/comments`, { method: "POST", body: JSON.stringify({ body }) }).then(
      withUpvoteDefaults,
    ),
  deleteComment: (questionId: string, commentId: string) =>
    request<void>(`/questions/${questionId}/comments/${commentId}`, { method: "DELETE" }),

  followQuestion: (questionId: string) =>
    request<{ isFollowing: boolean }>(`/questions/${questionId}/follow`, { method: "POST" }),
  toggleReaction: (questionId: string, kind: ReactionKey) =>
    request<{ reactions: Record<ReactionKey, number>; myReactions: ReactionKey[] }>(
      `/questions/${questionId}/reactions/${kind}`,
      { method: "POST", body: "{}" },
    ),
  unfollowQuestion: (questionId: string) =>
    request<{ isFollowing: boolean }>(`/questions/${questionId}/follow`, { method: "DELETE" }),

  getNotifications: (filter?: string, limit?: number) => {
    const qs = new URLSearchParams();
    if (filter && filter !== "ALL") qs.set("filter", filter);
    if (limit) qs.set("limit", String(limit));
    const q = qs.toString();
    return request<NotificationsResponse>(`/notifications${q ? `?${q}` : ""}`);
  },
  markNotificationRead: (id: string) =>
    request<{ ok: boolean; unreadCount: number }>(`/notifications/${id}/read`, { method: "POST" }),
  markNotificationsRead: () => request<{ ok: boolean; unreadCount: number }>("/notifications/read-all", { method: "POST" }),
  clearReadNotifications: () => request<{ ok: boolean; deletedCount: number }>("/notifications/read", { method: "DELETE" }),
  getNotificationPrefs: () => request<NotificationPrefsDTO>("/notifications/preferences"),
  updateNotificationPrefs: (body: Partial<NotificationPrefsDTO>) =>
    request<NotificationPrefsDTO>("/notifications/preferences", { method: "PATCH", body: JSON.stringify(body) }),
  muteCircleNotifications: (groupId: string, muted: boolean) =>
    request<{ ok: boolean; groupId: string; muted: boolean }>(`/notifications/circles/${groupId}/mute`, {
      method: "PATCH",
      body: JSON.stringify({ muted }),
    }),
  nudgeCircle: (groupId: string) =>
    request<{ ok: boolean; sentCount: number }>(`/groups/${groupId}/nudge`, { method: "POST" }),
  getAdminNotificationAudit: () => request<{ rows: NotificationAuditRowDTO[] }>("/admin/notifications/audit"),
  getSafetyBlocked: () => request<SafetyListDTO>("/safety/blocked"),
  createReport: (body: { targetType: string; targetId: string; reason: string; note?: string; targetUrl?: string }) =>
    request<{ id: string; status: string; deduped?: boolean; message?: string }>("/reports", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  blockUser: (userId: string) => request<{ ok: boolean; blocked: boolean }>(`/safety/block/${userId}`, { method: "POST" }),
  unblockUser: (userId: string) => request<{ ok: boolean; blocked: boolean }>(`/safety/block/${userId}`, { method: "DELETE" }),
  muteUser: (userId: string) => request<{ ok: boolean; muted: boolean }>(`/safety/mute/${userId}`, { method: "POST" }),
  unmuteUser: (userId: string) => request<{ ok: boolean; muted: boolean }>(`/safety/mute/${userId}`, { method: "DELETE" }),
  submitSafetyAppeal: (message: string) =>
    request<{ ok: boolean; message: string }>("/safety/appeal", { method: "POST", body: JSON.stringify({ message }) }),
  getGroupedAdminReports: () => request<{ rows: GroupedReportDTO[] }>("/admin/reports/grouped"),
  applyModerationGroupAction: (body: ModerationGroupActionInput) =>
    request<{ ok: boolean; reviewedCount: number; action: string }>("/admin/reports/group-action", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  getModerationAudit: () => request<{ rows: ModerationAuditDTO[] }>("/admin/moderation/audit"),

  getAdminAnalytics: () => request<AdminAnalyticsDTO>("/admin/analytics"),
  getFounderDashboard: (window: FounderWindow = "7d") =>
    request<FounderDashboardDTO>(`/admin/analytics/founder?window=${encodeURIComponent(window)}`),
  getSiteSettings: () => request<SiteSettingsDTO>("/settings"),
  getLeagues: () => request<LeagueDTO[]>("/leagues"),
  getLeague: (slug: string) => request<LeagueDetailDTO>(`/leagues/${encodeURIComponent(slug)}`),
  getLeagueStandings: (slug: string) => request<LeagueStandingDTO[]>(`/leagues/${encodeURIComponent(slug)}/standings`),
  followLeague: (slug: string) =>
    request<{ following: boolean; followerCount: number }>(`/leagues/${encodeURIComponent(slug)}/follow`, { method: "POST" }),
  unfollowLeague: (slug: string) =>
    request<{ following: boolean; followerCount: number }>(`/leagues/${encodeURIComponent(slug)}/follow`, { method: "DELETE" }),
  listAllLeagues: () => request<LeagueDTO[]>("/admin/leagues"),
  createLeague: (input: LeagueInput) =>
    request<LeagueDTO>("/admin/leagues", { method: "POST", body: JSON.stringify(input) }),
  updateLeague: (id: string, input: UpdateLeagueInput) =>
    request<LeagueDTO>(`/admin/leagues/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  updateSiteSettings: (patch: UpdateSiteSettingsInput) =>
    request<SiteSettingsDTO>("/admin/settings", { method: "PATCH", body: JSON.stringify(patch) }),

  createGroup: (input: CreateGroupInput) =>
    request<GroupSummaryDTO>("/groups", { method: "POST", body: JSON.stringify(input) }),
  getMyGroups: () => request<GroupSummaryDTO[]>("/groups/mine").then((list) => list.map(withGroupDefaults)),
  getGroup: (id: string) => request<GroupDetailDTO>(`/groups/${id}`).then(withMemberStats),
  previewInvite: (code: string, questionId?: string | null, ref?: string | null) => {
    const params = new URLSearchParams();
    if (questionId) params.set("q", questionId);
    if (ref) params.set("ref", ref);
    const query = params.toString();
    return request<GroupPreviewDTO>(`/groups/join/${code}${query ? `?${query}` : ""}`);
  },
  joinGroup: (code: string) => request<GroupSummaryDTO>(`/groups/join/${code}`, { method: "POST" }),
  leaveGroup: (id: string) => request<{ left: boolean }>(`/groups/${id}/members/me`, { method: "DELETE" }),
  removeGroupMember: (id: string, userId: string) =>
    request<{ removed: boolean }>(`/groups/${id}/members/${userId}/remove`, { method: "POST" }),
  deleteGroup: (id: string) => request<{ deleted: boolean }>(`/groups/${id}`, { method: "DELETE" }),
  regenerateInvite: (id: string) =>
    request<{ inviteCode: string }>(`/groups/${id}/invite/regenerate`, { method: "POST" }),
  listGroupDisputes: (groupId: string) => request<DisputeDTO[]>(`/groups/${groupId}/disputes`),
  upholdGroupDispute: (groupId: string, id: string, resolution: Resolution, sourceUrl?: string, note?: string) =>
    request(`/groups/${groupId}/disputes/${id}/uphold`, {
      method: "POST",
      body: JSON.stringify({ resolution, sourceUrl, note }),
    }),
  dismissGroupDispute: (groupId: string, id: string, adminNote?: string) =>
    request(`/groups/${groupId}/disputes/${id}/dismiss`, { method: "POST", body: JSON.stringify({ adminNote }) }),
  getPredictionShareSignature: (questionId: string) =>
    request<{ userId: string; signature: string }>(`/share/questions/${questionId}/vote/me/signature`),
  getGroupQuestions: (id: string) =>
    request<QuestionSummaryDTO[]>(`/groups/${id}/questions`).then((list) => list.map(withSocialDefaults)),
  getGroupLeaderboard: (id: string, type: "creator" | "accuracy" | "forecast" = "creator") =>
    request<(CreatorLeaderboardEntryDTO | AccuracyLeaderboardEntryDTO | ForecasterLeaderboardEntryDTO)[]>(
      `/groups/${id}/leaderboard?type=${type}`,
    ),
  getCircleStandings: (id: string, slice: "all" | "flash" = "all") =>
    request<StandingDTO[]>(`/groups/${id}/leaderboard?type=points${slice === "flash" ? "&flash=1" : ""}`),
  getCircleChallenge: (id: string) => request<CircleChallengeDTO>(`/groups/${id}/challenge`),
  getPublicCircleStandings: (groupId: string, sig: string) =>
    request<PublicCircleStandingsDTO>(`/public/standings/${encodeURIComponent(groupId)}?sig=${encodeURIComponent(sig)}`),
};
