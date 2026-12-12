import { test } from "node:test";
import assert from "node:assert/strict";

process.env.ADMIN_SESSION_SECRET = "test-dummy-secret";

const { createAdminToken, verifyAdminToken } = await import("../lib/utils/adminSession.ts");
const { isBlocked, recordFailure } = await import("../lib/utils/rateLimit.ts");

const HOUR = 60 * 60 * 1000;

test("admin token: valid token verifies", () => {
  const now = Date.now();
  assert.equal(verifyAdminToken(createAdminToken(now), now), true);
});

test("admin token: legacy value, tampered signature and expired token are rejected", () => {
  const now = Date.now();
  const token = createAdminToken(now);
  const tampered = token.slice(0, -1) + (token.endsWith("0") ? "1" : "0");

  assert.equal(verifyAdminToken("1", now), false);
  assert.equal(verifyAdminToken(tampered, now), false);
  assert.equal(verifyAdminToken(createAdminToken(now - 13 * HOUR), now), false);
});

test("admin token: verification fails without a secret", () => {
  const saved = {
    ADMIN_SESSION_SECRET: process.env.ADMIN_SESSION_SECRET,
    GOOGLE_SCRIPT_SECRET: process.env.GOOGLE_SCRIPT_SECRET,
    ADMIN_PASSWORD: process.env.ADMIN_PASSWORD
  };
  const now = Date.now();
  const token = createAdminToken(now);

  try {
    delete process.env.ADMIN_SESSION_SECRET;
    delete process.env.GOOGLE_SCRIPT_SECRET;
    delete process.env.ADMIN_PASSWORD;
    assert.equal(verifyAdminToken(token, now), false);
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("rate limit: blocks after 10 failures and unblocks after the window", () => {
  const key = "203.0.113.7";
  const t0 = Date.now();

  for (let i = 0; i < 9; i++) recordFailure(key, t0);
  assert.equal(isBlocked(key, t0), false);

  recordFailure(key, t0);
  assert.equal(isBlocked(key, t0), true);
  assert.equal(isBlocked(key, t0 + 10 * 60 * 1000), false);
});

const { pickAssignmentByIdentity } = await import("../lib/utils/phone.ts");

test("pickAssignmentByIdentity matches stored phones with punctuation and 08/628/+628 input", () => {
  const rows = [
    { id: "a1", recruitment_candidates: { full_name: "Budi  Santoso", phone_number: "+62 812-3456-7890" } },
    { id: "a2", recruitment_candidates: { full_name: "Budi Santoso", phone_number: "6289999999999" } }
  ];
  for (const input of ["081234567890", "6281234567890", "+6281234567890", "0812-3456-7890"]) {
    const hit = pickAssignmentByIdentity(rows, "budi santoso", input);
    assert.equal(hit?.assignment.id, "a1", input);
  }
});

test("pickAssignmentByIdentity never crosses candidates (wrong phone, wrong name, short number)", () => {
  const rows = [{ id: "a1", recruitment_candidates: { full_name: "Budi", phone_number: "6281234567890" } }];
  assert.equal(pickAssignmentByIdentity(rows, "Budi", "081234567891"), null);
  assert.equal(pickAssignmentByIdentity(rows, "Andi", "081234567890"), null);
  assert.equal(pickAssignmentByIdentity(rows, "Budi", "0812"), null);
});
