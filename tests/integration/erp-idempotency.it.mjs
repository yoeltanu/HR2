import "./alias-loader.mjs";
// Integration test terhadap PostgREST + Postgres TERISOLASI (bukan production).
// Jalankan: HR2_IT_POSTGREST=http://localhost:3399 node --test tests/integration/
// Tanpa env itu, test dilewati. Skema = migration ERP sys_202611_0005 asli.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

const target = process.env.HR2_IT_POSTGREST;
const skip = target ? false : "HR2_IT_POSTGREST tidak di-set";

let server;
if (!skip) {
  // Meniru prefix Supabase /rest/v1 di depan PostgREST lokal.
  server = http.createServer((req, res) => {
    const u = new URL(target + req.url.replace(/^\/rest\/v1/, ""));
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", async () => {
      const h = { ...req.headers }; delete h.host; delete h["content-length"]; delete h.authorization; delete h.apikey;
      const body = chunks.length ? Buffer.concat(chunks) : undefined;
      const r = await fetch(u, { method: req.method, headers: h, body: ["GET", "HEAD"].includes(req.method) ? undefined : body });
      res.writeHead(r.status, { "content-type": r.headers.get("content-type") || "application/json" });
      res.end(Buffer.from(await r.arrayBuffer()));
    });
  });
  await new Promise((r) => server.listen(0, r));
  process.env.RECRUITMENT_SUPABASE_URL = `http://127.0.0.1:${server.address().port}`;
  process.env.RECRUITMENT_SUPABASE_SERVICE_ROLE_KEY = "local-it-key";
}

const sb = skip ? null : await import("../../lib/storage/supabaseResults.ts");
const api = (path, init = {}) =>
  fetch(`${target}/${path}`, { ...init, headers: { "Content-Type": "application/json", Prefer: "return=representation", ...(init.headers || {}) } }).then((r) => r.json());

async function seed(status = "started") {
  const [p] = await api("hiring_positions", { method: "POST", body: JSON.stringify({ division_id: crypto.randomUUID(), title: "Posisi IT", slug: `it-${crypto.randomUUID()}` }) });
  const [c] = await api("recruitment_candidates", { method: "POST", body: JSON.stringify({ position_id: p.id, full_name: "Budi Test", email: `b${Math.random()}@x.id`, phone_number: "6281200000001" }) });
  const [a] = await api("recruitment_test_assignments", { method: "POST", body: JSON.stringify({ candidate_id: c.id, test_type: "hr2", status, config: { level: 2 } }) });
  return { c, a };
}
const payload = (a) => ({
  candidate: { fullName: "budi  test", whatsapp: "081200000001", positionApplied: "X", assessmentLevel: 2, assignmentId: a.id, consent: true },
  discMeta: { startedAt: "2026-12-14T01:00:00Z" }, iqMeta: { finishedAt: "2026-12-14T01:20:00Z" }
});
const rec = (id) => ({ candidate_id: id, created_at: "2026-12-14T01:20:00Z", combined: { score: 70 }, disc: {}, iq: {}, redFlags: [], summary: "s", discAnswers: [], iqAnswers: [] });
const status = async (id) => (await api(`recruitment_test_assignments?id=eq.${id}`))[0].status;
const count = async (id) => (await api(`recruitment_test_results?assignment_id=eq.${id}`)).length;

test("concurrent submit: exactly one row, one winner (already=false), others already=true", { skip }, async () => {
  const { a } = await seed();
  const rs = await Promise.all(Array.from({ length: 6 }, (_, i) => sb.saveHr2Result(payload(a), rec(`REC-${i}`))));
  assert.equal(rs.filter((r) => !r.already).length, 1);
  assert.equal(await count(a.id), 1);
  assert.equal(await status(a.id), "submitted");
  const refs = new Set(rs.map((r) => r.result.source_ref));
  assert.equal(refs.size, 1, "semua pemanggil memakai source_ref hasil tersimpan");
});

test("retry returns the stored result (same source_ref), no new row", { skip }, async () => {
  const { a } = await seed();
  const first = await sb.saveHr2Result(payload(a), rec("REC-FIRST"));
  const again = await sb.saveHr2Result(payload(a), rec("REC-OTHER"));
  assert.equal(again.already, true);
  assert.equal(again.result.source_ref, "REC-FIRST");
  assert.equal(first.result.id, again.result.id);
  assert.equal(await count(a.id), 1);
});

test("submitted + wrong identity is rejected (no success)", { skip }, async () => {
  const { a } = await seed();
  await sb.saveHr2Result(payload(a), rec("R1"));
  const bad = payload(a); bad.candidate.fullName = "Orang Lain";
  await assert.rejects(sb.saveHr2Result(bad, rec("R2")), (e) => e instanceof sb.PermanentSyncError);
});

