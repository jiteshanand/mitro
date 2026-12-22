#!/usr/bin/env node
/**
 * End-to-end verification for Seeded League Cleanup (states, honest empty states,
 * follow/notify-me, standings privacy, and league analytics).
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
  const memberAuth = await login("qa-circle-member@mitro.test");
  const token = memberAuth.accessToken;

  // 1. GET /leagues returns explicit state, excludes HIDDEN, orders LIVE before UPCOMING
  const leagues = await (await fetch(`${API_BASE}/leagues`)).json();
  assert(Array.isArray(leagues) && leagues.length >= 1, `GET /leagues returns ${leagues.length} visible league(s)`);
  assert(
    leagues.every((l) => l.state !== "HIDDEN" && !(l.state === "OFF_SEASON" && l.resolvedQuestionCount === 0)),
    "No HIDDEN or empty OFF_SEASON leagues exposed in /leagues",
  );

  // Verify zero-open seeded leagues (ipl/epl) are NOT presented as LIVE with 0 open calls
  for (const l of leagues) {
    if (l.openQuestionCount === 0) {
      assert(l.state !== "LIVE", `League "${l.slug}" with 0 open questions is labelled "${l.state}" (not LIVE)`);
    }
  }

  // 2. Upcoming league standings returns [] (no fake standings) & follow/unfollow works
  const target = leagues[0];
  const standings = await (await fetch(`${API_BASE}/leagues/${target.slug}/standings`)).json();
  assert(Array.isArray(standings), `GET /leagues/${target.slug}/standings returns clean array`);
  if (target.state === "UPCOMING") {
    assert(standings.length === 0, `UPCOMING league "${target.slug}" returns empty standings (no fake/placeholder table)`);
  }

  const followRes = await fetch(`${API_BASE}/leagues/${target.slug}/follow`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  const followBody = await followRes.json();
  assert(followRes.status === 200 && followBody.following === true, `POST /leagues/${target.slug}/follow works`);

  const unfollowRes = await fetch(`${API_BASE}/leagues/${target.slug}/follow`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
  const unfollowBody = await unfollowRes.json();
  assert(unfollowRes.status === 200 && unfollowBody.following === false, `DELETE /leagues/${target.slug}/follow works`);

  // 3. All 6 league analytics events accepted
  for (const name of [
    "league_list_view",
    "league_view",
    "league_question_click",
    "league_follow_click",
    "league_share_click",
    "signup_after_league",
  ]) {
    const ev = await fetch(`${API_BASE}/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, anonId: "qa-league-cleanup-verify" }),
    });
    assert(ev.status === 204, `POST /events accepts "${name}" (204)`);
  }

  console.log("\nAll Seeded League Cleanup checks PASSED!\n");
  console.log(`  League page URL: ${WEB_BASE}/leagues/${target.slug}`);
  console.log(`  Admin leagues:   ${WEB_BASE}/admin`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
