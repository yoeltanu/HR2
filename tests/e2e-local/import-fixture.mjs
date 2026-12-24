// Data fiktif berbentuk ekspor CSV spreadsheet lama, diimpor lewat skrip dan SQL yang sama dengan Production.
// Pakai: node tests/e2e-local/import-fixture.mjs   (Postgres lokal :54399, database hr2). Gagal bila verify.sql tidak lulus.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const COLUMNS = "candidate_id,created_at,full_name,whatsapp,email,position_applied,domicile,age,education,last_experience,source,assessment_level,disc_type,disc_fit_score,iq_score,iq_fit_score,combined_score,combined_category,final_recommendation,red_flags,summary,is_deleted,deleted_at,deleted_by,full_record_json".split(",");
const cell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const csv = (headers, rows) => [headers, ...rows.map((r) => headers.map((h) => r[h]))].map((r) => r.map(cell).join(",")).join("\n");

const record = (id, name) => JSON.stringify({
  candidate_id: id, created_at: "2025-03-01T00:00:00.000Z",
  candidate: { fullName: name, whatsapp: "0800", email: "l@x.test", positionApplied: "Accounting", assessmentLevel: 1 },
  disc: {}, iq: {}, combined: { score: 50 }, discAnswers: [], iqAnswers: [], redFlags: [], summary: "Ringkas"
});
const row = (candidate_id, full_name, extra = {}) => ({
  candidate_id, full_name, created_at: "2025-03-01T00:00:00.000Z", whatsapp: "0800", position_applied: "Accounting",
  assessment_level: "1", combined_score: "50", is_deleted: "FALSE", full_record_json: record(candidate_id, full_name), ...extra
});

export const candidates = [
  row("CAND-LAMA", "Data Lama", { combined_score: "84,62", domicile: "=1+1", summary: 'Koma, "kutip"\ndan baris baru ✓' }),
  row("CAND-RUSAK", "JSON Rusak", { full_record_json: '{"candidate":' }),
  row("CAND-KOSONG", "JSON Kosong", { full_record_json: "" }),
  row("CAND-HAPUS", "Sudah Dihapus", { is_deleted: "TRUE", deleted_at: "2025-04-01T00:00:00.000Z", deleted_by: "admin" })
];
export const users = [
  { username: "hrga1", password: "rahasia-hrga-uji", role: "hrga", active: "TRUE" },
  { username: "Staf", password: "rahasia-staf-uji", role: "admin", active: "TRUE" },
  { username: "bos", password: "rahasia-bos-uji", role: "superadmin", active: "" },
  { username: "mantan", password: "rahasia-mantan-uji", role: "hrga", active: "FALSE" },
  { username: "admin", password: "admin123", role: "superadmin", active: "TRUE" }
];
const settings = [{ key: "app_name", value: "HR Uji" }, { key: "assessment_config_v1", value: '{"a":1}' }];

export function runImport(times = 1) {
  const root = fileURLToPath(new URL("../..", import.meta.url));
  const work = mkdtempSync(join(tmpdir(), "hr2-import-"));
  const input = join(work, "in"), out = join(work, "out");
  mkdirSync(input);
  writeFileSync(join(input, "Candidates.csv"), csv(COLUMNS, candidates));
  writeFileSync(join(input, "Settings.csv"), csv(["key", "value"], settings));
  writeFileSync(join(input, "AdminUsers.csv"), csv(["username", "password", "role", "active"], users));
  const report = execFileSync("python3", ["-I", join(root, "scripts/hr2_export_to_sql.py"), "--in", input, "--out", out, "--max-kb", "1"]).toString();
  const psql = (file) => execFileSync("psql", ["-h", "/tmp", "-p", "54399", "-U", "postgres", "-d", "hr2", "-qtA", "-F", "|", "-v", "ON_ERROR_STOP=1", "-f", join(out, file)]).toString().trim();
  const batches = readdirSync(out).filter((f) => f !== "verify.sql").sort();
  for (let i = 0; i < times; i++) batches.forEach(psql);
  const verify = psql("verify.sql").split("\n");
  rmSync(work, { recursive: true, force: true });
  return { report, batches, checks: verify[0].split("|"), info: verify[1].split("|").map(Number) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = runImport(2);
  console.log(result.report);
  if (result.checks.length !== 9 || result.checks.some((c) => c !== "t")) {
    console.error("GAGAL verify.sql:", result.checks.join("|"));
    process.exit(1);
  }
  console.log(`OK: impor ${result.batches.length} berkas dijalankan dua kali; verify.sql 9/9 true`);
}
