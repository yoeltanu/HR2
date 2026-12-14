import { test } from "node:test";
import assert from "node:assert/strict";

const { processSubmit } = await import("../lib/submit/processSubmit.ts");
const { validateAssessmentPayload } = await import("../lib/utils/validation.ts");

class Permanent extends Error {}
const AID = "11111111-1111-4111-8111-111111111111";

const payload = (level = 1, assignmentId = AID) => ({
  candidate: { fullName: "A", whatsapp: "08", positionApplied: "X", assessmentLevel: level, assignmentId, consent: true }
});

const stored = { id: "res-1", source_ref: "REC-STORED", created_at: "t", details: {} };

function deps(over = {}) {
  const calls = { erp: 0, sheets: 0, claim: 0, finish: [] };
  let claimed = false;
  const d = {
    isErpConfigured: () => true,
    getContext: async () => ({ level: 1, positionTitle: "Posisi ERP" }),
    saveToErp: async () => { calls.erp++; return { already: false, result: stored }; },
    recordFromStored: (r, c) => ({ candidate_id: r.source_ref, candidate: c }),
    claimSheets: async () => { calls.claim++; if (claimed) return null; claimed = true; return "tok"; },
    finishSheets: async (_r, _t, ok) => { calls.finish.push(ok); if (!ok) claimed = false; },
    buildRecord: (p) => ({ candidate_id: "R", candidate: p.candidate }),
    isSheetsConfigured: () => true,
    saveToSheets: async () => { calls.sheets++; },
    isPermanent: (e) => e instanceof Permanent,
    ...over
  };
  return { d, calls };
}

for (const level of [1, 2, 3]) {
  test(`level ${level}: follows ERP assignment, position from ERP, saved to ERP then Sheets`, async () => {
    const { d, calls } = deps({ getContext: async () => ({ level, positionTitle: "Posisi ERP" }) });
    const p = payload(level);
    const r = await processSubmit(p, d);
    assert.equal(r.status, 200);
    assert.equal(p.candidate.positionApplied, "Posisi ERP");
    assert.deepEqual([calls.erp, calls.sheets], [1, 1]);
  });
}

test("different level than ERP assignment is rejected, nothing saved", async () => {
  const { d, calls } = deps({ getContext: async () => ({ level: 2, positionTitle: "" }) });
  const r = await processSubmit(payload(1), d);
  assert.equal(r.status, 403);
  assert.deepEqual([calls.erp, calls.sheets], [0, 0]);
});

test("no assignmentId: rejected, no Sheets-only path", async () => {
  const { d, calls } = deps();
  const r = await processSubmit(payload(1, ""), d);
  assert.equal(r.status, 400);
  assert.equal(validateAssessmentPayload({ ...payload(1, ""), discAnswers: [], iqAnswers: [] }).includes("Penugasan tes tidak valid."), true);
  assert.deepEqual([calls.erp, calls.sheets], [0, 0]);
});

test("ERP not configured: 503, no success, nothing saved", async () => {
  const { d, calls } = deps({ isErpConfigured: () => false });
  const r = await processSubmit(payload(), d);
  assert.equal(r.status, 503);
  assert.equal(r.body.success, false);
  assert.deepEqual([calls.erp, calls.sheets], [0, 0]);
});

test("invalid/inactive assignment (permanent): 403, no success", async () => {
  const { d, calls } = deps({ getContext: async () => { throw new Permanent("x"); } });
  const r = await processSubmit(payload(), d);
  assert.equal(r.status, 403);
  assert.equal(calls.sheets, 0);
});

test("ERP save transient failure: 503 retry, no success, Sheets untouched", async () => {
  const { d, calls } = deps({ saveToErp: async () => { throw new Error("net"); } });
  const r = await processSubmit(payload(), d);
  assert.equal(r.status, 503);
  assert.equal(r.body.success, false);
  assert.equal(calls.sheets, 0);
});

test("ERP save permanent failure: no success, Sheets untouched", async () => {
  const { d, calls } = deps({ saveToErp: async () => { throw new Permanent("Identitas tidak cocok"); } });
  const r = await processSubmit(payload(), d);
  assert.equal(r.status, 403);
  assert.equal(r.body.success, false);
  assert.equal(calls.sheets, 0);
});

test("context lookup transient failure: 503", async () => {
  const { d } = deps({ getContext: async () => { throw new Error("net"); } });
  assert.equal((await processSubmit(payload(), d)).status, 503);
});

test("repeated submit: record comes from stored result; Sheets written once", async () => {
  let submitted = false;
  const { d, calls } = deps({
    saveToErp: async () => { const already = submitted; submitted = true; return { already, result: stored }; }
  });
  const first = await processSubmit(payload(), d);
  const second = await processSubmit(payload(), d);
  assert.equal(second.status, 200);
  assert.equal(second.body.record.candidate_id, "REC-STORED");
  assert.equal(second.body.googleSheets, "already_synced_or_in_progress");
  assert.equal(first.body.googleSheets, "saved");
  assert.equal(calls.sheets, 1);
});

test("Sheets failure after ERP saved: still success, claim released, next retry reconciles exactly once", async () => {
  let sheetsFail = true;
  const { d, calls } = deps({
    saveToSheets: async () => { calls.sheets++; if (sheetsFail) throw new Error("gas"); }
  });
  const first = await processSubmit(payload(), d);
  assert.equal(first.status, 200);
  assert.equal(first.body.googleSheets, "failed");
  sheetsFail = false;
  const retry = await processSubmit(payload(), d);
  assert.equal(retry.body.googleSheets, "saved");
  const third = await processSubmit(payload(), d);
  assert.equal(third.body.googleSheets, "already_synced_or_in_progress");
  assert.equal(calls.sheets, 2); // 1 gagal + 1 sukses, tidak ada duplikat
  assert.deepEqual(calls.finish, [false, true]);
});

test("Sheets not configured: success, no claim taken (reconciled later when configured)", async () => {
  const { d, calls } = deps({ isSheetsConfigured: () => false });
  const r = await processSubmit(payload(), d);
  assert.equal(r.status, 200);
  assert.equal(r.body.googleSheets, "not_configured");
  assert.equal(calls.claim, 0);
});

test("claim bookkeeping error (DB blip) does not fail an already-saved ERP result", async () => {
  const { d } = deps({ claimSheets: async () => { throw new Error("db"); } });
  const r = await processSubmit(payload(), d);
  assert.equal(r.status, 200);
  assert.equal(r.body.googleSheets, "failed");
});
