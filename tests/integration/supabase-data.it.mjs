import "./alias-loader.mjs";
// Migrasi + akses data HR2 pada Postgres + PostgREST TERISOLASI, database baru dari tests/e2e-local/setup-db.sh.
// Jalankan: HR2_IT_DATA=http://localhost:3399 node --test tests/integration/supabase-data.it.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

const target = process.env.HR2_IT_DATA;
const skip = target ? false : "HR2_IT_DATA tidak di-set";

let server, admin, results, fixture;
if (!skip) {
  server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", async () => {
      const h = { ...req.headers }; delete h.host; delete h["content-length"]; delete h.authorization; delete h.apikey;
      const r = await fetch(target + req.url.replace(/^\/rest\/v1/, ""), { method: req.method, headers: h, body: chunks.length ? Buffer.concat(chunks) : undefined });
      res.writeHead(r.status, { "content-type": "application/json" });
      res.end(Buffer.from(await r.arrayBuffer()));
    });
  });
  await new Promise((r) => server.listen(0, r));
  process.env.RECRUITMENT_SUPABASE_URL = `http://127.0.0.1:${server.address().port}`;
  process.env.RECRUITMENT_SUPABASE_SERVICE_ROLE_KEY = "local-it-key";
  admin = await import("../../lib/storage/adminStore.ts");
  results = await import("../../lib/storage/resultStore.ts");
  fixture = await import("../e2e-local/import-fixture.mjs");
  test.after(() => server.close());
}
const api = (path, init = {}) =>
  fetch(`${target}/${path}`, { ...init, headers: { "Content-Type": "application/json", Prefer: "return=representation" } }).then((r) => r.json());

test("akun hasil impor: login, role, nonaktif, password bawaan ditolak", { skip }, async () => {
  assert.equal((await admin.checkLogin("BOS", "rahasia-bos-uji")).role, "superadmin");
  assert.equal((await admin.checkLogin("staf", "rahasia-staf-uji")).role, "admin");
  assert.equal(await admin.checkLogin("mantan", "rahasia-mantan-uji"), null);
  assert.equal(await admin.checkLogin("admin", "admin123"), null);
  assert.equal(await admin.getUser("admin"), null);
});

test("aturan kelola akun; impor ulang tidak menimpa perubahan dari aplikasi", { skip }, async () => {
  assert.equal((await admin.addUser("admin", "x", "pw-baru-uji", "admin")).success, false);
  assert.equal((await admin.addUser("superadmin", "x1", "admin123", "admin")).success, false);
  assert.equal((await admin.addUser("superadmin", "x1", "pw-baru-uji", "raja")).success, false);
  assert.equal((await admin.addUser("superadmin", "@bootstrap", "pw-baru-uji", "admin")).success, false);
  assert.equal((await admin.addUser("superadmin", "BOS", "pw-baru-uji", "admin")).message, "Username sudah ada.");
  assert.equal((await admin.updateUser("staf", "admin", { username: "staf", role: "hrga" })).success, false);
  assert.equal((await admin.updateUser("staf", "admin", { username: "hrga1", password: "bajak-akun" })).success, false);
  assert.equal((await admin.updateUser("staf", "admin", { username: "staf", password: "pw-staf-baru" })).success, true);
  await admin.saveSetting("app_name", "Diubah di aplikasi");
  fixture.runImport();
  assert.ok(await admin.checkLogin("staf", "pw-staf-baru"), "password baru tidak ditimpa impor ulang");
  assert.equal((await admin.getSettings()).app_name, "Diubah di aplikasi");
  assert.equal((await admin.getSettings()).assessment_config_v1, '{"a":1}');
});

test("hasil ERP yang juga ada di data lama tampil sekali, dengan profil historis", { skip }, async () => {
  const [person] = await api("recruitment_candidates?phone_number=eq.6281300000001");
  const [a] = await api(`recruitment_test_assignments?candidate_id=eq.${person.id}`);
  const insert = (source_ref, assignment_id, details) => api("recruitment_test_results", {
    method: "POST", body: JSON.stringify({ assignment_id, candidate_id: person.id, test_type: "hr2", source_ref, details })
  });
  assert.equal((await results.listCandidateRows()).find((r) => r.candidate_id === "CAND-LAMA").combined_score, "84.62", "koma desimal dinormalkan");
  await insert("CAND-LAMA", a.id, { level: 1, combined: { score: 99 } });
  let rows = await results.listCandidateRows();
  assert.equal(rows.find((r) => r.candidate_id === "CAND-RUSAK").combined_score, "50");
  const mine = rows.filter((r) => r.candidate_id === "CAND-LAMA");
  assert.equal(mine.length, 1);
  assert.equal(mine[0].result_source, "erp");
  assert.equal(mine[0].combined_score, 99);
  assert.equal(mine[0].full_name, "Data Lama");
  assert.equal((await results.getCandidateRecord("CAND-LAMA")).combined.score, 99);

  // Tanpa salinan lama: profil diambil dari data pelamar ERP.
  const [p2] = await api("recruitment_candidates?phone_number=eq.6281300000002");
  const [a2] = await api(`recruitment_test_assignments?candidate_id=eq.${p2.id}`);
  await api("recruitment_test_results", { method: "POST", body: JSON.stringify({ assignment_id: a2.id, candidate_id: p2.id, test_type: "hr2", source_ref: "CAND-BARU", details: { level: 2 } }) });
  rows = await results.listCandidateRows();
  const other = rows.find((r) => r.candidate_id === "CAND-BARU");
  assert.equal(other.full_name, "Kandidat Dua");
  assert.equal(other.position_applied, "Accounting");
  assert.equal((await results.getCandidateRecord("CAND-BARU")).candidate.fullName, "Kandidat Dua");

  // Hapus: hilang dari HR2, baris ERP tetap ada; impor ulang tidak memunculkan lagi.
  assert.equal(await results.deleteResults(["CAND-LAMA"], "bos"), 1);
  assert.equal(await results.deleteResults(["CAND-LAMA"], "bos"), 0);
  fixture.runImport();
  rows = await results.listCandidateRows();
  assert.ok(!rows.some((r) => ["CAND-LAMA", "CAND-HAPUS"].includes(r.candidate_id)));
  assert.equal(await results.getCandidateRecord("CAND-LAMA"), null);
  assert.equal((await api("recruitment_test_results?source_ref=eq.CAND-LAMA")).length, 1);
});

test("sesi darurat hanya selama belum ada superadmin aktif", { skip }, async () => {
  assert.equal(await admin.hasActiveSuperadmin(), true);
  await admin.updateUser("bos", "superadmin", { username: "bos", active: false });
  assert.equal(await admin.hasActiveSuperadmin(), false);
  await admin.updateUser("bos", "superadmin", { username: "bos", active: true });
});
