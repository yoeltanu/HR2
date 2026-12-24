import "./integration/alias-loader.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { loadGas } from "./e2e-local/gas-fake.mjs";

process.env.GOOGLE_SCRIPT_SECRET = "s";
const { createAdminToken, createInvitationToken, readInvitationToken, verifyAdminToken, readAdminUser } = await import("../lib/utils/adminSession.ts");
const { rowsToCsv } = await import("../lib/utils/csv.ts");
const { isManualCandidateId, isManualStoreConfigured, isUuid } = await import("../lib/storage/manualStore.ts");
const { mergeRows } = await import("../lib/storage/candidateList.ts");

const newGas = () => {
  const gas = loadGas();
  gas.addUser("hr", "pw-hr", "hrga");
  return gas;
};
const record = (id, extra = {}) => ({ candidate_id: `MAN-${id}`, candidate: { fullName: "P", ...extra }, disc: {}, iq: {}, combined: {} });
const copy = (gas, id) => gas.post({ action: "copyManualResult", record: record(id) });

test("salinan Sheets: ID tetap, panggilan berulang tidak menambah baris; baris yang dihapus tidak dibuat lagi", () => {
  const gas = newGas();
  assert.equal(copy(gas, "a").already, false);
  assert.equal(copy(gas, "a").already, true);
  gas.post({ action: "deleteCandidates", candidateIds: ["MAN-a"] });
  assert.equal(copy(gas, "a").already, true);
  assert.equal(gas.table("Candidates").length, 1);
  assert.equal(gas.post({ action: "copyManualResult", record: { candidate_id: "CAND-1", candidate: {} } }).code, "invalid");
});

test("salinan Sheets: penyela saat menulis ditahan lock; gagal tulis bisa diulang tanpa baris ganda", () => {
  const gas = newGas();
  const intruders = [];
  gas.hooks.beforeWrite = () => { gas.hooks.beforeWrite = null; intruders.push(copy(gas, "a")); };
  assert.equal(copy(gas, "a").success, true);
  assert.ok(intruders.length === 1 && intruders[0].success === false);
  assert.equal(gas.table("Candidates").length, 1);
  gas.hooks.beforeWrite = () => { throw new Error("kuota habis"); };
  assert.equal(copy(gas, "b").success, false);
  gas.hooks.beforeWrite = null;
  assert.equal(gas.locks.held, false);
  assert.equal(copy(gas, "b").success, true);
  assert.equal(gas.table("Candidates").length, 2);
  assert.equal(gas.locks.unlockedWrites, 0);
});

test("secret belum dikonfigurasi: semua permintaan ditolak, termasuk secret kosong", () => {
  const gas = loadGas("");
  for (const secret of ["", "apa-saja", undefined]) {
    assert.equal(gas.post({ action: "submitAssessment", secret, record: { candidate: {} } }).message, "Unauthorized");
    assert.equal(gas.post({ action: "checkInvitationManager", secret }).message, "Unauthorized");
    assert.equal(gas.get({ action: "getCandidates", secret }).message, "Unauthorized");
  }
  assert.equal(gas.table("Candidates").length, 0);
});

test("status akun aktif dibaca langsung: penonaktifan berlaku seketika", () => {
  const gas = newGas();
  gas.addUser("lihat", "rahasia-uji-panjang", "admin");
  gas.addUser("lama", "rahasia-uji-panjang", "hrga", false);
  const active = (actor) => gas.post({ action: "checkAdminActive", actor }).success;
  assert.equal(active("lihat"), true);
  assert.equal(active("lama"), false);
  assert.equal(active("tidak-ada"), false);
  assert.equal(active(""), false);
});

test("setupUji: spreadsheet kosong mendapat secret dan tiga akun; sekali saja dan tidak menimpa data", () => {
  const gas = loadGas("", ["uat/SetupUji.gs"]);
  gas.context.setupUji();
  const secret = gas.properties.SECRET_KEY;
  assert.ok(secret.length >= 32 && gas.logs[0].includes(secret));
  const users = gas.table("AdminUsers");
  assert.deepEqual(users.map((u) => u.role), ["hrga", "admin", "superadmin"]);
  for (const user of users) {
    assert.equal(gas.post({ action: "loginAdmin", secret, username: user.username, password: user.password }).success, true);
  }
  assert.throws(() => gas.context.setupUji(), /Dibatalkan/);
  const used = loadGas("", ["uat/SetupUji.gs"]);
  used.addUser("asli", "rahasia-panjang-asli", "superadmin");
  assert.throws(() => used.context.setupUji(), /Dibatalkan/);
  assert.equal(used.properties.SECRET_KEY, "");
});

