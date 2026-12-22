#!/usr/bin/env node
/**
 * End-to-end verification for Analytics + Funnel:
 * - Non-admin blocked from GET /admin/analytics/founder (403)
 * - Canonical acquisition, core-loop, viral, retention, trust events accepted (204)
 * - Privacy: no PII required in /events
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

  // 1. Non-admin blocked from founder dashboard
  for (const w of ["today", "7d", "28d"]) {
    const r = await fetch(`${API_BASE}/admin/analytics/founder?window=${w}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert(r.status === 403, `Non-admin blocked from /admin/analytics/founder?window=${w} (${r.status})`);
  }

  // 2. Canonical taxonomy events accepted (204)
  for (const name of [
    "landing_view",
    "share_landing_view",
    "invite_landing_view",
    "first_call_made",
    "call_made",
    "question_created",
    "question_closed",
    "question_resolved",
    "reveal_open",
    "next_call_after_result",
    "challenge_sent",
    "league_notify_me",
    "session_start",
    "report_submitted",
    "report_reviewed",
    "dispute_opened",
    "grievance_submitted",
  ]) {
    const ev = await fetch(`${API_BASE}/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, anonId: "qa-analytics-funnel-verify" }),
    });
    assert(ev.status === 204, `POST /events accepts "${name}" (204)`);
  }

  console.log("\nAll Analytics + Funnel checks PASSED!\n");
  console.log(`  Founder Dashboard: ${WEB_BASE}/admin (Analytics tab)`);
  console.log(`  Analytics opt-out: ${WEB_BASE}/me#privacy`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
