#!/usr/bin/env node
/**
 * Disposable QA fixture + end-to-end verification for Circles onboarding gaps.
 * Idempotent: reuses the same disposable QA users & circle ("QA Circles Fixture (disposable)").
 * Does NOT touch real users or real circles.
 */
import crypto from "node:crypto";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../..");
const apiRequire = createRequire(path.join(repoRoot, "apps/api/package.json"));
const { PrismaClient } = apiRequire("@prisma/client");
const bcrypt = apiRequire("bcryptjs");

// Load apps/api/.env if DATABASE_URL isn't already set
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
const WEB_BASE = process.env.WEB_BASE || "https://mitro.social";
const QA_PASS = "QaCirclePass123!";
const FIXTURE_GROUP_NAME = "QA Circles Fixture (disposable)";

const prisma = new PrismaClient();

async function ensureUser(email, displayName) {
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) return existing;
  const passwordHash = await bcrypt.hash(QA_PASS, 10);
  return prisma.user.create({
    data: {
      email,
      displayName,
      passwordHash,
      emailVerifiedAt: new Date(),
      onboardedAt: new Date(),
      referralCode: crypto.randomBytes(4).toString("hex"),
    },
  });
}

async function setupFixture() {
  const owner = await ensureUser("qa-circle-owner@mitro.test", "QA Circle Owner");
  const member = await ensureUser("qa-circle-member@mitro.test", "QA Circle Member");
  const outsider = await ensureUser("qa-circle-outsider@mitro.test", "QA Circle Outsider");

  let group = await prisma.group.findFirst({ where: { name: FIXTURE_GROUP_NAME } });
  if (!group) {
    group = await prisma.group.create({
      data: {
        name: FIXTURE_GROUP_NAME,
        inviteCode: crypto.randomBytes(5).toString("hex"),
      },
    });
  }

  await prisma.groupMember.upsert({
    where: { groupId_userId: { groupId: group.id, userId: owner.id } },
    create: { groupId: group.id, userId: owner.id, role: "OWNER" },
    update: { role: "OWNER" },
  });
  await prisma.groupMember.upsert({
    where: { groupId_userId: { groupId: group.id, userId: member.id } },
    create: { groupId: group.id, userId: member.id, role: "MEMBER" },
    update: {},
  });
  // Ensure outsider is NEVER a member of the fixture circle.
  await prisma.groupMember.deleteMany({ where: { groupId: group.id, userId: outsider.id } });

  // Ensure at least 1 open question closing within 4h (triggers closing-soon nudge)
  let openQuestion = await prisma.question.findFirst({
    where: { groupId: group.id, status: "OPEN", closesAt: { gt: new Date() } },
  });
  if (!openQuestion) {
    openQuestion = await prisma.question.create({
      data: {
        title: "QA Fixture: Will our circle hit 3+ members before Sunday IST?",
        description: "Disposable QA question for verifying circles onboarding, checklist & nudges.",
        resolutionCriteria: "Resolves YES if the fixture circle reaches 3 members before close; NO otherwise.",
        category: "Lifestyle",
        status: "OPEN",
        closesAt: new Date(Date.now() + 4 * 3600_000),
        authorId: owner.id,
        groupId: group.id,
        hiddenVotes: true,
        revealVotesAtClose: true,
      },
    });
  }

  return { owner, member, outsider, group, openQuestion };
}

