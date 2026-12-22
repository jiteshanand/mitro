import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { prisma } from "../lib/prisma.js";
import { publicUrls } from "../lib/publicUrls.js";
import { getCachedAggregate } from "../lib/aggregate.js";
import { renderShareCard, renderPredictionCard, renderGroupInviteCard, renderStandingsCard, type CardFormat } from "../lib/shareCard.js";
import { getGroupInvitePreview, getPublicCircleStandings } from "./groups.js";
import { isValidPredictionShareSignature, isValidStandingsShareSignature, predictionShareSignature } from "../lib/shareSignature.js";
import { isScoredStatus } from "../lib/forecastStats.js";
import { consensusSummary, crowdShareFor, outcomeLabel, resolvedPoints, shortConsensus } from "@mitro/shared";

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatCloseDate(closesAt: Date): string {
  return closesAt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

/** Raw hit counter, not unique-visitor deduped — see the ReferralStatsDTO
 * comment in users.ts for why that's an acceptable approximation here. Never
 * throws or blocks the redirect on a bad/missing ref — tracking is strictly
 * best-effort and must never be the reason a shared link fails to open. */
async function trackReferralClick(ref: unknown): Promise<void> {
  if (typeof ref !== "string" || !ref) return;
  await prisma.user.updateMany({ where: { referralCode: ref }, data: { referralClickCount: { increment: 1 } } }).catch(() => {});
}

/** Preview tags point at the JPEG (WhatsApp drops PNGs); the PNG stays for the app's own previews and older links. */
const CARD_FORMATS: CardFormat[] = ["png", "jpg"];
const formatOf = (request: FastifyRequest): CardFormat => (request.url.split("?")[0].endsWith(".jpg") ? "jpg" : "png");

function sendCard(reply: FastifyReply, card: Buffer, format: CardFormat) {
  reply.header("Cache-Control", "public, max-age=300");
  return reply.type(format === "jpg" ? "image/jpeg" : "image/png").send(card);
}

async function latestScore(questionId: string, userId: string): Promise<{ score: number; points: number | null } | null> {
  const row = await prisma.predictionScore.findFirst({
    where: { questionId, userId },
    orderBy: { version: "desc" },
    select: { score: true, points: true },
  });
  return row ? { score: row.score, points: row.points } : null;
}

export async function shareRoutes(app: FastifyInstance): Promise<void> {
  // A crawler-friendly redirector: social platforms (X, WhatsApp, Facebook,
  // etc.) fetch this URL and read the OG/Twitter meta tags below; a real
  // visitor's browser runs the <script> redirect and lands on the actual SPA
  // route instantly. Deliberately NOT using a <meta http-equiv="refresh"> —
  // unlike JS execution (which virtually no link-unfurling crawler does),
  // meta-refresh following is common scraper behavior, and an instant refresh
  // here would send the crawler straight to the bare client-rendered SPA page
  // (no per-question tags at all) before it ever reads this page's tags,
  // silently producing exactly the "just a plain link" symptom this exists to
  // prevent. og:url intentionally points at this same share URL, not the
  // destination, so a later cache-refresh re-fetch lands here again too.
  app.get("/share/questions/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    const { ref } = request.query as { ref?: string };
    const question = await prisma.question.findUnique({
      where: { id },
      select: {
        title: true,
        groupId: true,
        status: true,
        resolution: true,
        resolutionNote: true,
        resolutionSourceUrl: true,
        resolvedAt: true,
        closesAt: true,
        type: true,
        optionA: true,
        optionB: true,
      },
    });
    // Group questions are private — this route is unauthenticated (crawlers
    // can't log in), so there's no way to check membership here. Treat them
    // exactly like a missing question rather than leaking title/stats.
    if (!question || question.groupId) return reply.code(404).type("text/plain").send("Question not found");

    await trackReferralClick(ref);

    const aggregate = await getCachedAggregate(id);
    const hasEvidence = Boolean(question.resolutionNote?.trim() && question.resolutionSourceUrl?.trim());
    const title = escapeHtml(question.title);
    const votesText = `${aggregate.totalVotes} call${aggregate.totalVotes === 1 ? "" : "s"}`;
    const summaryText =
      question.status === "RESOLVED" && question.resolution
        ? `Resolved: ${outcomeLabel(question, question.resolution)} · Crowd called ${shortConsensus(question, aggregate.yesWeightedPct)} · ${votesText} · ${hasEvidence ? "See evidence, call" : "Call"} the next one on Mitro`
        : question.status === "WITHDRAWN"
          ? `Voided · points returned · ${votesText} · Call the next one on Mitro`
          : question.status === "DISPUTED"
            ? `Under dispute · final score pending · ${votesText} · Mitro`
            : `${consensusSummary(question, aggregate.yesWeightedPct)} · ${votesText} · closes ${formatCloseDate(question.closesAt)} · Mitro`;
    const description = escapeHtml(summaryText);
    const shareUrl = escapeHtml(`${publicUrls(request).api}/share/questions/${id}${ref ? `?ref=${encodeURIComponent(ref)}` : ""}`);
    const targetParams = new URLSearchParams({ from: "share" });
    if (ref) targetParams.set("ref", ref);
    const targetUrl = `${publicUrls(request).web}/questions/${id}?${targetParams.toString()}`;
    const imageUrl = escapeHtml(`${publicUrls(request).api}/share/questions/${id}/image.jpg`);

    const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>${title}</title>
    <meta property="og:title" content="${title}" />
    <meta property="og:description" content="${description}" />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="${shareUrl}" />
    <meta property="og:image" content="${imageUrl}" />
    <meta property="og:image:type" content="image/jpeg" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${title}" />
    <meta name="twitter:description" content="${description}" />
    <meta name="twitter:image" content="${imageUrl}" />
    <script>location.replace(${JSON.stringify(targetUrl)});</script>
  </head>
  <body>
    <p>Redirecting to <a href="${escapeHtml(targetUrl)}">${title}</a>…</p>
  </body>
</html>`;

    return reply.type("text/html").send(html);
  });

  // A group question shared by a member. Knowing the invite code is what
  // grants entry to the group, so the preview may show the group name and
  // question title — but nothing more (no consensus, no voters).
  // The same preview without a question is a plain circle invite (the circle page's invite link).
  const groupInvitePage = async (request: FastifyRequest, reply: FastifyReply) => {
    const { code, id } = request.params as { code: string; id?: string };
    const { ref } = request.query as { ref?: string };
    const preview = await getGroupInvitePreview(code, id, ref);
    if (!preview) return reply.code(404).type("text/plain").send("Invite link is invalid or has expired");

    await trackReferralClick(ref);

    const path = id ? `/share/groups/${code}/questions/${id}` : `/share/groups/${code}`;
    const params = new URLSearchParams();
    if (id) params.set("q", id);
    if (ref) params.set("ref", ref);
    const query = params.toString();
    const pageTitle = escapeHtml(preview.question ? preview.question.title : `Join ${preview.name} on Mitro`);
    const description = escapeHtml(
      `${preview.inviterName ? `${preview.inviterName} invited you` : "You're invited"} to the private circle “${preview.name}” on Mitro (${preview.memberCount} member${preview.memberCount === 1 ? "" : "s"}). Join to make your call.`,
    );
    const shareUrl = escapeHtml(`${publicUrls(request).api}${path}${ref ? `?ref=${encodeURIComponent(ref)}` : ""}`);
    const targetUrl = `${publicUrls(request).web}/groups/join/${code}${query ? `?${query}` : ""}`;
    const imageUrl = escapeHtml(`${publicUrls(request).api}${path}/image.jpg${ref ? `?ref=${encodeURIComponent(ref)}` : ""}`);

    const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>${pageTitle}</title>
    <meta property="og:title" content="${pageTitle}" />
    <meta property="og:description" content="${description}" />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="${shareUrl}" />
    <meta property="og:image" content="${imageUrl}" />
    <meta property="og:image:type" content="image/jpeg" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${pageTitle}" />
    <meta name="twitter:description" content="${description}" />
    <meta name="twitter:image" content="${imageUrl}" />
    <script>location.replace(${JSON.stringify(targetUrl)});</script>
  </head>
  <body>
    <p>Redirecting to <a href="${escapeHtml(targetUrl)}">${pageTitle}</a>…</p>
  </body>
</html>`;

    return reply.type("text/html").send(html);
  };
  app.get("/share/groups/:code", groupInvitePage);
  app.get("/share/groups/:code/questions/:id", groupInvitePage);

  // Public aggregates-only weekly standings share page — never contains an invite
  // code or grants join access to the private circle.
  app.get("/share/standings/:groupId", async (request, reply) => {
    const { groupId } = request.params as { groupId: string };
    const { sig } = request.query as { sig?: string };
    if (!isValidStandingsShareSignature(groupId, sig)) {
      return reply.code(404).type("text/plain").send("Standings link is invalid or has expired");
    }
    const summary = await getPublicCircleStandings(groupId);
    if (!summary) return reply.code(404).type("text/plain").send("Standings link is invalid or has expired");

    const title = escapeHtml("Weekly circle standings on Mitro");
    const descParts = [
      summary.activePlayers > 0
        ? `${summary.activePlayers} players on the board`
        : `${summary.totalMembers} members in the race`,
    ];
    if (summary.leadMargin !== null && summary.leadMargin > 0) {
      descParts.push(`#1 leads by ${summary.leadMargin} pts`);
    }
    if (summary.closingThisWeek > 0) {
      descParts.push(`${summary.closingThisWeek} call${summary.closingThisWeek === 1 ? "" : "s"} closing before Sunday IST`);
    }
    const description = escapeHtml(`${descParts.join(" · ")} · Member names stay private inside the circle.`);
    const shareUrl = escapeHtml(`${publicUrls(request).api}/share/standings/${groupId}?sig=${encodeURIComponent(sig!)}`);
    const targetUrl = `${publicUrls(request).web}/standings/${groupId}?sig=${encodeURIComponent(sig!)}&from=share`;
    const imageUrl = escapeHtml(`${publicUrls(request).api}/share/standings/${groupId}/image.jpg?sig=${encodeURIComponent(sig!)}`);

    const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>${title}</title>
    <meta property="og:title" content="${title}" />
    <meta property="og:description" content="${description}" />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="${shareUrl}" />
    <meta property="og:image" content="${imageUrl}" />
    <meta property="og:image:type" content="image/jpeg" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${title}" />
    <meta name="twitter:description" content="${description}" />
    <meta name="twitter:image" content="${imageUrl}" />
    <script>location.replace(${JSON.stringify(targetUrl)});</script>
  </head>
  <body>
    <p>Redirecting to <a href="${escapeHtml(targetUrl)}">${title}</a>…</p>
  </body>
</html>`;

    return reply.type("text/html").send(html);
  });

  const standingsImage = async (request: FastifyRequest, reply: FastifyReply) => {
    const { groupId } = request.params as { groupId: string };
    const { sig } = request.query as { sig?: string };
    if (!isValidStandingsShareSignature(groupId, sig)) {
      return reply.code(404).type("text/plain").send("Standings link is invalid or has expired");
    }
    const summary = await getPublicCircleStandings(groupId);
    if (!summary) return reply.code(404).type("text/plain").send("Standings link is invalid or has expired");

    const format = formatOf(request);
    const card = renderStandingsCard(
      {
        totalMembers: summary.totalMembers,
        activePlayers: summary.activePlayers,
        leadMargin: summary.leadMargin,
        resolvedThisWeek: summary.resolvedThisWeek,
        closingThisWeek: summary.closingThisWeek,
        openQuestions: summary.openQuestions ?? 0,
      },
      format,
    );
    return sendCard(reply, card, format);
  };
  for (const ext of CARD_FORMATS) {
    app.get(`/share/standings/:groupId/image.${ext}`, standingsImage);
  }

  const groupInviteImage = async (request: FastifyRequest, reply: FastifyReply) => {
    const { code, id } = request.params as { code: string; id?: string };
    const { ref } = request.query as { ref?: string };
    const preview = await getGroupInvitePreview(code, id, ref);
    if (!preview || (id && !preview.question)) return reply.code(404).type("text/plain").send("Invite link is invalid or has expired");

    const format = formatOf(request);
    const card = renderGroupInviteCard(
      {
        groupName: preview.name,
        question: preview.question?.title,
        inviterName: preview.inviterName,
        memberInitials: preview.memberInitials,
        memberCount: preview.memberCount,
        totalVotes: preview.question?.totalVotes,
      },
      format,
    );
    return sendCard(reply, card, format);
  };
  for (const ext of CARD_FORMATS) {
    app.get(`/share/groups/:code/image.${ext}`, groupInviteImage);
    app.get(`/share/groups/:code/questions/:id/image.${ext}`, groupInviteImage);
  }

  // A static-looking image URL (not JSON) so it can be dropped straight into
  // og:image/twitter:image — crawlers fetch this directly, no HTML involved.
  // Short-lived cache since the consensus % keeps changing as votes come in.
  const questionImage = async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as { id: string };
    const question = await prisma.question.findUnique({
      where: { id },
      select: {
        title: true,
        category: true,
        groupId: true,
        status: true,
        resolution: true,
        resolvedAt: true,
        closesAt: true,
        type: true,
        optionA: true,
        optionB: true,
      },
    });
    if (!question || question.groupId) return reply.code(404).type("text/plain").send("Question not found");

    const aggregate = await getCachedAggregate(id);
    const format = formatOf(request);
    const card = renderShareCard(
      {
        title: question.title,
        category: question.category,
        yesWeightedPct: aggregate.yesWeightedPct,
        totalVotes: aggregate.totalVotes,
        closesAt: formatCloseDate(question.closesAt),
        yesLabel: outcomeLabel(question, "YES"),
        noLabel: outcomeLabel(question, "NO"),
        neutral: question.type === "AB",
        status: question.status as "OPEN" | "CLOSED" | "RESOLVED" | "WITHDRAWN" | "DISPUTED",
        resolutionLabel: question.resolution ? outcomeLabel(question, question.resolution) : null,
        resolvedAt: question.resolvedAt ? formatCloseDate(question.resolvedAt) : null,
      },
      format,
    );
    return sendCard(reply, card, format);
  };
  for (const ext of CARD_FORMATS) app.get(`/share/questions/:id/image.${ext}`, questionImage);

  // Personal prediction card — a deliberate, user-initiated disclosure of one
  // specific vote (direction/confidence/timestamp), unauthenticated because
  // the recipient and every crawler fetching the preview have no session.
  // This is the same tradeoff every "share my result" feature makes (Wordle,
  // Duolingo streaks, …): once a user clicks Share, that one prediction is
  // intentionally public-by-link. It never exposes anything beyond this
  // single vote — not the rest of that user's history.
  app.get("/share/questions/:id/vote/:userId", async (request, reply) => {
    const { id, userId } = request.params as { id: string; userId: string };
    const { ref, s } = request.query as { ref?: string; s?: string };
    if (!isValidPredictionShareSignature(id, userId, s)) return reply.code(404).type("text/plain").send("Prediction not found");

    const [question, vote] = await Promise.all([
      prisma.question.findUnique({ where: { id }, select: { title: true, groupId: true, status: true, resolution: true, type: true, optionA: true, optionB: true } }),
      prisma.vote.findUnique({ where: { questionId_userId: { questionId: id, userId } } }),
    ]);
    if (!question || question.groupId || !vote) return reply.code(404).type("text/plain").send("Prediction not found");

    await trackReferralClick(ref);

    const isVoid = question.status === "WITHDRAWN";
    const isDisputed = question.status === "DISPUTED";
    const resolved = !isVoid && !isDisputed && isScoredStatus(question.status) && Boolean(question.resolution);
    const correct = resolved ? vote.direction === question.resolution : null;
    const [latest, aggregate] = await Promise.all([
      resolved ? latestScore(id, userId) : Promise.resolve(null),
      getCachedAggregate(id),
    ]);
    const crowdPct = crowdShareFor(vote.direction, aggregate.yesWeightedPct);
    const points = resolved
      ? (latest?.points ?? resolvedPoints({ direction: vote.direction, confidence: vote.confidence, resolution: question.resolution!, crowdPct }).points)
      : null;
    const crowdLine = `Crowd called ${shortConsensus(question, aggregate.yesWeightedPct)}`;

    const title = escapeHtml(question.title);
    const headline = isVoid
      ? `Voided · points returned`
      : isDisputed
        ? `Result under dispute · final score pending`
        : resolved
          ? correct
            ? `I called it on Mitro! ${crowdLine}, result: ${outcomeLabel(question, question.resolution!)}${points !== null ? ` (${points >= 0 ? "+" : ""}${points} pts)` : ""}`
            : `I got this wrong on Mitro. ${crowdLine}, result: ${outcomeLabel(question, question.resolution!)}${points !== null ? ` (${points} pts)` : ""}`
          : `I predicted ${outcomeLabel(question, vote.direction)} at ${vote.confidence}% confidence`;
    const description = escapeHtml(`${headline}${vote.hotTake && !isVoid && !isDisputed ? `. Hot take: “${vote.hotTake}”` : ""}`);
    const sig = encodeURIComponent(s!);
    const shareUrl = escapeHtml(
      `${publicUrls(request).api}/share/questions/${id}/vote/${userId}?s=${sig}${ref ? `&ref=${encodeURIComponent(ref)}` : ""}`,
    );
    const targetParams = new URLSearchParams({ from: "share" });
    if (ref) targetParams.set("ref", ref);
    const targetUrl = `${publicUrls(request).web}/questions/${id}?${targetParams.toString()}`;
    const imageUrl = escapeHtml(`${publicUrls(request).api}/share/questions/${id}/vote/${userId}/image.jpg?s=${sig}`);

    const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>${title}</title>
    <meta property="og:title" content="${title}" />
    <meta property="og:description" content="${description}" />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="${shareUrl}" />
    <meta property="og:image" content="${imageUrl}" />
    <meta property="og:image:type" content="image/jpeg" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${title}" />
    <meta name="twitter:description" content="${description}" />
    <meta name="twitter:image" content="${imageUrl}" />
    <script>location.replace(${JSON.stringify(targetUrl)});</script>
  </head>
  <body>
    <p>Redirecting to <a href="${escapeHtml(targetUrl)}">${title}</a>…</p>
  </body>
</html>`;

    return reply.type("text/html").send(html);
  });

  const predictionImage = async (request: FastifyRequest, reply: FastifyReply) => {
    const { id, userId } = request.params as { id: string; userId: string };
    const { s } = request.query as { s?: string };
    if (!isValidPredictionShareSignature(id, userId, s)) return reply.code(404).type("text/plain").send("Prediction not found");

    const [question, vote] = await Promise.all([
      prisma.question.findUnique({
        where: { id },
        select: { title: true, category: true, groupId: true, status: true, resolution: true, type: true, optionA: true, optionB: true },
      }),
      prisma.vote.findUnique({ where: { questionId_userId: { questionId: id, userId } } }),
    ]);
    if (!question || question.groupId || !vote) return reply.code(404).type("text/plain").send("Prediction not found");

    const isVoid = question.status === "WITHDRAWN";
    const isDisputed = question.status === "DISPUTED";
    const resolved = !isVoid && !isDisputed && isScoredStatus(question.status) && Boolean(question.resolution);
    const correct = resolved ? vote.direction === question.resolution : null;
    const [latest, aggregate] = await Promise.all([
      resolved ? latestScore(id, userId) : Promise.resolve(null),
      getCachedAggregate(id),
    ]);
    const crowdPct = crowdShareFor(vote.direction, aggregate.yesWeightedPct);
    const points = resolved
      ? (latest?.points ?? resolvedPoints({ direction: vote.direction, confidence: vote.confidence, resolution: question.resolution!, crowdPct }).points)
      : null;

    const format = formatOf(request);
    const card = renderPredictionCard(
      {
        title: question.title,
        category: question.category,
        direction: vote.direction,
        directionLabel: question.type === "AB" ? outcomeLabel(question, vote.direction) : vote.direction,
        neutral: question.type === "AB",
        confidence: vote.confidence,
        predictedAt: formatCloseDate(vote.createdAt),
        status: question.status as "OPEN" | "CLOSED" | "RESOLVED" | "WITHDRAWN" | "DISPUTED",
        resolved,
        correct,
        score: latest?.score ?? null,
        points,
        crowdSummary: `Crowd called ${shortConsensus(question, aggregate.yesWeightedPct)}`,
        hotTake: isVoid || isDisputed ? null : vote.hotTake,
      },
      format,
    );
    return sendCard(reply, card, format);
  };
  for (const ext of CARD_FORMATS) app.get(`/share/questions/:id/vote/:userId/image.${ext}`, predictionImage);

  app.get("/share/questions/:id/vote/me/signature", { preHandler: app.authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const userId = request.authUser!.sub;
    const vote = await prisma.vote.findUnique({ where: { questionId_userId: { questionId: id, userId } }, select: { id: true } });
    if (!vote) return reply.code(404).send({ error: "You haven't predicted on this question" });
    return { userId, signature: predictionShareSignature(id, userId) };
  });

  // Challenge invite preview — reuses the question's own aggregate card image
  // rather than rendering a third card variant; the headline/description is
  // what actually frames this as a challenge.
  app.get("/share/challenges/:code", async (request, reply) => {
    const { code } = request.params as { code: string };
    const { ref } = request.query as { ref?: string };
    const challenge = await prisma.challenge.findUnique({
      where: { inviteCode: code },
      include: { question: { select: { title: true, groupId: true, type: true, optionA: true, optionB: true } }, challenger: { select: { displayName: true } } },
    });
    if (!challenge || challenge.question.groupId) return reply.code(404).type("text/plain").send("Challenge not found");

    await trackReferralClick(ref);

    const title = escapeHtml(`${challenge.challenger.displayName} challenges you!`);
    const description = escapeHtml(`"${challenge.question.title}" — do you agree? Predict ${outcomeLabel(challenge.question, "YES")} or ${outcomeLabel(challenge.question, "NO")} on Mitro.`);
    const shareUrl = escapeHtml(`${publicUrls(request).api}/share/challenges/${code}${ref ? `?ref=${encodeURIComponent(ref)}` : ""}`);
    const targetUrl = `${publicUrls(request).web}/challenges/${code}${ref ? `?ref=${encodeURIComponent(ref)}` : ""}`;
    const imageUrl = escapeHtml(`${publicUrls(request).api}/share/questions/${challenge.questionId}/image.jpg`);

    const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>${title}</title>
    <meta property="og:title" content="${title}" />
    <meta property="og:description" content="${description}" />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="${shareUrl}" />
    <meta property="og:image" content="${imageUrl}" />
    <meta property="og:image:type" content="image/jpeg" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${title}" />
    <meta name="twitter:description" content="${description}" />
    <meta name="twitter:image" content="${imageUrl}" />
    <script>location.replace(${JSON.stringify(targetUrl)});</script>
  </head>
  <body>
    <p>Redirecting to <a href="${escapeHtml(targetUrl)}">${title}</a>…</p>
  </body>
</html>`;

    return reply.type("text/html").send(html);
  });
}
