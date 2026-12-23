import { test } from "node:test";
import assert from "node:assert/strict";
import { loadGas } from "./e2e-local/gas-fake.mjs";

process.env.GOOGLE_SCRIPT_SECRET = "s";
const { createAdminToken, createInvitationToken, readInvitationToken, verifyAdminToken, readAdminUser } = await import("../lib/utils/adminSession.ts");
const { rowsToCsv } = await import("../lib/utils/csv.ts");

const newGas = () => {
  const gas = loadGas();
  gas.addUser("hr", "pw-hr", "hrga");
  return gas;
};
const create = (gas, id, deadlineMs) =>
  gas.post({ action: "createInvitation", actor: "hr", codeHash: `h-${id}`, invitation: { id, fullName: "P", whatsapp: `62855${id}`, positionApplied: "X", level: 1, deadlineAt: new Date(Date.now() + deadlineMs).toISOString() } });
const submit = (gas, id) => gas.post({ action: "submitInvitation", id, record: { candidate: { fullName: "P" }, combined: {} } });

test("batas waktu tanpa toleransi: lewat sedikit pun ditolak; hasil yang sudah tersimpan tetap dikembalikan", async () => {
  const gas = newGas();
  create(gas, "a", -1000);
  assert.equal(submit(gas, "a").code, "expired");
  create(gas, "b", 300);
  assert.equal(submit(gas, "b").success, true);
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(submit(gas, "b").already, true);
  assert.equal(gas.table("Candidates").length, 1);
});

test("antre lock tidak membuat submit tepat waktu dianggap terlambat", () => {
  const gas = newGas();
  create(gas, "a", 100);
  gas.hooks.beforeWrite = () => { const until = Date.now() + 200; while (Date.now() < until); };
  assert.equal(submit(gas, "a").success, true);
});

test("hasil dihapus dari dashboard lalu submit ulang: tidak ada baris baru", () => {
  const gas = newGas();
  create(gas, "a", 60_000);
  submit(gas, "a");
  gas.post({ action: "deleteCandidates", candidateIds: ["MAN-a"] });
  assert.equal(submit(gas, "a").already, true);
  assert.equal(gas.table("Candidates").length, 1);
  assert.equal(gas.post({ action: "revokeInvitation", actor: "hr", id: "a" }).code, "used");
});

test("tulis hasil berhasil tetapi status belum tertandai: retry memakai hasil yang sama", () => {
  const gas = newGas();
  create(gas, "a", 60_000);
  gas.post({ action: "submitAssessment", record: { candidate_id: "MAN-a", candidate: {} } });
  assert.equal(submit(gas, "a").already, true);
  assert.equal(gas.post({ action: "getInvitation", id: "a" }).invitation.status, "used");
  assert.equal(gas.table("Candidates").length, 1);
});

test("secret belum dikonfigurasi: semua permintaan ditolak, termasuk secret kosong", () => {
  const gas = loadGas("");
  for (const secret of ["", "apa-saja", undefined]) {
    assert.equal(gas.post({ action: "submitAssessment", secret, record: { candidate: {} } }).message, "Unauthorized");
    assert.equal(gas.post({ action: "listInvitations", secret }).message, "Unauthorized");
    assert.equal(gas.get({ action: "getCandidates", secret }).message, "Unauthorized");
  }
  assert.equal(gas.table("Candidates").length, 0);
});

test("secret salah ditolak dan lock selalu dilepas", () => {
  const gas = newGas();
  assert.equal(gas.post({ action: "listInvitations", actor: "hr", secret: "lain" }).success, false);
  assert.equal(submit(gas, "tidak-ada").code, "not_found");
  assert.equal(gas.locks.held, false);
});

test("tidak ada akun bawaan; admin123 tidak bisa login atau dibuat", () => {
  const gas = loadGas();
  const login = (username, password) => gas.post({ action: "loginAdmin", username, password }).success;
  assert.equal(login("admin", "admin123"), false);
  gas.get({ action: "getAdminUsers", secret: "local-secret" });
  assert.equal(gas.table("AdminUsers").length, 0);
  gas.addUser("admin", "admin123", "superadmin");
  assert.equal(login("admin", "admin123"), false);
  gas.addUser("bos", "kuat-sekali", "superadmin");
  assert.equal(gas.post({ action: "addAdminUser", actor: "bos", username: "x", password: "admin123", role: "admin" }).success, false);
  assert.equal(gas.post({ action: "updateAdminUser", actor: "bos", username: "bos", password: "admin123" }).success, false);
});

