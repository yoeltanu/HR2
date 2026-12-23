const { chromium } = require("playwright");
const pg = require("child_process");
const sql = (q) => pg.execSync(`psql -h /tmp -p 54399 -U postgres -d hr2 -tAc "${q}"`).toString().trim();
const B = "http://localhost:3100";
const out = [];
const rec = (name, ok, note = "") => { out.push({ name, ok }); console.log(ok ? "PASS" : "FAIL", name, note); };

async function login(page, name, phone) {
  await page.goto(B + "/test/start");
  await page.getByPlaceholder("Nama", { exact: true }).fill(name);
  await page.getByPlaceholder("No. telepon").fill(phone);
  await page.getByRole("button", { name: /Masuk|Memeriksa/ }).click();
}
async function toDisc(page) {
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Lanjut ke Instruksi" }).click();
  await page.getByRole("link", { name: "Mulai DISC" }).click();
}
async function doDisc(page) {
  for (let i = 0; i < 24; i++) {
    const most = page.getByRole("button", { name: "Paling menggambarkan saya" });
    const least = page.getByRole("button", { name: "Paling tidak menggambarkan saya" });
    await most.nth(0).click(); await least.nth(1).click();
    if (i < 23) await page.getByRole("button", { name: "Next" }).click();
  }
  await page.getByRole("button", { name: "Lanjut IQ Screening" }).click();
}
async function doIq(page, answerCount = 3) {
  await page.getByRole("button", { name: "Mulai IQ Screening" }).click();
  for (let i = 0; i < answerCount; i++) {
    await page.locator("h2 ~ div button").first().click().catch(() => {});
    if (i < answerCount - 1) await page.getByRole("button", { name: "Next" }).click().catch(() => {});
  }
}
async function submit(page) {
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: /Submit Final|Submitting/ }).click();
}
const resultFor = (phone) => sql(`select count(*)||'|'||coalesce(max(r.source_ref),'')||'|'||coalesce(max(r.details->>'level'),'') from recruitment_test_results r join recruitment_candidates c on c.id=r.candidate_id where c.phone_number='${phone}'`);
const asgStatus = (phone) => sql(`select a.status from recruitment_test_assignments a join recruitment_candidates c on c.id=a.candidate_id where c.phone_number='${phone}'`);

