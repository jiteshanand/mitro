import type { FastifyInstance } from "fastify";
import { prisma } from "../lib/prisma.js";
import { env } from "../lib/env.js";
import { getCachedAggregate } from "../lib/aggregate.js";
import { renderShareCardPng, renderPredictionCardPng } from "../lib/shareCard.js";
import { isValidPredictionShareSignature, predictionShareSignature } from "../lib/shareSignature.js";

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
      select: { title: true, groupId: true, closesAt: true },
    });
    // Group questions are private — this route is unauthenticated (crawlers
    // can't log in), so there's no way to check membership here. Treat them
    // exactly like a missing question rather than leaking title/stats.
    if (!question || question.groupId) return reply.code(404).type("text/plain").send("Question not found");

    await trackReferralClick(ref);

    const aggregate = await getCachedAggregate(id);
    const title = escapeHtml(question.title);
    const description = escapeHtml(
      `${aggregate.yesWeightedPct.toFixed(0)}% say Yes · ${aggregate.totalVotes} vote${aggregate.totalVotes === 1 ? "" : "s"} · closes ${formatCloseDate(question.closesAt)} · Mitro`,
    );
    const shareUrl = escapeHtml(`${env.apiPublicUrl}/share/questions/${id}${ref ? `?ref=${encodeURIComponent(ref)}` : ""}`);
    // The ref rides along into the SPA so the frontend can remember it
    // (localStorage) in case this visitor signs up later in the session,
    // rather than only the instant they click through.
    const targetUrl = `${env.publicWebUrl}/questions/${id}${ref ? `?ref=${encodeURIComponent(ref)}` : ""}`;
    const imageUrl = escapeHtml(`${env.apiPublicUrl}/share/questions/${id}/image.png`);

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

  // A static-looking image URL (not JSON) so it can be dropped straight into
  // og:image/twitter:image — crawlers fetch this directly, no HTML involved.
  // Short-lived cache since the consensus % keeps changing as votes come in.
  app.get("/share/questions/:id/image.png", async (request, reply) => {
    const { id } = request.params as { id: string };
    const question = await prisma.question.findUnique({
      where: { id },
      select: { title: true, category: true, groupId: true, closesAt: true },
    });
    if (!question || question.groupId) return reply.code(404).type("text/plain").send("Question not found");

    const aggregate = await getCachedAggregate(id);
    const png = renderShareCardPng({
      title: question.title,
      category: question.category,
      yesWeightedPct: aggregate.yesWeightedPct,
      totalVotes: aggregate.totalVotes,
      closesAt: formatCloseDate(question.closesAt),
    });

    reply.header("Cache-Control", "public, max-age=300");
    return reply.type("image/png").send(png);
  });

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
      prisma.question.findUnique({ where: { id }, select: { title: true, groupId: true, status: true, resolution: true } }),
      prisma.vote.findUnique({ where: { questionId_userId: { questionId: id, userId } } }),
    ]);
    if (!question || question.groupId || !vote) return reply.code(404).type("text/plain").send("Prediction not found");

    await trackReferralClick(ref);

    const resolved = question.status === "RESOLVED" && question.resolution;
    const correct = resolved ? vote.direction === question.resolution : null;

    const title = escapeHtml(question.title);
    const headline = resolved
      ? `I predicted ${vote.direction} (${vote.confidence}%) — ${correct ? "✅ Correct" : "❌ Incorrect"}`
      : `I predicted ${vote.direction} at ${vote.confidence}% confidence`;
    const description = escapeHtml(`${headline} on Mitro`);
    const sig = encodeURIComponent(s!);
    const shareUrl = escapeHtml(
      `${env.apiPublicUrl}/share/questions/${id}/vote/${userId}?s=${sig}${ref ? `&ref=${encodeURIComponent(ref)}` : ""}`,
    );
    const targetUrl = `${env.publicWebUrl}/questions/${id}${ref ? `?ref=${encodeURIComponent(ref)}` : ""}`;
    const imageUrl = escapeHtml(`${env.apiPublicUrl}/share/questions/${id}/vote/${userId}/image.png?s=${sig}`);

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

  app.get("/share/questions/:id/vote/:userId/image.png", async (request, reply) => {
    const { id, userId } = request.params as { id: string; userId: string };
    const { s } = request.query as { s?: string };
    if (!isValidPredictionShareSignature(id, userId, s)) return reply.code(404).type("text/plain").send("Prediction not found");

    const [question, vote] = await Promise.all([
      prisma.question.findUnique({
        where: { id },
        select: { title: true, category: true, groupId: true, status: true, resolution: true },
      }),
      prisma.vote.findUnique({ where: { questionId_userId: { questionId: id, userId } } }),
    ]);
    if (!question || question.groupId || !vote) return reply.code(404).type("text/plain").send("Prediction not found");

    const resolved = question.status === "RESOLVED" && Boolean(question.resolution);
    const correct = resolved ? vote.direction === question.resolution : null;

    const png = renderPredictionCardPng({
      title: question.title,
      category: question.category,
      direction: vote.direction,
      confidence: vote.confidence,
      predictedAt: formatCloseDate(vote.createdAt),
      resolved,
      correct,
    });

    reply.header("Cache-Control", "public, max-age=300");
    return reply.type("image/png").send(png);
  });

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
      include: { question: { select: { title: true, groupId: true } }, challenger: { select: { displayName: true } } },
    });
    if (!challenge || challenge.question.groupId) return reply.code(404).type("text/plain").send("Challenge not found");

    await trackReferralClick(ref);

    const title = escapeHtml(`${challenge.challenger.displayName} challenges you!`);
    const description = escapeHtml(`"${challenge.question.title}" — do you agree? Predict Yes or No on Mitro.`);
    const shareUrl = escapeHtml(`${env.apiPublicUrl}/share/challenges/${code}${ref ? `?ref=${encodeURIComponent(ref)}` : ""}`);
    const targetUrl = `${env.publicWebUrl}/challenges/${code}${ref ? `?ref=${encodeURIComponent(ref)}` : ""}`;
    const imageUrl = escapeHtml(`${env.apiPublicUrl}/share/questions/${challenge.questionId}/image.png`);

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
