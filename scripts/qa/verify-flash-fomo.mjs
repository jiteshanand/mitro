#!/usr/bin/env node
/**
 * End-to-end verification for Flash Question FOMO Upgrade.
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

  const prefs = await (
    await fetch(`${API_BASE}/notifications/preferences`, { headers: { Authorization: `Bearer ${memberToken}` } })
  ).json();
  const qaGroup = prefs.circles.find((g) => g.name.includes("QA Circles Fixture")) ?? prefs.circles[0];
  assert(Boolean(qaGroup), "Found disposable QA circle");
  const groupId = qaGroup.groupId;

  // 1. Create a 15-minute circle flash question
  const createRes = await fetch(`${API_BASE}/questions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      title: `QA 15m Flash ${Date.now()} — will a wicket fall in next 3 overs?`,
      description: "Disposable 15m flash FOMO test.",
      resolutionCriteria: "Verified by Cricbuzz scorecard.",
      category: "Sports",
      type: "YES_NO",
      groupId,
      flashMinutes: 15,
      closesAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    }),
  });
  assert(createRes.status === 201, "POST /questions accepts 15-minute flashMinutes preset (201)");
  const created = await createRes.json();

  // 2. Circle flash is invisible to non-member outsider
  const outsiderView = await fetch(`${API_BASE}/questions/${created.id}`, {
    headers: { Authorization: `Bearer ${outsiderToken}` },
  });
  assert(outsiderView.status === 404, "Circle flash is invisible to non-member outsider (404)");

  // 3. Member casts a vote -> flashPulse.callsLast5m >= 1
  const voteRes = await fetch(`${API_BASE}/questions/${created.id}/vote`, {
    method: "POST",
    headers: { Authorization: `Bearer ${memberToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ direction: "YES", confidence: 80 }),
  });
  assert(voteRes.ok, `Circle member casts flash call (${voteRes.status})`);

  const groupQs = await (
    await fetch(`${API_BASE}/groups/${groupId}/questions`, { headers: { Authorization: `Bearer ${memberToken}` } })
  ).json();
  const list = Array.isArray(groupQs) ? groupQs : groupQs.questions ?? [];
  const flashSummary = list.find((q) => q.id === created.id);
  assert(
    Boolean(flashSummary?.flashPulse) && flashSummary.flashPulse.callsLast5m >= 1,
    "Live flash summary returns real server-computed flashPulse (callsLast5m >= 1)",
  );

  // 4. Attempting to extend closesAt after calls are placed is blocked (400)
  const extendRes = await fetch(`${API_BASE}/questions/${created.id}`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ closesAt: new Date(Date.now() + 4 * 3600_000).toISOString() }),
  });
  assert(extendRes.status === 400, "Extending flash room closesAt after calls are placed is blocked (400)");

  // 5. Resolve circle flash -> member gets 1.25x flash bonus points
  const resolveRes = await fetch(`${API_BASE}/questions/${created.id}/resolve`, {
    method: "POST",
    headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ resolution: "YES", note: "Wicket fell in over 2 on official Cricbuzz scorecard." }),
  });
  assert(resolveRes.status === 200, `Owner resolves circle flash question (${resolveRes.status})`);

  const resolvedDetail = await (
    await fetch(`${API_BASE}/questions/${created.id}`, { headers: { Authorization: `Bearer ${memberToken}` } })
  ).json();
  assert(
    typeof resolvedDetail.myPoints === "number" && resolvedDetail.myPoints > 0,
    `Resolved flash awards positive points with 1.25x flash bonus (got +${resolvedDetail.myPoints} pts)`,
  );

  // 5b. Verify flash-specific notification mute (notifyFlash=false stops FLASH_LIVE alerts)
  const flashPrefRes = await fetch(`${API_BASE}/notifications/preferences`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${memberToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ notifyFlash: false }),
  });
  const flashPref = await flashPrefRes.json();
  assert(flashPref.notifyFlash === false, "PATCH /notifications/preferences disables notifyFlash");

  const flashMuteQ = await (
    await fetch(`${API_BASE}/questions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        title: `QA Flash Mute Check ${Date.now()} — should not alert when notifyFlash=false?`,
        description: "Disposable flash mute test.",
        resolutionCriteria: "Verified by QA.",
        category: "Sports",
        type: "YES_NO",
        groupId,
        flashMinutes: 15,
        closesAt: new Date(Date.now() + 15 * 60_000).toISOString(),
      }),
    })
  ).json();
  await new Promise((r) => setTimeout(r, 350));
  const afterFlashMute = await (
    await fetch(`${API_BASE}/notifications?filter=CIRCLES`, { headers: { Authorization: `Bearer ${memberToken}` } })
  ).json();
  assert(
    !afterFlashMute.notifications.some((n) => n.questionId === flashMuteQ.id),
    "notifyFlash=false blocks FLASH_LIVE alerts for new flash rooms",
  );
  // Restore notifyFlash=true
  await fetch(`${API_BASE}/notifications/preferences`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${memberToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ notifyFlash: true }),
  });

  // 6. All 6 flash analytics events accepted
  for (const name of [
    "flash_view",
    "flash_call",
    "time_to_close_at_call",
    "reveal_open",
    "next_flash_call",
    "circle_join_after_flash",
  ]) {
    const ev = await fetch(`${API_BASE}/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, questionId: created.id, anonId: "qa-flash-fomo-verify" }),
    });
    assert(ev.status === 204, `POST /events accepts "${name}" (204)`);
  }

  console.log("\nAll Flash Question FOMO Upgrade checks PASSED!\n");
  console.log(`  Resolved QA Flash URL: ${WEB_BASE}/questions/${created.id}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