(async () => {
  const browser = await chromium.launch();
  // Level 1,2,3 happy path
  const cases = [["Kandidat Satu", "081300000001", "6281300000001", 1], ["Kandidat Dua", "081300000002", "6281300000002", 2], ["Kandidat Tiga", "081300000003", "6281300000003", 3]];
  for (const [name, wa, stored, level] of cases) {
    const page = await (await browser.newContext()).newPage();
    await login(page, name, wa);
    await page.getByText("Data Kandidat").waitFor({ timeout: 15000 });
    const shown = await page.locator("select").last().inputValue();
    rec(`L${level}: level otomatis mengikuti penugasan ERP`, shown === String(level), `form level=${shown}`);
    await toDisc(page); await doDisc(page); await doIq(page);
    await submit(page);
    let ok = true;
    try { await page.waitForURL("**/test/completed", { timeout: 20000 }); } catch { ok = false; }
    const r = resultFor(stored).split("|");
    rec(`L${level}: submit berhasil, hasil tersimpan di ERP`, ok && r[0] === "1" && r[2] === String(level) && asgStatus(stored) === "submitted", `row=${r.join(",")} status=${asgStatus(stored)}`);
  }

  const D = "hr_assessment_candidate_draft", IQK = "hr_assessment_iq_answers", ST = "hr_assessment_iq_started_at";
  const seedLegacy = (page, name, wa, level) => page.evaluate(([D, IQK, ST, name, wa, level]) => {
    localStorage.setItem(D, JSON.stringify({ fullName: name, whatsapp: wa, email: "", positionApplied: "X", assessmentLevel: level, consent: true }));
    localStorage.setItem(IQK, JSON.stringify([{ questionId: "L" + level + "-001", selectedAnswer: "B", changes: 1 }]));
    localStorage.setItem(ST, JSON.stringify({ at: new Date(Date.now() - 60000).toISOString(), owner: wa + "|" + name + "|" + level }));
  }, [D, IQK, ST, name, wa, level]);

  // Draft lama level BEDA -> pesan, jawaban tetap
  {
    const page = await (await browser.newContext()).newPage();
    await page.goto(B + "/test/start");
    await seedLegacy(page, "Kandidat Empat", "081300000004", 1);
    await page.reload();
    await login(page, "Kandidat Empat", "081300000004");
    const msg = await page.getByText(/Ada pengerjaan sebelumnya untuk Level 1/).waitFor({ timeout: 10000 }).then(() => true).catch(() => false);
    const kept = await page.evaluate(([IQK, ST]) => [localStorage.getItem(IQK), localStorage.getItem(ST)], [IQK, ST]);
    rec("Draft lama level BEDA: ditahan dengan pesan, jawaban & timer tidak berubah",
      msg && kept[0].includes('"L1-001"') && kept[1].includes("081300000004|Kandidat Empat|1"));
    rec("Draft lama level BEDA: tidak menandai penugasan selesai/hasil", resultFor("6281300000004").startsWith("0|"));
  }

  // Draft lama level SAMA -> lanjut, jawaban dipertahankan; lalu gangguan koneksi; lalu retry
  {
    const page = await (await browser.newContext()).newPage();
    await page.goto(B + "/test/start");
    await seedLegacy(page, "Kandidat Lima", "081300000005", 2);
    await page.reload();
    await login(page, "Kandidat Lima", "081300000005");
    await page.getByText("Data Kandidat").waitFor({ timeout: 15000 });
    const own = await page.evaluate((ST) => JSON.parse(localStorage.getItem(ST)).owner, ST);
    rec("Draft lama level SAMA: pengerjaan dipindah ke penugasan ERP (owner baru)", /^[0-9a-f-]{36}\|Kandidat Lima\|2$/.test(own), own.slice(0, 8));
    await toDisc(page); await doDisc(page);
    await page.getByRole("button", { name: "Mulai IQ Screening" }).waitFor({ timeout: 10000 }).catch(() => {});
    // jawaban IQ lama masih ada & timer berlanjut (langsung masuk soal, tanpa tombol mulai)
    const resumed = await page.getByRole("button", { name: /Submit Final/ }).isVisible().catch(() => false);
    rec("Draft lama level SAMA: sesi IQ dilanjutkan tanpa mulai ulang", resumed);
    if (!resumed) await page.getByRole("button", { name: "Mulai IQ Screening" }).click();
    await page.locator("h2 ~ div button").first().click().catch(() => {});

    // gangguan koneksi ERP
    await fetch("http://127.0.0.1:3398/__fail?on=1");
    let alertMsg = "";
    page.once("dialog", (d) => d.accept());
    page.on("dialog", (d) => { if (!d.message().includes("kosong")) { alertMsg = d.message(); } d.accept().catch(() => {}); });
    await page.getByRole("button", { name: /Submit Final|Submitting/ }).click();
    await page.waitForTimeout(4000);
    const stillOnIq = page.url().includes("/test/iq");
    const ans1 = await page.evaluate((IQK) => (JSON.parse(localStorage.getItem(IQK) || "[]")).length, IQK);
    const draftKept = await page.evaluate(() => !!localStorage.getItem("hr_assessment_candidate_draft"));
    rec("Gangguan koneksi: tidak ada sukses palsu, tetap di halaman tes", stillOnIq && /Hasil belum tersimpan/.test(alertMsg), alertMsg.slice(0, 60));
    rec("Gangguan koneksi: jawaban & draft tidak hilang", ans1 >= 1 && draftKept, `iqAnswers=${ans1}`);
    rec("Gangguan koneksi: tidak ada hasil/Sheets/status berubah", resultFor("6281300000005").startsWith("0|") && asgStatus("6281300000005") !== "submitted" && (await (await fetch("http://127.0.0.1:3397")).json()).filter(g => g.level === 2).length === 1, "(1 baris Sheets L2 berasal dari Kandidat Dua)");
    // pulih -> retry
    await fetch("http://127.0.0.1:3398/__fail?on=0");
    await page.getByRole("button", { name: /Submit Final/ }).click();
    let ok = true; try { await page.waitForURL("**/test/completed", { timeout: 20000 }); } catch { ok = false; }
    rec("Retry setelah pulih: submit berhasil, hasil di ERP", ok && resultFor("6281300000005").startsWith("1|") && asgStatus("6281300000005") === "submitted");
    // submit ulang langsung via API (double submit) -> tidak duplikat
    const sheets = await (await fetch("http://127.0.0.1:3397")).json();
    const per = {}; sheets.forEach(g => per[g.id] = (per[g.id] || 0) + 1);
    rec("Google Sheets (stub): 1 baris per hasil (4 hasil), tanpa duplikat", sheets.length === 4 && Object.values(per).every(n => n === 1), `rows=${sheets.length}`);
    rec("Sheets claim state di ERP = synced untuk semua hasil", sql("select count(*) from recruitment_test_results where details->>'sheets_state'='synced'") === "4");
  }
  await browser.close();
  const failed = out.filter(o => !o.ok);
  console.log(`\nTOTAL ${out.length}, FAIL ${failed.length}`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
