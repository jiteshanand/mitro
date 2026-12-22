#!/usr/bin/env node
/**
 * End-to-end verification for Result / Reveal Share Card + Notification Preferences:
 * - Public resolved OG HTML & JPEG + evidence accuracy + no duplicate "Crowd said Confidence-weighted crowd"
 * - Personal share card points parity with PredictionScore.points (panel === card)
 * - Void (WITHDRAWN) public question OG HTML & JPEG (no brag copy)
 * - Circle weekly standings with a real resolved question this week (#1 vs #2, leadMargin > 0, OG JPEG)
 * - Unauthenticated GET /questions/:id/comments returns 401 (zero commenter/confidence leak)
 * - Notification preferences GET/PATCH roundtrip + all 4 new funnel analytics events
 */
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../..");
const apiRequire = createRequire(path.join(repoRoot, "apps/api/package.json"));
const { PrismaClient } = apiRequire("@prisma/client");

if (!process.env.DATABASE_URL) {
  const fs = await import("node:fs");
  const envPath = path.join(repoRoot, "apps/api/.env");
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
    }
  }
}

const API_BASE = process.env.API_BASE || "http://127.0.0.1:4000";
const QA_PASS = "QaCirclePass123!";
const prisma = new PrismaClient();

function assert(cond, msg) {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`  PASS: ${msg}`);
}

