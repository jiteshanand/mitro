#!/usr/bin/env node
/**
 * End-to-end verification for Result / Reveal Share Card + Notification Preferences.
 * Uses existing resolved public question + disposable QA users/circle (zero impact on real users).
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

async function main() {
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

  const hasEvidence = Boolean(resolvedQ.resolutionNote?.trim() && resolvedQ.resolutionSourceUrl?.trim());
  assert(shareHtml.includes("See evidence") === hasEvidence,
    `Evidence claim in share OG text matches actual evidence presence (hasEvidence=${hasEvidence})`);

  const qImgRes = await fetch(`${API_BASE}/share/questions/${resolvedQ.id}/image.jpg`);
  const qImgBytes = (await qImgRes.arrayBuffer()).byteLength;
  assert(qImgRes.status === 200 && qImgRes.headers.get("content-type")?.includes("image/jpeg") && qImgBytes > 5000,
    `Resolved public question OG JPEG renders cleanly (${qImgBytes} bytes)`);

  // 2. Circle weekly standings OG page + JPEG card (aggregates-only)
  const ownerToken = await login("qa-circle-owner@mitro.test");
  const fixtureGroup = await prisma.group.findFirst({ where: { name: "QA Circles Fixture (disposable)" } });
  assert(Boolean(fixtureGroup), "Found disposable QA fixture circle");

  const chalRes = await fetch(`${API_BASE}/groups/${fixtureGroup.id}/challenge`, {
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  const chal = await chalRes.json();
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
  assert(standImgRes.status === 200 && standImgRes.headers.get("content-type")?.includes("image/jpeg") && standImgBytes > 5000,
    `Standings public aggregates-only OG JPEG renders cleanly (${standImgBytes} bytes)`);

  // 3. Notification preferences GET + PATCH roundtrip
  const prefsGet1 = await fetch(`${API_BASE}/notifications/preferences`, {
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  const p1 = await prefsGet1.json();
  assert(prefsGet1.status === 200 && typeof p1.notifyResults === "boolean" && typeof p1.notifyCircleWeekly === "boolean" && typeof p1.notifyMilestones === "boolean",
    "GET /notifications/preferences returns all 3 preference flags");

  const prefsPatchOff = await fetch(`${API_BASE}/notifications/preferences`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ notifyMilestones: false }),
  });
  const p2 = await prefsPatchOff.json();
  assert(prefsPatchOff.status === 200 && p2.notifyMilestones === false, "PATCH /notifications/preferences disables notifyMilestones");

  await fetch(`${API_BASE}/notifications/preferences`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ notifyMilestones: true }),
  });
  console.log("  PASS: Restored notifyMilestones=true on disposable QA user");

  // 4. New funnel analytics events accepted by POST /events
  for (const name of ["reveal_open", "share_landing_view", "next_call_after_result", "circle_join_after_result"]) {
    const evRes = await fetch(`${API_BASE}/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, questionId: resolvedQ.id, anonId: "qa-verify-anon", meta: { qa: true } }),
    });
    assert(evRes.ok, `POST /events accepts "${name}" (${evRes.status})`);
  }

  console.log("\nAll Result/Reveal Share Card & Notification Preference checks PASSED!\n");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
