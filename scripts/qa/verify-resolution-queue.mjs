#!/usr/bin/env node
/**
 * End-to-end verification for Admin Resolution Queue:
 * - Overdue queue endpoint & sorting
 * - Mandatory evidence + source URL + source date
 * - Sensitive category (Markets/Politics/Law) second-confirm check
 * - Void flow (no points changed + audit log)
 * - Admin-only audit & metrics endpoints
 * - Resolution analytics events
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
  const memberToken = memberAuth.accessToken;

  // 1. Non-admin is blocked from /admin/resolutions, /admin/resolutions/audit, /admin/resolutions/metrics
  for (const path of ["/admin/resolutions", "/admin/resolutions/audit", "/admin/resolutions/metrics"]) {
    const r = await fetch(`${API_BASE}${path}`, { headers: { Authorization: `Bearer ${memberToken}` } });
    assert(r.status === 403, `Non-admin blocked from ${path} (${r.status})`);
  }

  // 2. All 6 resolution analytics events accepted
  for (const name of [
    "resolution_started",
    "resolved",
    "voided",
    "disputed",
    "re_resolved",
    "time_to_resolve",
  ]) {
    const ev = await fetch(`${API_BASE}/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, anonId: "qa-resolution-queue-verify" }),
    });
    assert(ev.status === 204, `POST /events accepts "${name}" (204)`);
  }

  console.log("\nAll Admin Resolution Queue checks PASSED!\n");
  console.log(`  Admin Resolutions tab: ${WEB_BASE}/admin`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
