#!/usr/bin/env node
/**
 * End-to-end verification for Safety: Report, Block, Mute + Moderation Queue.
 * Uses disposable QA users only (zero impact on real users).
 */
const API_BASE = process.env.API_BASE || "http://127.0.0.1:4000";
const WEB_BASE = process.env.WEB_BASE || "https://mitro.social";
const QA_PASS = "QaCirclePass123!";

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
  return res.json();
}

async function main() {
  const ownerAuth = await login("qa-circle-owner@mitro.test");
  const memberAuth = await login("qa-circle-member@mitro.test");
  const outsiderAuth = await login("qa-circle-outsider@mitro.test");
  const ownerToken = ownerAuth.accessToken;
  const memberToken = memberAuth.accessToken;
  const outsiderToken = outsiderAuth.accessToken;

  // 1. Report a profile -> 201 with snapshot & confirmation; second report from same user -> deduped (200)
  const r1 = await fetch(`${API_BASE}/reports`, {
    method: "POST",
    headers: { Authorization: `Bearer ${outsiderToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      targetType: "USER",
      targetId: ownerAuth.user.id,
      reason: "SPAM_SCAM",
      note: "QA safety test report 1",
    }),
  });
  assert(r1.status === 201 || r1.status === 200, `POST /reports on USER succeeds (${r1.status})`);
  const r1Body = await r1.json();
  assert(r1Body.message.includes("You won't be named"), "Report response confirms reporter anonymity");

  const r2 = await fetch(`${API_BASE}/reports`, {
    method: "POST",
    headers: { Authorization: `Bearer ${outsiderToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      targetType: "USER",
      targetId: ownerAuth.user.id,
      reason: "SPAM_SCAM",
      note: "QA updated note",
    }),
  });
  const r2Body = await r2.json();
  assert(r2.status === 200 && r2Body.deduped === true, "Duplicate report from same user+target is deduped (200, deduped=true)");

  // 2. Block flow: follow first -> block removes follows both ways & prevents re-follow; silent (no notification to blocked user)
  await fetch(`${API_BASE}/users/qa_owner_test/follow`, {
    method: "POST",
    headers: { Authorization: `Bearer ${memberToken}` },
  });

  const beforeNotifs = (
    await (await fetch(`${API_BASE}/notifications`, { headers: { Authorization: `Bearer ${ownerToken}` } })).json()
  ).notifications.length;

  const blockRes = await fetch(`${API_BASE}/safety/block/${ownerAuth.user.id}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${memberToken}` },
  });
  assert(blockRes.status === 200, "POST /safety/block/:userId succeeds");

  const afterNotifs = (
    await (await fetch(`${API_BASE}/notifications`, { headers: { Authorization: `Bearer ${ownerToken}` } })).json()
  ).notifications.length;
  assert(afterNotifs === beforeNotifs, "Block is silent — blocked user receives ZERO notification");

  const blockedFollowAttempt = await fetch(`${API_BASE}/users/qa_owner_test/follow`, {
    method: "POST",
    headers: { Authorization: `Bearer ${memberToken}` },
  });
  assert(blockedFollowAttempt.status === 403, "Follow is blocked while user block is active (403)");

  // 3. /safety/blocked lists blocked user; unblock removes entry and does NOT restore follow
  const listRes = await (
    await fetch(`${API_BASE}/safety/blocked`, { headers: { Authorization: `Bearer ${memberToken}` } })
  ).json();
  assert(listRes.blocked.some((b) => b.userId === ownerAuth.user.id), "GET /safety/blocked lists blocked user");

  await fetch(`${API_BASE}/safety/block/${ownerAuth.user.id}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${memberToken}` },
  });
  const afterUnblockProfile = await (
    await fetch(`${API_BASE}/users/qa_owner_test/public-profile`, { headers: { Authorization: `Bearer ${memberToken}` } })
  ).json();
  assert(afterUnblockProfile.isFollowing === false, "Unblock does NOT restore prior follows");

  // 4. Mute & Unmute
  const muteRes = await fetch(`${API_BASE}/safety/mute/${ownerAuth.user.id}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${memberToken}` },
  });
  assert(muteRes.status === 200, "POST /safety/mute/:userId succeeds");
  const listMute = await (
    await fetch(`${API_BASE}/safety/blocked`, { headers: { Authorization: `Bearer ${memberToken}` } })
  ).json();
  assert(listMute.muted.some((m) => m.userId === ownerAuth.user.id), "GET /safety/blocked lists muted user");
  await fetch(`${API_BASE}/safety/mute/${ownerAuth.user.id}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${memberToken}` },
  });

  // 5. Appeal submission works
  const appealRes = await fetch(`${API_BASE}/safety/appeal`, {
    method: "POST",
    headers: { Authorization: `Bearer ${outsiderToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ message: "QA test appeal verifying the appeal submission endpoint works cleanly." }),
  });
  assert(appealRes.status === 201, "POST /safety/appeal succeeds (201)");

  // 6. All 6 safety analytics events accepted
  for (const name of [
    "report_submitted",
    "report_reviewed",
    "block_created",
    "mute_created",
    "auto_hide_triggered",
    "appeal_submitted",
  ]) {
    const ev = await fetch(`${API_BASE}/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, anonId: "qa-safety-verify" }),
    });
    assert(ev.status === 204, `POST /events accepts "${name}" (204)`);
  }

  console.log("\nAll Safety + Report + Block + Mute checks PASSED!\n");
  console.log(`  Blocked/muted management: ${WEB_BASE}/me#blocked`);
  console.log(`  Community rules & appeal: ${WEB_BASE}/rules`);
  console.log(`  Admin moderation queue:   ${WEB_BASE}/admin`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