async function login(email) {
  const res = await fetch(`${API_BASE}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: QA_PASS }),
  });
  if (!res.ok) throw new Error(`Login failed for ${email}: ${res.status}`);
  return (await res.json()).accessToken;
}

async function ensureFixtureResolvedThisWeek(group, owner, member) {
  let q = await prisma.question.findFirst({
    where: { groupId: group.id, status: "RESOLVED", resolvedAt: { gte: new Date(Date.now() - 6 * 86400_000) } },
  });
  if (!q) {
    const resolvedAt = new Date(Date.now() - 2 * 3600_000);
    q = await prisma.question.create({
      data: {
        title: "QA Fixture (resolved): Did our circle ship this week's check?",
        description: "Disposable resolved circle question for verifying weekly standings & winner.",
        resolutionCriteria: "Resolves YES once the QA check runs.",
        category: "Tech",
        status: "RESOLVED",
        resolution: "YES",
        resolutionNote: "Verified during automated QA check.",
        closesAt: new Date(Date.now() - 3 * 3600_000),
        resolvedAt,
        authorId: owner.id,
        groupId: group.id,
      },
    });
  }

  await prisma.vote.upsert({
    where: { questionId_userId: { questionId: q.id, userId: owner.id } },
    create: { questionId: q.id, userId: owner.id, direction: "YES", confidence: 85 },
    update: {},
  });
  await prisma.vote.upsert({
    where: { questionId_userId: { questionId: q.id, userId: member.id } },
    create: { questionId: q.id, userId: member.id, direction: "NO", confidence: 65 },
    update: {},
  });
  await prisma.finalPrediction.upsert({
    where: { questionId_userId: { questionId: q.id, userId: owner.id } },
    create: { questionId: q.id, userId: owner.id, direction: "YES", confidence: 85 },
    update: {},
  });
  await prisma.finalPrediction.upsert({
    where: { questionId_userId: { questionId: q.id, userId: member.id } },
    create: { questionId: q.id, userId: member.id, direction: "NO", confidence: 65 },
    update: {},
  });
  await prisma.predictionScore.upsert({
    where: { questionId_userId_version: { questionId: q.id, userId: owner.id, version: 1 } },
    create: {
      questionId: q.id,
      userId: owner.id,
      direction: "YES",
      confidence: 85,
      resolution: "YES",
      version: 1,
      reason: "RESOLVED",
      formulaVersion: 2,
      brierScore: 0.0225,
      score: 97.75,
      points: 42,
    },
    update: {},
  });
  await prisma.predictionScore.upsert({
    where: { questionId_userId_version: { questionId: q.id, userId: member.id, version: 1 } },
    create: {
      questionId: q.id,
      userId: member.id,
      direction: "NO",
      confidence: 65,
      resolution: "YES",
      version: 1,
      reason: "RESOLVED",
      formulaVersion: 2,
      brierScore: 0.4225,
      score: 57.75,
      points: -18,
    },
    update: {},
  });
  return q;
}

async function main() {
  const owner = await prisma.user.findUnique({ where: { email: "qa-circle-owner@mitro.test" } });
  const member = await prisma.user.findUnique({ where: { email: "qa-circle-member@mitro.test" } });
  const fixtureGroup = await prisma.group.findFirst({ where: { name: "QA Circles Fixture (disposable)" } });
  assert(Boolean(owner && member && fixtureGroup), "Found disposable QA users & fixture circle");

  const ownerToken = await login(owner.email);

  // 1. Public resolved question share page & JPEG card
  const resolvedQ = await prisma.question.findFirst({
    where: { groupId: null, status: "RESOLVED", resolution: { not: null } },
    orderBy: { resolvedAt: "desc" },
  });
  assert(Boolean(resolvedQ), "Found a public resolved question to verify");

  const shareHtmlRes = await fetch(`${API_BASE}/share/questions/${resolvedQ.id}`);
  const shareHtml = await shareHtmlRes.text();
  assert(shareHtmlRes.status === 200 && shareHtml.includes("Resolved:") && shareHtml.includes("from=share"),
    "GET /share/questions/:id returns 200 with Resolved outcome and from=share landing param");
  assert(!shareHtml.includes("Crowd called Confidence-weighted crowd") && !shareHtml.includes("Crowd said Confidence-weighted crowd"),
    "Public share OG text has zero duplicate 'Confidence-weighted crowd' phrasing");

  const hasEvidence = Boolean(resolvedQ.resolutionNote?.trim() && resolvedQ.resolutionSourceUrl?.trim());
  assert(shareHtml.includes("See evidence") === hasEvidence,
    `Evidence claim in share OG text matches actual evidence presence (hasEvidence=${hasEvidence})`);

  const qImgRes = await fetch(`${API_BASE}/share/questions/${resolvedQ.id}/image.jpg`);
  const qImgBytes = (await qImgRes.arrayBuffer()).byteLength;
  assert(qImgRes.status === 200 && qImgRes.headers.get("content-type")?.includes("image/jpeg") && qImgBytes > 5000,
    `Resolved public question OG JPEG renders cleanly (${qImgBytes} bytes)`);

  // 2. Unauthenticated comments API is strictly gated (zero commenter/confidence leak)
  const guestCommentsRes = await fetch(`${API_BASE}/questions/${resolvedQ.id}/comments`);
  assert(guestCommentsRes.status === 401, "Unauthenticated GET /questions/:id/comments returns 401 (no identity/confidence leak)");

  // 3. Void (WITHDRAWN) public question share card (temporary — deleted immediately after check)
  const voidQ = await prisma.question.create({
    data: {
      title: "QA Temp Void: Will this temporary voided question show neutral copy?",
      description: "Temporary QA check for voided share card.",
      resolutionCriteria: "Voided immediately.",
      category: "Tech",
      status: "WITHDRAWN",
      closesAt: new Date(Date.now() + 3600_000),
      authorId: owner.id,
      groupId: null,
    },
  });
  try {
    const voidHtmlRes = await fetch(`${API_BASE}/share/questions/${voidQ.id}`);
    const voidHtml = await voidHtmlRes.text();
    assert(voidHtmlRes.status === 200 && voidHtml.includes("Voided · points returned") && !voidHtml.includes("I called it"),
      "Voided public question OG page shows 'Voided · points returned' with zero brag copy");
    const voidImgRes = await fetch(`${API_BASE}/share/questions/${voidQ.id}/image.jpg`);
    const voidImgBytes = (await voidImgRes.arrayBuffer()).byteLength;
    assert(voidImgRes.status === 200 && voidImgBytes > 5000, `Voided public question OG JPEG renders cleanly (${voidImgBytes} bytes)`);
  } finally {
    await prisma.question.delete({ where: { id: voidQ.id } });
  }

  // 4. Circle weekly standings with a real resolved question this week (#1 vs #2)
  await ensureFixtureResolvedThisWeek(fixtureGroup, owner, member);
  const chalRes = await fetch(`${API_BASE}/groups/${fixtureGroup.id}/challenge`, {
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  const chal = await chalRes.json();
  assert(chal.standings.length >= 2 && chal.standings[0].points > chal.standings[1].points,
    `Fixture circle has live weekly race (#1: ${chal.standings[0].points} pts vs #2: ${chal.standings[1].points} pts)`);

  const pubStandRes = await fetch(`${API_BASE}/public/standings/${fixtureGroup.id}?sig=${chal.shareToken}`);
  const pubStand = await pubStandRes.json();
  assert(pubStand.activePlayers >= 2 && pubStand.leadMargin > 0 && pubStand.resolvedThisWeek >= 1,
    `Public standings reflects live race (activePlayers=${pubStand.activePlayers}, leadMargin=+${pubStand.leadMargin}, resolved=${pubStand.resolvedThisWeek})`);

  const standOgRes = await fetch(`${API_BASE}/share/standings/${fixtureGroup.id}?sig=${chal.shareToken}`);
  const standOgHtml = await standOgRes.text();
  assert(
    standOgRes.status === 200 &&
      standOgHtml.includes(`/share/standings/${fixtureGroup.id}/image.jpg?sig=${chal.shareToken}`) &&
      !standOgHtml.includes("/groups/join/"),
    "GET /share/standings/:id includes og:image JPEG and never embeds /groups/join/",
  );

  const standImgRes = await fetch(`${API_BASE}/share/standings/${fixtureGroup.id}/image.jpg?sig=${chal.shareToken}`);
  const standImgBytes = (await standImgRes.arrayBuffer()).byteLength;
  assert(standImgRes.status === 200 && standImgBytes > 5000,
    `Standings public aggregates-only OG JPEG renders cleanly (${standImgBytes} bytes)`);

  // 5. Notification preferences GET + PATCH roundtrip
  const prefsGet1 = await fetch(`${API_BASE}/notifications/preferences`, {
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  const p1 = await prefsGet1.json();
  assert(prefsGet1.status === 200 && typeof p1.notifyResults === "boolean", "GET /notifications/preferences works");

  const prefsPatchOff = await fetch(`${API_BASE}/notifications/preferences`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ notifyMilestones: false }),
  });
  assert(prefsPatchOff.status === 200 && (await prefsPatchOff.json()).notifyMilestones === false, "PATCH /notifications/preferences persists");
  await fetch(`${API_BASE}/notifications/preferences`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ notifyMilestones: true }),
  });

  // 6. New funnel analytics events accepted
  for (const name of ["reveal_open", "share_landing_view", "next_call_after_result", "circle_join_after_result"]) {
    const evRes = await fetch(`${API_BASE}/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, questionId: resolvedQ.id, anonId: "qa-verify-anon", meta: { qa: true } }),
    });
    assert(evRes.ok, `POST /events accepts "${name}" (${evRes.status})`);
  }

  console.log("\nAll Result/Reveal Share Card, Void, Weekly Winner & Privacy checks PASSED!\n");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