async function login(email) {
  const res = await fetch(`${API_BASE}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: QA_PASS }),
  });
  if (!res.ok) throw new Error(`Login failed for ${email}: ${res.status} ${await res.text()}`);
  const data = await res.json();
  return data.accessToken;
}

function assert(cond, msg) {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`  PASS: ${msg}`);
}

async function main() {
  const { owner, member, outsider, group, openQuestion } = await setupFixture();
  console.log(`\nFixture ready: "${group.name}" (id=${group.id}, code=${group.inviteCode})\n`);

  const ownerToken = await login(owner.email);
  const memberToken = await login(member.email);
  const outsiderToken = await login(outsider.email);

  // 1. Logged-out invite preview
  const guestPreviewRes = await fetch(`${API_BASE}/groups/join/${group.inviteCode}`);
  const guestPreview = await guestPreviewRes.json();
  assert(guestPreviewRes.status === 200, "Logged-out GET /groups/join/:code returns 200");
  assert(guestPreview.name === group.name && guestPreview.memberCount >= 2 && Boolean(guestPreview.inviterName),
    "Logged-out preview exposes circle name, inviterName, and memberCount");
  assert(guestPreview.alreadyMember === false && !guestPreview.groupId,
    "Logged-out preview has alreadyMember=false and omits groupId");

  // 2. Owner/member already in
  const ownerPreviewRes = await fetch(`${API_BASE}/groups/join/${group.inviteCode}`, {
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  const ownerPreview = await ownerPreviewRes.json();
  assert(ownerPreviewRes.status === 200 && ownerPreview.alreadyMember === true && ownerPreview.groupId === group.id,
    "Owner GET /groups/join/:code returns alreadyMember=true + groupId");

  const memberPreviewRes = await fetch(`${API_BASE}/groups/join/${group.inviteCode}`, {
    headers: { Authorization: `Bearer ${memberToken}` },
  });
  const memberPreview = await memberPreviewRes.json();
  assert(memberPreviewRes.status === 200 && memberPreview.alreadyMember === true && memberPreview.groupId === group.id,
    "Second member GET /groups/join/:code returns alreadyMember=true + groupId");

  // 3. Invalid invite
  const badInviteRes = await fetch(`${API_BASE}/groups/join/invalidcode999`);
  assert(badInviteRes.status === 404, "Invalid invite code returns 404");

  // 4. Direct private circle URL logged out
  const directGroupRes = await fetch(`${API_BASE}/groups/${group.id}`);
  assert(directGroupRes.status === 401, "Direct GET /groups/:id logged out returns 401");

  // 5. Standings share link is aggregates-only & cannot be used to join
  const challengeRes = await fetch(`${API_BASE}/groups/${group.id}/challenge`, {
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  const challenge = await challengeRes.json();
  assert(challengeRes.status === 200 && typeof challenge.shareToken === "string" && challenge.shareToken.length === 32,
    "GET /groups/:id/challenge returns signed 32-char shareToken");

  const pubStandingsRes = await fetch(`${API_BASE}/public/standings/${group.id}?sig=${challenge.shareToken}`);
  const pubStandings = await pubStandingsRes.json();
  const rawPub = JSON.stringify(pubStandings);
  assert(pubStandingsRes.status === 200 && pubStandings.totalMembers >= 2,
    "Public GET /public/standings/:id?sig=... returns 200 with aggregate counts");
  assert(!rawPub.includes(group.name) && !rawPub.includes(group.inviteCode) && !rawPub.includes("QA Circle Owner"),
    "Public standings payload leaks zero circle name, invite code, or member names");

  const badSigRes = await fetch(`${API_BASE}/public/standings/${group.id}?sig=tampered000`);
  assert(badSigRes.status === 404, "Tampered standings sig returns 404");

  const joinWithShareTokenRes = await fetch(`${API_BASE}/groups/join/${challenge.shareToken}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${memberToken}` },
  });
  assert(joinWithShareTokenRes.status === 404, "Standings shareToken cannot be used to join the circle (404)");

  // 6. Share OG route
  const ogRes = await fetch(`${API_BASE}/share/standings/${group.id}?sig=${challenge.shareToken}`);
  const ogHtml = await ogRes.text();
  assert(ogRes.status === 200 && ogHtml.includes(`/standings/${group.id}?sig=${challenge.shareToken}`) && !ogHtml.includes("/groups/join/"),
    "GET /share/standings/:id redirects to public /standings/:id and never contains /groups/join/");

  // 7. Non-member (logged-in outsider) gating
  const outGroupRes = await fetch(`${API_BASE}/groups/${group.id}`, { headers: { Authorization: `Bearer ${outsiderToken}` } });
  const outQListRes = await fetch(`${API_BASE}/groups/${group.id}/questions`, { headers: { Authorization: `Bearer ${outsiderToken}` } });
  const outChalRes = await fetch(`${API_BASE}/groups/${group.id}/challenge`, { headers: { Authorization: `Bearer ${outsiderToken}` } });
  const outPrivQRes = await fetch(`${API_BASE}/questions/${openQuestion.id}`, { headers: { Authorization: `Bearer ${outsiderToken}` } });
  const outJoinPreviewRes = await fetch(`${API_BASE}/groups/join/${group.inviteCode}`, { headers: { Authorization: `Bearer ${outsiderToken}` } });
  const outJoinPreview = await outJoinPreviewRes.json();
  assert(outGroupRes.status === 404 && outQListRes.status === 404 && outChalRes.status === 404 && outPrivQRes.status === 404,
    "Non-member logged-in outsider gets 404 on private circle, questions, challenge, and private question detail");
  assert(outJoinPreviewRes.status === 200 && outJoinPreview.alreadyMember === false && !outJoinPreview.groupId,
    "Non-member outsider holding invite code sees preview with alreadyMember=false (ready to join)");

  // 8. Logged-out private question detail gating
  const guestPrivQRes = await fetch(`${API_BASE}/questions/${openQuestion.id}`);
  assert(guestPrivQRes.status === 404, "Logged-out GET /questions/:privateQuestionId returns 404");

  // 9. Invite card JPEG image renders cleanly
  const cardImgRes = await fetch(`${API_BASE}/share/groups/${group.inviteCode}/image.jpg`);
  const cardBytes = (await cardImgRes.arrayBuffer()).byteLength;
  assert(cardImgRes.status === 200 && cardImgRes.headers.get("content-type")?.includes("image/jpeg") && cardBytes > 5000,
    `Invite card JPEG renders cleanly (${cardBytes} bytes)`);

  console.log("\nAll 9 API/privacy/non-member verification checks PASSED!\n");
  console.log("Read-only QA URLs:");
  console.log(`  Invite landing:         ${WEB_BASE}/groups/join/${group.inviteCode}`);
  console.log(`  Invalid invite:         ${WEB_BASE}/groups/join/invalidcode999`);
  console.log(`  Public standings share: ${WEB_BASE}/standings/${group.id}?sig=${challenge.shareToken}`);
  console.log(`  Direct private circle:  ${WEB_BASE}/groups/${group.id}`);
  console.log(`  Disposable QA logins:   ${owner.email} / ${member.email} / ${outsider.email} (password: ${QA_PASS})`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
