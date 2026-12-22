#!/usr/bin/env node
/**
 * End-to-end verification for Public Profile + Track Record (Visibility, Usernames, Follow, Privacy, Analytics).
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
  const ownerId = ownerAuth.user.id;

  // 1. Set MEMBERS_ONLY and verify logged-out gets restricted payload + 403 on forecast-stats
  await fetch(`${API_BASE}/users/me/privacy`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ profileVisibility: "MEMBERS_ONLY", showOpenCalls: false }),
  });

  const guestMembersOnly = await (await fetch(`${API_BASE}/users/${ownerId}/public-profile`)).json();
  assert(guestMembersOnly.restricted === "MEMBERS_ONLY" && !guestMembersOnly.trackRecord && guestMembersOnly.displayName === "",
    "Logged-out visitor on MEMBERS_ONLY profile sees restricted state with zero stats/calls/name");

  const guestStats403 = await fetch(`${API_BASE}/users/${ownerId}/forecast-stats`);
  assert(guestStats403.status === 403, "Logged-out GET /users/:id/forecast-stats on MEMBERS_ONLY returns 403");

  const memberView = await (
    await fetch(`${API_BASE}/users/${ownerId}/public-profile`, { headers: { Authorization: `Bearer ${memberToken}` } })
  ).json();
  assert(!memberView.restricted && Boolean(memberView.trackRecord), "Logged-in member can view MEMBERS_ONLY profile");

  // 2. Switch to PUBLIC + custom username + showCirclesCount
  const pubPatch = await fetch(`${API_BASE}/users/me/privacy`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ profileVisibility: "PUBLIC", username: "qa_owner_test", showCirclesCount: true, showOpenCalls: false }),
  });
  assert(pubPatch.status === 200, "PATCH /users/me/privacy sets PUBLIC + @qa_owner_test");

  const guestPublicRes = await fetch(`${API_BASE}/users/qa_owner_test/public-profile`);
  const guestPublic = await guestPublicRes.json();
  const rawPublic = JSON.stringify(guestPublic);
  assert(guestPublicRes.status === 200 && !guestPublic.restricted && guestPublic.username === "qa_owner_test" && Boolean(guestPublic.trackRecord),
    "Logged-out visitor sees PUBLIC profile via /users/@username with trackRecord");
  assert(guestPublic.circlesCount >= 1 && !rawPublic.includes("QA Circles Fixture") && !rawPublic.includes("QA Fixture"),
    "Public profile shows circlesCount only and leaks ZERO private circle names, questions, or votes");
  assert((guestPublic.openCalls ?? []).length === 0, "Open calls are hidden by default when showOpenCalls=false");

  // 3. Follow & Unfollow
  const followRes = await fetch(`${API_BASE}/users/qa_owner_test/follow`, {
    method: "POST",
    headers: { Authorization: `Bearer ${memberToken}` },
  });
  const followData = await followRes.json();
  assert(followRes.status === 200 && followData.following === true && followData.followerCount >= 1,
    "POST /users/:username/follow works and increments followerCount");

  const unfollowRes = await fetch(`${API_BASE}/users/qa_owner_test/follow`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${memberToken}` },
  });
  const unfollowData = await unfollowRes.json();
  assert(unfollowRes.status === 200 && unfollowData.following === false, "DELETE /users/:username/follow works");

  // 4. Switch to PRIVATE and verify logged-in member cannot view or follow
  await fetch(`${API_BASE}/users/me/privacy`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ profileVisibility: "PRIVATE" }),
  });

  const privView = await (
    await fetch(`${API_BASE}/users/${ownerId}/public-profile`, { headers: { Authorization: `Bearer ${memberToken}` } })
  ).json();
  assert(privView.restricted === "PRIVATE" && !privView.trackRecord && privView.displayName === "",
    "PRIVATE profile hides stats/calls/name even from logged-in members");

  const privStats403 = await fetch(`${API_BASE}/users/${ownerId}/forecast-stats`, {
    headers: { Authorization: `Bearer ${memberToken}` },
  });
  assert(privStats403.status === 403, "PRIVATE profile /forecast-stats returns 403 for other members");

  const privFollow403 = await fetch(`${API_BASE}/users/${ownerId}/follow`, {
    method: "POST",
    headers: { Authorization: `Bearer ${memberToken}` },
  });
  assert(privFollow403.status === 403, "Cannot follow a PRIVATE profile (403)");

  // Restore PUBLIC on disposable QA owner for easy browser inspection, and verify owner-preview respects showOpenCalls=false
  await fetch(`${API_BASE}/users/me/privacy`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ profileVisibility: "PUBLIC", username: "qa_owner_test", showOpenCalls: false }),
  });

  const selfPreview = await (
    await fetch(`${API_BASE}/users/qa_owner_test/public-profile`, { headers: { Authorization: `Bearer ${ownerToken}` } })
  ).json();
  assert((selfPreview.openCalls ?? []).length === 0, "Owner preview also hides openCalls when showOpenCalls=false");
  assert(
    (selfPreview.recentResolvedCalls?.length ?? 0) === Math.min(10, selfPreview.trackRecord?.resolvedCalls ?? 0),
    "resolvedCalls count matches recentResolvedCalls list length exactly",
  );

  // Also ensure disposable PRIVATE and MEMBERS_ONLY (empty track record) profiles exist for easy browser QA
  await fetch(`${API_BASE}/users/me/privacy`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${memberToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ profileVisibility: "PRIVATE", username: "qa_private_test" }),
  });
  const guestPrivRes = await (await fetch(`${API_BASE}/users/qa_private_test/public-profile`)).json();
  assert(guestPrivRes.restricted === "PRIVATE", "Logged-out visit to /u/qa_private_test returns restricted=PRIVATE");

  await fetch(`${API_BASE}/users/me/privacy`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${outsiderToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ profileVisibility: "MEMBERS_ONLY", username: "qa_members_test" }),
  });
  const guestMembersRes = await (await fetch(`${API_BASE}/users/qa_members_test/public-profile`)).json();
  assert(guestMembersRes.restricted === "MEMBERS_ONLY", "Logged-out visit to /u/qa_members_test returns restricted=MEMBERS_ONLY");
  const memberEmptyRes = await (
    await fetch(`${API_BASE}/users/qa_members_test/public-profile`, { headers: { Authorization: `Bearer ${ownerToken}` } })
  ).json();
  assert(
    !memberEmptyRes.restricted && memberEmptyRes.trackRecord?.resolvedCalls === 0,
    "Logged-in visit to /u/qa_members_test shows empty track record (0 resolved calls)",
  );

  // 5. All 7 profile analytics events accepted
  for (const name of [
    "profile_view",
    "profile_share",
    "follow_click",
    "challenge_click",
    "privacy_toggle",
    "leaderboard_profile_click",
    "signup_after_profile",
  ]) {
    const ev = await fetch(`${API_BASE}/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, anonId: "qa-profile-anon", meta: { qa: true } }),
    });
    assert(ev.ok, `POST /events accepts "${name}" (${ev.status})`);
  }

  console.log("\nAll Public Profile + Track Record checks PASSED!\n");
  console.log(`  Public QA profile URL:             ${WEB_BASE}/u/qa_owner_test`);
  console.log(`  Private QA profile URL:            ${WEB_BASE}/u/qa_private_test`);
  console.log(`  Members-only / Empty QA profile:   ${WEB_BASE}/u/qa_members_test`);
  console.log(`  Alias /profile URL:                ${WEB_BASE}/profile/qa_owner_test`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
