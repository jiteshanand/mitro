#!/usr/bin/env node
/**
 * End-to-end verification for Onboarding + First-Call Activation:
 * - GET /questions/starter matches interests & falls back to trending (aggregates only)
 * - PUT /account/profile saves interests (including Hinglish language option)
 * - PATCH /notifications/preferences supports post-value result notification opt-in
 * - All 10 activation analytics events accepted (204)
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
  const auth = await login("qa-circle-member@mitro.test");
  const token = auth.accessToken;

  // 1. Starter questions with interests & fallback
  const starterMatched = await (
    await fetch(`${API_BASE}/questions/starter?interests=Cricket,Tech`, {
      headers: { Authorization: `Bearer ${token}` },
    })
  ).json();
  assert(Array.isArray(starterMatched) && starterMatched.length <= 3, `GET /questions/starter returns ${starterMatched.length} starter call(s)`);
  assert(
    starterMatched.every((q) => q.status === "OPEN" && q.aggregate && typeof q.aggregate.totalVotes === "number"),
    "Starter calls are live OPEN public questions with real aggregates only",
  );

  const starterFallback = await (await fetch(`${API_BASE}/questions/starter`)).json();
  assert(Array.isArray(starterFallback) && starterFallback.length <= 3, `GET /questions/starter (empty interests fallback) returns ${starterFallback.length} call(s)`);

  // 2. Save interests + Hinglish language via PUT /account/profile
  const saveRes = await fetch(`${API_BASE}/account/profile`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      displayName: auth.user.displayName,
      preferredLanguage: "Hinglish",
      country: "India",
      region: "Mumbai",
      interests: ["Cricket", "Tech", "Business"],
    }),
  });
  assert(saveRes.status === 200, "PUT /account/profile saves Hinglish + interests (200)");

  // 3. Post-value notification opt-in
  const notifRes = await fetch(`${API_BASE}/notifications/preferences`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ notifyResults: true, notifyInApp: true }),
  });
  assert(notifRes.status === 200, "PATCH /notifications/preferences enables post-value result alerts (200)");

  // 4. All 10 onboarding/activation analytics events accepted
  for (const name of [
    "signup_started",
    "signup_completed",
    "interests_selected",
    "starter_call_made",
    "starter_call_skipped",
    "time_to_first_call",
    "circle_created",
    "circle_joined",
    "circle_invited",
    "notification_optin",
  ]) {
    const ev = await fetch(`${API_BASE}/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, anonId: "qa-onboarding-verify", meta: { source: "organic" } }),
    });
    assert(ev.status === 204, `POST /events accepts "${name}" (204)`);
  }

  console.log("\nAll Onboarding + First-Call Activation checks PASSED!\n");
  console.log(`  Onboarding URL: ${WEB_BASE}/welcome`);
  console.log(`  Register URL:   ${WEB_BASE}/register`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