test("submitted without result row = permanent error, not success", { skip }, async () => {
  const { a } = await seed("submitted");
  await assert.rejects(sb.saveHr2Result(payload(a), rec("R1")), (e) => e instanceof sb.PermanentSyncError);
  assert.equal(await count(a.id), 0);
});

test("insert OK but status update failed: retry heals status, keeps same row", { skip }, async () => {
  const { a } = await seed();
  // simulasikan kegagalan update status: sisipkan hasil langsung, status tetap 'started'
  await api("recruitment_test_results", { method: "POST", body: JSON.stringify({ assignment_id: a.id, candidate_id: a.candidate_id, test_type: "hr2", source_ref: "REC-ORPHAN", details: { disc: {}, iq: {}, combined: { score: 1 } } }) });
  assert.equal(await status(a.id), "started");
  const r = await sb.saveHr2Result(payload(a), rec("REC-NEW"));
  assert.equal(r.already, true);
  assert.equal(r.result.source_ref, "REC-ORPHAN");
  assert.equal(await status(a.id), "submitted");
  assert.equal(await count(a.id), 1);
});

test("sheets claim: one winner among concurrent callers; only the token owner can finish", { skip }, async () => {
  const { a } = await seed();
  const { result } = await sb.saveHr2Result(payload(a), rec("R1"));
  const toks = (await Promise.all(Array.from({ length: 8 }, () => sb.claimSheetsCopy(result)))).filter(Boolean);
  assert.equal(toks.length, 1);
  assert.equal(await sb.claimSheetsCopy(result), null, "klaim aktif tidak bisa diambil lagi");
  await sb.finishSheetsCopy(result, "token-palsu", true); // bukan pemilik: tidak berefek
  let [row] = await api(`recruitment_test_results?id=eq.${result.id}`);
  assert.equal(row.details.sheets_state, "claimed");
  await sb.finishSheetsCopy(result, toks[0], false); // pemilik melepas (Sheets gagal)
  const t2 = await sb.claimSheetsCopy(result);
  assert.ok(t2);
  await sb.finishSheetsCopy(result, t2, true);
  assert.equal(await sb.claimSheetsCopy(result), null, "sudah synced: tidak ada penulisan Sheets ulang");
  [row] = await api(`recruitment_test_results?id=eq.${result.id}`);
  assert.equal(row.details.sheets_state, "synced");
  assert.equal(row.details.sheets_claim_token, undefined);
  assert.equal(row.details.combined.score, 70, "isi hasil tidak berubah oleh penanda Sheets");
});

test("expired claim: takeover works and the OLD owner can no longer finish/release/overwrite", { skip }, async () => {
  const { a } = await seed();
  const { result } = await sb.saveHr2Result(payload(a), rec("R1"));
  const oldTok = await sb.claimSheetsCopy(result);
  assert.ok(oldTok);
  const [cur] = await api(`recruitment_test_results?id=eq.${result.id}`);
  const old = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  await api(`recruitment_test_results?id=eq.${result.id}`, { method: "PATCH", body: JSON.stringify({ details: { ...cur.details, sheets_claimed_at: old } }) });
  const newTok = await sb.claimSheetsCopy(result);
  assert.ok(newTok && newTok !== oldTok);
  await sb.finishSheetsCopy(result, oldTok, true);  // pemilik lama: ditolak
  await sb.finishSheetsCopy(result, oldTok, false); // pemilik lama melepas: ditolak
  let [row] = await api(`recruitment_test_results?id=eq.${result.id}`);
  assert.equal(row.details.sheets_state, "claimed");
  assert.equal(row.details.sheets_claim_token, newTok);
  await sb.finishSheetsCopy(result, newTok, true);
  [row] = await api(`recruitment_test_results?id=eq.${result.id}`);
  assert.equal(row.details.sheets_state, "synced");
});

test("historical result (no sheets marker) is never claimable, so never re-sent to Sheets", { skip }, async () => {
  const { a } = await seed("submitted");
  const [hist] = await api("recruitment_test_results", { method: "POST", body: JSON.stringify({ assignment_id: a.id, candidate_id: a.candidate_id, test_type: "hr2", source_ref: "OLD", details: { combined: { score: 1 } } }) });
  const r = await sb.saveHr2Result(payload(a), rec("NEW")); // replay submit untuk penugasan historis
  assert.equal(r.already, true);
  assert.equal(r.result.source_ref, "OLD");
  assert.equal(await sb.claimSheetsCopy(r.result), null);
  const [row] = await api(`recruitment_test_results?id=eq.${hist.id}`);
  assert.deepEqual(row.details, { combined: { score: 1 } }, "baris historis tidak diubah sama sekali");
});

test.after(() => server?.close());
