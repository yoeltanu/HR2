import { test } from "node:test";
import assert from "node:assert/strict";
import { loadGas } from "./e2e-local/gas-fake.mjs";

process.env.GOOGLE_SCRIPT_SECRET = "s";
const { createAdminToken, createInvitationToken, readInvitationToken, verifyAdminToken } = await import("../lib/utils/adminSession.ts");

const create = (gas, id, deadlineMs) =>
  gas.post({ action: "createInvitation", codeHash: `h-${id}`, invitation: { id, fullName: "P", whatsapp: `62855${id}`, positionApplied: "X", level: 1, deadlineAt: new Date(Date.now() + deadlineMs).toISOString() } });
const submit = (gas, id) => gas.post({ action: "submitInvitation", id, record: { candidate: { fullName: "P" }, combined: {} } });

test("batas waktu: toleransi 5 menit saat submit, lewat itu ditolak tanpa hasil", () => {
  const gas = loadGas();
  create(gas, "a", -60_000);
  create(gas, "b", -6 * 60_000);
  assert.equal(submit(gas, "a").success, true);
  assert.equal(submit(gas, "b").code, "expired");
  assert.equal(gas.table("Candidates").length, 1);
});

test("hasil dihapus dari dashboard lalu submit ulang: tidak ada baris baru", () => {
  const gas = loadGas();
  create(gas, "a", 60_000);
  submit(gas, "a");
  gas.post({ action: "deleteCandidates", candidateIds: ["MAN-a"] });
  assert.equal(submit(gas, "a").already, true);
  assert.equal(gas.table("Candidates").length, 1);
  assert.equal(gas.post({ action: "revokeInvitation", id: "a" }).code, "used");
});

test("tulis hasil berhasil tetapi status belum tertandai: retry memakai hasil yang sama", () => {
  const gas = loadGas();
  create(gas, "a", 60_000);
  gas.post({ action: "submitAssessment", record: { candidate_id: "MAN-a", candidate: {} } });
  assert.equal(submit(gas, "a").already, true);
  assert.equal(gas.post({ action: "getInvitation", id: "a" }).invitation.status, "used");
  assert.equal(gas.table("Candidates").length, 1);
});

test("undangan baru untuk nomor sama ditahan selama undangan lama masih bisa submit (toleransi)", () => {
  const gas = loadGas();
  create(gas, "a", -60_000);
  const again = gas.post({ action: "createInvitation", codeHash: "h2", invitation: { id: "a2", whatsapp: "62855a", deadlineAt: new Date(Date.now() + 60_000).toISOString() } });
  assert.equal(again.code, "duplicate_active");
});

test("secret salah ditolak dan lock selalu dilepas", () => {
  const gas = loadGas();
  assert.equal(gas.post({ action: "listInvitations", secret: "lain" }).success, false);
  assert.equal(submit(gas, "tidak-ada").code, "not_found");
  assert.equal(gas.locks.held, false);
});

test("token peserta dan token admin tidak bisa saling dipakai", () => {
  const token = createInvitationToken("abc");
  assert.equal(readInvitationToken(token), "abc");
  assert.equal(readInvitationToken(token.replace("abc", "abd")), "");
  assert.equal(verifyAdminToken(token), false);
  assert.equal(readInvitationToken(createAdminToken()), "");
});