test("secret salah ditolak", () => {
  const gas = newGas();
  assert.equal(gas.post({ action: "checkInvitationManager", actor: "hr", secret: "lain" }).success, false);
  assert.equal(gas.post({ action: "copyManualResult", record: record("a"), secret: "lain" }).success, false);
  assert.equal(gas.table("Candidates").length, 0);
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
    assert.equal(gas.post({ action: "checkInvitationManager", actor }).code, "forbidden", String(actor));
  }
  assert.equal(gas.post({ action: "checkInvitationManager", actor: "bos" }).success, true);
  const update = (actor, body) => gas.post({ action: "updateAdminUser", actor, ...body }).success;
  assert.equal(update("staf", { username: "staf", role: "hrga" }), false);
  assert.equal(update("staf", { username: "hr", password: "bajak-akun" }), false);
  assert.equal(gas.post({ action: "addAdminUser", actor: "staf", username: "n", password: "pw-baru", role: "hrga" }).success, false);
  assert.equal(update("staf", { username: "staf", password: "pw-staf-baru" }), true);
  assert.equal(update("bos", { username: "staf", role: "hrga" }), true);
  assert.equal(gas.post({ action: "checkInvitationManager", actor: "staf" }).success, true);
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
  copy(gas, "a");
  gas.post({ action: "submitAssessment", record: { candidate_id: "CAND-1", candidate: { assignmentId: "x" } } });
  gas.post({ action: "submitAssessment", record: { candidate_id: "CAND-2", candidate: {} } });
  const rows = gas.get({ action: "getCandidates", secret: "local-secret" }).candidates;
  assert.deepEqual(Object.fromEntries(rows.map((r) => [r.candidate_id, r.result_source])), { "MAN-a": "manual", "CAND-1": "erp", "CAND-2": "lama" });
});

test("dashboard: hasil manual diambil dari sumber utama, salinan MAN- di Sheets diabaikan", () => {
  const stored = { candidate_id: "MAN-1", created_at: "2026-01-02", record: { candidate: { fullName: "Utama" }, disc: {}, iq: {}, combined: {}, redFlags: [] } };
  const rows = mergeRows([{ candidate_id: "MAN-1", full_name: "Salinan" }, { candidate_id: "CAND-1", created_at: "2026-01-01" }], [stored]);
  assert.deepEqual(rows.map((r) => r.candidate_id), ["CAND-1", "MAN-1"]);
  assert.equal(rows[1].full_name, "Utama");
  assert.equal(rows[1].result_source, "manual");
});

test("penyimpanan manual memakai koneksi rekrutmen (tanpa env baru); ID tidak sah ditolak", () => {
  assert.equal(isManualStoreConfigured(), false);
  process.env.RECRUITMENT_SUPABASE_URL = "http://rekrutmen";
  assert.equal(isManualStoreConfigured(), false, "pasangan setengah terisi = tertutup");
  process.env.RECRUITMENT_SUPABASE_SERVICE_ROLE_KEY = "k";
  assert.equal(isManualStoreConfigured(), true);
  delete process.env.RECRUITMENT_SUPABASE_URL;
  delete process.env.RECRUITMENT_SUPABASE_SERVICE_ROLE_KEY;
  assert.equal(isUuid("1) or (1=1"), false);
  assert.equal(isManualCandidateId("MAN-00000000-0000-4000-8000-000000000000&deleted_at=is.null"), false);
  assert.equal(isManualCandidateId("MAN-00000000-0000-4000-8000-000000000000"), true);
});

test("modul penyimpanan manual hanya menyentuh tabel dan fungsi hr2_manual_*", async () => {
  const source = await readFile(new URL("../lib/storage/manualStore.ts", import.meta.url), "utf8");
  const paths = [...source.matchAll(/(?:db|all)\(\s*[`"]([a-z0-9_/]+)/g)].map((m) => m[1]);
  assert.ok(paths.length >= 8);
  assert.deepEqual(paths.filter((p) => !/^(rpc\/)?hr2_(submit_)?manual_/.test(p)), []);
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
