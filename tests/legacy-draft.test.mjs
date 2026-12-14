import "./integration/alias-loader.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
const { decideLegacyDraft, attemptOwnerKey } = await import("../lib/storage/legacyDraft.ts");

const login = { fullName: "Budi Test", whatsapp: "081200000001", level: 2, assignmentId: "A1" };
const draft = (o = {}) => ({ fullName: "budi  test", whatsapp: "+6281200000001", assessmentLevel: 2, ...o });

test("legacy draft, same person + same level: migrate (keep answers), new owner key matches IQ page format", () => {
  const d = decideLegacyDraft(draft(), login);
  assert.deepEqual(d, { action: "migrate", owner: attemptOwnerKey("A1", "Budi Test", 2) });
  assert.equal(d.owner, "A1|Budi Test|2");
});
test("legacy draft, different level: conflict, nothing silently changed", () => {
  assert.deepEqual(decideLegacyDraft(draft({ assessmentLevel: 1 }), login), { action: "level_conflict", draftLevel: 1 });
});
test("other person's leftover draft or draft already linked: untouched", () => {
  assert.equal(decideLegacyDraft(draft({ fullName: "Orang Lain" }), login).action, "none");
  assert.equal(decideLegacyDraft(draft({ whatsapp: "08999" }), login).action, "none");
  assert.equal(decideLegacyDraft(draft({ assignmentId: "A0" }), login).action, "none");
  assert.equal(decideLegacyDraft(null, login).action, "none");
});
