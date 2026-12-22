#!/usr/bin/env node
/**
 * End-to-end verification for Notifications Centre + Preferences + Anti-Spam.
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

  // Reset preferences to defaults on member & owner
  for (const tok of [ownerToken, memberToken]) {
    await fetch(`${API_BASE}/notifications/preferences`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${tok}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        notifyInApp: true,
        notifyResults: true,
        notifyClosingSoon: true,
        notifyCircles: true,
        notifyCircleWeekly: true,
        notifySocial: true,
        notifyMilestones: true,
        notifySystem: true,
        emailDigest: "OFF",
      }),
    });
  }

  // 1. Verify GET /notifications/preferences returns full structure + circles list
  const prefs = await (
    await fetch(`${API_BASE}/notifications/preferences`, { headers: { Authorization: `Bearer ${memberToken}` } })
  ).json();
  assert(
    prefs.notifyInApp === true && prefs.emailDigest === "OFF" && prefs.quietHoursStart === "23:00" && Array.isArray(prefs.circles),
    "GET /notifications/preferences returns full defaults (in-app on, emailDigest OFF, IST quiet hours, circles)",
  );

  // Find shared disposable QA circle
  const groups = await (
    await fetch(`${API_BASE}/groups`, { headers: { Authorization: `Bearer ${ownerToken}` } })
  ).json();
  const qaGroup = groups.find((g) => g.name.includes("QA Circles Fixture")) ?? groups[0];
  assert(Boolean(qaGroup), "Found disposable QA circle");

  // Unmute circle for member first, mark all read + clear read for clean baseline
  await fetch(`${API_BASE}/notifications/circles/${qaGroup.id}/mute`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${memberToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ muted: false }),
  });
  await fetch(`${API_BASE}/notifications/read-all`, { method: "POST", headers: { Authorization: `Bearer ${memberToken}` } });
  await fetch(`${API_BASE}/notifications/read`, { method: "DELETE", headers: { Authorization: `Bearer ${memberToken}` } });
  await fetch(`${API_BASE}/notifications/read-all`, { method: "POST", headers: { Authorization: `Bearer ${outsiderToken}` } });
  await fetch(`${API_BASE}/notifications/read`, { method: "DELETE", headers: { Authorization: `Bearer ${outsiderToken}` } });

  // 2. Owner creates a new circle question -> notifies member (not owner, not outsider)
  const closesAt = new Date(Date.now() + 24 * 3600_000).toISOString();
  const qRes = await fetch(`${API_BASE}/questions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      title: `QA Notif Check ${Date.now()} — will rain hit tonight?`,
      description: "Disposable QA notification test question.",
      resolutionCriteria: "Verified by local weather report.",
      category: "Everyday",
      type: "YES_NO",
      groupId: qaGroup.id,
      closesAt,
    }),
  });
  assert(qRes.status === 201, "Owner posted circle question");
  const createdQ = await qRes.json();

  await new Promise((r) => setTimeout(r, 400));

  const memberNotifs = await (
    await fetch(`${API_BASE}/notifications?filter=CIRCLES`, { headers: { Authorization: `Bearer ${memberToken}` } })
  ).json();
  const circleNotif = memberNotifs.notifications.find((n) => n.questionId === createdQ.id || n.type === "CIRCLE_NEW_QUESTION");
  assert(Boolean(circleNotif) && memberNotifs.unreadCount >= 1, "Circle new question notifies unmuted member with unreadCount >= 1");
  assert(Boolean(circleNotif.title && circleNotif.deepLink), "Notification includes structured title and deepLink");

  const outsiderNotifs = await (
    await fetch(`${API_BASE}/notifications`, { headers: { Authorization: `Bearer ${outsiderToken}` } })
  ).json();
  assert(
    !outsiderNotifs.notifications.some((n) => n.groupId === qaGroup.id),
    "Non-member outsider receives ZERO private circle notifications",
  );

  // 3. Per-item mark-read decrements unreadCount immediately
  const beforeUnread = memberNotifs.unreadCount;
  const readOne = await (
    await fetch(`${API_BASE}/notifications/${circleNotif.id}/read`, {
      method: "POST",
      headers: { Authorization: `Bearer ${memberToken}` },
    })
  ).json();
  assert(readOne.unreadCount === Math.max(0, beforeUnread - 1), "POST /notifications/:id/read decrements unreadCount immediately");

  // 4. Mute circle -> subsequent circle question does NOT notify muted member
  const muteRes = await fetch(`${API_BASE}/notifications/circles/${qaGroup.id}/mute`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${memberToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ muted: true }),
  });
  assert(muteRes.status === 200, "PATCH /notifications/circles/:groupId/mute mutes circle");

  const qRes2 = await fetch(`${API_BASE}/questions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      title: `QA Muted Check ${Date.now()} — should not notify muted member?`,
      description: "Disposable QA mute test question.",
      resolutionCriteria: "Verified by QA.",
      category: "Everyday",
      type: "YES_NO",
      groupId: qaGroup.id,
      closesAt,
    }),
  });
  const createdQ2 = await qRes2.json();
  await new Promise((r) => setTimeout(r, 400));

  const afterMute = await (
    await fetch(`${API_BASE}/notifications?filter=CIRCLES`, { headers: { Authorization: `Bearer ${memberToken}` } })
  ).json();
  assert(
    !afterMute.notifications.some((n) => n.questionId === createdQ2.id),
    "Muted circle member receives ZERO notifications for new circle question",
  );

  // Unmute circle back
  await fetch(`${API_BASE}/notifications/circles/${qaGroup.id}/mute`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${memberToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ muted: false }),
  });

  // 5. Social notification + preference toggle stops future notifications while existing remain readable
  await fetch(`${API_BASE}/users/qa_owner_test/follow`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${memberToken}` },
  });
  await fetch(`${API_BASE}/notifications/preferences`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ notifySocial: false }),
  });
  const beforeSocialCount = (
    await (await fetch(`${API_BASE}/notifications?filter=SOCIAL`, { headers: { Authorization: `Bearer ${ownerToken}` } })).json()
  ).notifications.length;

  await fetch(`${API_BASE}/users/qa_owner_test/follow`, {
    method: "POST",
    headers: { Authorization: `Bearer ${memberToken}` },
  });
  await new Promise((r) => setTimeout(r, 300));

  const afterSocialOff = await (
    await fetch(`${API_BASE}/notifications?filter=SOCIAL`, { headers: { Authorization: `Bearer ${ownerToken}` } })
  ).json();
  assert(
    afterSocialOff.notifications.length === beforeSocialCount,
    "Turning off notifySocial stops future social notifications while existing remain readable",
  );

  // Re-enable notifySocial
  await fetch(`${API_BASE}/notifications/preferences`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ notifySocial: true }),
  });

  // 6. Clear read works
  await fetch(`${API_BASE}/notifications/read-all`, { method: "POST", headers: { Authorization: `Bearer ${memberToken}` } });
  const cleared = await (
    await fetch(`${API_BASE}/notifications/read`, { method: "DELETE", headers: { Authorization: `Bearer ${memberToken}` } })
  ).json();
  assert(cleared.ok === true, "DELETE /notifications/read clears read notifications");

  // 7. All 8 analytics events accepted
  for (const name of [
    "notification_created",
    "notification_open",
    "notification_deep_link_click",
    "mark_all_read",
    "mute_type",
    "mute_circle",
    "return_after_notification",
    "call_after_notification",
  ]) {
    const ev = await fetch(`${API_BASE}/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, anonId: "qa-notif-centre-verify" }),
    });
    assert(ev.status === 204, `POST /events accepts "${name}" (204)`);
  }

  console.log("\nAll Notifications Centre + Preferences checks PASSED!\n");
  console.log(`  Full centre URL:  ${WEB_BASE}/notifications`);
  console.log(`  Preferences URL:  ${WEB_BASE}/me#notifications`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
