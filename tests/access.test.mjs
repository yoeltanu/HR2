import "./integration/alias-loader.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";

process.env.ADMIN_SESSION_SECRET = "s";
const { createAdminToken, createInvitationToken, readInvitationToken, verifyAdminToken, readAdminUser, hasAdminSecret } = await import("../lib/utils/adminSession.ts");
const { rowsToCsv } = await import("../lib/utils/csv.ts");
const { hashPassword, verifyPassword } = await import("../lib/utils/password.ts");
const { isManualCandidateId, isManualStoreConfigured, isUuid } = await import("../lib/storage/manualStore.ts");
const { mergeRows } = await import("../lib/storage/candidateList.ts");

test("password: hash berbeda tiap kali, hanya password benar yang cocok, teks asli tidak tersimpan", () => {
  const a = hashPassword("rahasia-uji"), b = hashPassword("rahasia-uji");
  assert.notEqual(a, b);
  assert.ok(!a.includes("rahasia"));
  assert.equal(verifyPassword("rahasia-uji", a), true);
  assert.equal(verifyPassword("rahasia-uju", a), false);
  for (const bad of ["", "rahasia-uji", "scrypt$1$1$1$$"]) assert.equal(verifyPassword("rahasia-uji", bad), false);
});

test("hash dari skrip migrasi (Python) diterima aplikasi (Node)", () => {
  const hash = execFileSync("python3", ["-c",
    "import sys; sys.path.insert(0,'scripts'); from hr2_export_to_sql import scrypt_hash; print(scrypt_hash('pässword-uji'))"
  ], { env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } }).toString().trim();
  assert.equal(verifyPassword("pässword-uji", hash), true);
});

test("sesi hanya memakai ADMIN_SESSION_SECRET; secret lain tidak menggantikan", () => {
  const saved = process.env.ADMIN_SESSION_SECRET;
  delete process.env.ADMIN_SESSION_SECRET;
  process.env.GOOGLE_SCRIPT_SECRET = "lama";
  process.env.ADMIN_PASSWORD = "lama";
  assert.equal(hasAdminSecret(), false);
  assert.throws(() => createAdminToken(Date.now(), "hr"));
  delete process.env.GOOGLE_SCRIPT_SECRET;
  delete process.env.ADMIN_PASSWORD;
  process.env.ADMIN_SESSION_SECRET = saved;
});

test("export CSV tidak membawa rumus ke Excel; angka tidak berubah", () => {
  const [, row] = rowsToCsv([{ a: "=1+1", b: "@x", c: -5, d: "biasa" }]).split("\n");
  assert.equal(row, `"'=1+1","'@x","-5","biasa"`);
});

test("daftar: ERP menang atas data lama ber-ID sama, yang dihapus tidak muncul dari sumber mana pun", () => {
  const item = (id, name) => ({ candidate_id: id, created_at: "2026-01-02", record: { candidate: { fullName: name } } });
  const old = (id, created = "2025-01-01") => ({ candidate_id: id, origin: "lama", summary: { full_name: "Lama", created_at: created } });
  const rows = mergeRows([item("A", "ERP"), item("H", "Dihapus")], [item("MAN-1", "Manual")], [old("A"), old("B"), old("H")], new Set(["H"]));
  assert.deepEqual(rows.map((r) => `${r.candidate_id}:${r.result_source}`).sort(), ["A:erp", "B:lama", "MAN-1:manual"]);
  assert.equal(rows.find((r) => r.candidate_id === "A").full_name, "ERP");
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