test("kelola undangan hanya hrga/superadmin aktif; admin biasa tidak bisa menaikkan role sendiri", () => {
  const gas = newGas();
  gas.addUser("staf", "pw-staf", "admin");
  gas.addUser("lama", "pw", "hrga", false);
  gas.addUser("bos", "pw-bos", "superadmin");
  for (const actor of [undefined, "", "staf", "lama", "tidak-ada"]) {
    for (const action of ["createInvitation", "listInvitations", "revokeInvitation", "checkInvitationManager"]) {
      assert.equal(gas.post({ action, actor, id: "a", invitation: { id: "z" }, codeHash: "h" }).code, "forbidden", `${actor}/${action}`);
    }
  }
  const update = (actor, body) => gas.post({ action: "updateAdminUser", actor, ...body }).success;
  assert.equal(update("staf", { username: "staf", role: "hrga" }), false);
  assert.equal(update("staf", { username: "hr", password: "bajak-akun" }), false);
  assert.equal(gas.post({ action: "addAdminUser", actor: "staf", username: "n", password: "pw-baru", role: "hrga" }).success, false);
  assert.equal(update("staf", { username: "staf", password: "pw-staf-baru" }), true);
  assert.equal(update("bos", { username: "staf", role: "hrga" }), true);
  assert.equal(gas.post({ action: "checkInvitationManager", actor: "staf" }).success, true);
});

test("penguncian: permintaan yang menyela saat penulisan ditahan lock; satu hasil; tidak ada tulisan tanpa lock", () => {
  const gas = newGas();
  create(gas, "a", 60_000);
  const intruders = [];
  gas.hooks.beforeWrite = () => {
    gas.hooks.beforeWrite = null;
    intruders.push(submit(gas, "a"), create(gas, "a2", 60_000));
  };
  assert.equal(submit(gas, "a").success, true);
  assert.equal(intruders.length, 2);
  assert.ok(intruders.every((r) => r.success === false));
  assert.equal(gas.table("Candidates").length, 1);
  assert.equal(gas.table("ManualInvitations").length, 1);
  gas.post({ action: "revokeInvitation", actor: "hr", id: "a" });
  assert.equal(gas.locks.unlockedWrites, 0);
});

test("gagal di tengah penulisan: retry memulihkan tanpa hasil ganda", () => {
  for (const failingSheet of ["Candidates", "ManualInvitations"]) {
    const gas = newGas();
    create(gas, "a", 60_000);
    gas.hooks.beforeWrite = (name) => { if (name === failingSheet) throw new Error("kuota habis"); };
    assert.equal(submit(gas, "a").success, false);
    assert.equal(gas.locks.held, false);
    gas.hooks.beforeWrite = null;
    assert.equal(submit(gas, "a").success, true);
    assert.equal(gas.table("Candidates").length, 1, failingSheet);
    assert.equal(gas.post({ action: "getInvitation", id: "a" }).invitation.status, "used");
  }
});

test("tidak ada penulisan yang menjadi rumus Sheets (setting, password, data kandidat ERP)", () => {
  const gas = newGas();
  gas.addUser("staf", "pw-staf", "admin");
  const formula = '=JOIN(",",AdminUsers!B2:B20)';
  gas.post({ action: "updateSetting", key: "x", value: formula });
  gas.post({ action: "updateSetting", key: "x", value: formula });
  gas.post({ action: "updateAdminUser", actor: "staf", username: "staf", password: formula });
  gas.post({ action: "submitAssessment", record: { candidate_id: "CAND-1", candidate: { domicile: formula, age: "+1", education: "@x" } } });
  for (const name of ["Settings", "AdminUsers", "Candidates"]) {
    assert.ok(!JSON.stringify(gas.table(name)).includes("RUMUS"), name);
  }
  assert.equal(gas.table("Settings")[0].value, formula);
  assert.equal(gas.post({ action: "loginAdmin", username: "staf", password: formula }).success, true);
});

test("export CSV tidak membawa rumus ke Excel; angka tidak berubah", () => {
  const [, row] = rowsToCsv([{ a: "=1+1", b: "@x", c: -5, d: "biasa" }]).split("\n");
  assert.equal(row, `"'=1+1","'@x","-5","biasa"`);
});

test("asal hasil: manual, ERP, dan data lama", () => {
  const gas = newGas();
  create(gas, "a", 60_000);
  submit(gas, "a");
  gas.post({ action: "submitAssessment", record: { candidate_id: "CAND-1", candidate: { assignmentId: "x" } } });
  gas.post({ action: "submitAssessment", record: { candidate_id: "CAND-2", candidate: {} } });
  const rows = gas.get({ action: "getCandidates", secret: "local-secret" }).candidates;
  assert.deepEqual(Object.fromEntries(rows.map((r) => [r.candidate_id, r.result_source])), { "MAN-a": "manual", "CAND-1": "erp", "CAND-2": "lama" });
});

test("token peserta dan token admin tidak bisa saling dipakai", () => {
  const token = createInvitationToken("abc");
  assert.equal(readInvitationToken(token), "abc");
  assert.equal(readInvitationToken(token.replace("abc", "abd")), "");
  assert.equal(verifyAdminToken(token), false);
  assert.equal(readInvitationToken(createAdminToken()), "");
  const request = (value) => ({ cookies: { get: () => ({ value }) } });
  const session = createAdminToken(Date.now(), "hr");
  assert.equal(verifyAdminToken(session), true);
  assert.equal(readAdminUser(request(session)), "hr");
  const [ts, , sig] = session.split(".");
  assert.equal(verifyAdminToken(`${ts}.${Buffer.from("bos").toString("base64url")}.${sig}`), false);
  assert.equal(readAdminUser(request(createAdminToken())), "");
});
