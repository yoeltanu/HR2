import "./alias-loader.mjs";
// Penyimpanan manual di Postgres + PostgREST TERISOLASI (skema rekrutmen + supabase/hr2_manual_access.sql).
// Jalankan: HR2_IT_MANUAL=http://localhost:3399 node --test tests/integration/   (role anon PostgREST = service_role)
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { randomUUID } from "node:crypto";

const target = process.env.HR2_IT_MANUAL;
const skip = target ? false : "HR2_IT_MANUAL tidak di-set";

let server, store;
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
  store = await import("../../lib/storage/manualStore.ts");
  test.after(() => server.close());
}

let seq = Date.now() % 1e8;
const make = async (ms = 60_000, whatsapp = `628${++seq}`) => {
  const id = randomUUID();
  const inv = await store.createInvitation(
    { id, fullName: "P", whatsapp, email: "p@x.test", positionApplied: "X", level: 1, deadlineAt: new Date(Date.now() + ms).toISOString() },
    randomUUID(), "hr");
  return { id, inv, whatsapp };
};
const record = () => ({ candidate_id: "CAND-acak", candidate: { fullName: "P" } });

test("20 submit serentak = satu hasil dengan ID tetap MAN-<undangan>", { skip }, async () => {
  const { id } = await make();
  const replies = await Promise.all(Array.from({ length: 20 }, () => store.submitResult(id, record())));
  assert.equal(replies.filter((r) => r.already === false).length, 1);
  assert.ok(replies.every((r) => r.record.candidate_id === `MAN-${id}`));
  assert.equal((await store.listResults()).filter((r) => r.candidate_id === `MAN-${id}`).length, 1);
  assert.equal((await store.getInvitation(id)).status, "used");
  assert.equal(await store.revokeInvitation(id), "used");
});

test("cabut dan submit serentak: hasil hanya ada bila status 'used'", { skip }, async () => {
  for (let i = 0; i < 15; i++) {
    const { id } = await make();
    const [reply] = await Promise.all([store.submitResult(id, record()), store.revokeInvitation(id)]);
    const status = (await store.getInvitation(id)).status;
    const stored = await store.getResult(`MAN-${id}`);
    assert.equal(Boolean(stored), status === "used", status);
    assert.equal(Boolean(reply.record), status === "used");
  }
});

test("satu undangan aktif per nomor, juga saat dibuat serentak; yang kedaluwarsa tidak menghalangi", { skip }, async () => {
  const number = `628${++seq}`;
  const both = await Promise.all([make(60_000, number), make(60_000, number)]);
  assert.equal(both.filter((r) => r.inv).length, 1);
  const old = await make(-1000);
  assert.equal((await store.submitResult(old.id, record())).code, "expired");
  assert.ok((await make(60_000, old.whatsapp)).inv);
  assert.equal((await store.getInvitation(old.id)).status, "expired");
});

test("ditolak: tidak dikenal, dicabut, lewat batas waktu tanpa toleransi, record rusak", { skip }, async () => {
  assert.equal((await store.submitResult(randomUUID(), record())).code, "not_found");
  const revoked = await make();
  assert.equal(await store.revokeInvitation(revoked.id), "ok");
  assert.equal((await store.submitResult(revoked.id, record())).code, "revoked");
  const late = await make(300);
  await new Promise((r) => setTimeout(r, 400));
  assert.equal((await store.submitResult(late.id, record())).code, "expired");
  assert.equal((await store.submitResult((await make()).id, { candidate: "x" })).code, "invalid");
});

test("hapus = soft delete; kirim ulang tidak menghidupkan atau menggandakan hasil", { skip }, async () => {
  const { id } = await make();
  await store.submitResult(id, record());
  assert.equal(await store.softDeleteResults([`MAN-${id}`, "CAND-1"], "hr"), 1);
  const again = await store.submitResult(id, record());
  assert.equal(again.already, true);
  assert.ok(again.deleted_at);
  assert.equal(await store.getResult(`MAN-${id}`), null);
});
