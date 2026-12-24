// E2E jalur undangan manual. Jalankan setelah e2e.cjs (lihat README). SHOTS=<folder> menyimpan screenshot.
const { chromium } = require("playwright");
const cp = require("child_process");
const sql = (q) => cp.execSync(`psql -h /tmp -p 54399 -U postgres -d hr2 -tAc "${q}"`).toString().trim();
const B = "http://localhost:3100", PROXY = "http://127.0.0.1:3398";
const SHOTS = process.env.SHOTS;
const out = [];
const rec = (name, ok, note = "") => { out.push({ name, ok }); console.log(ok ? "PASS" : "FAIL", name, note); };
const toggle = (path) => fetch(PROXY + path);
const own = (q) => cp.execFileSync("psql", ["-h", "/tmp", "-p", "54399", "-U", "postgres", "-d", "hr2", "-tAc", q]).toString().trim();
const manualRows = async (id) => JSON.parse(own(`select coalesce(json_agg(json_build_object('record', record, 'level', (record->'candidate'->>'assessmentLevel')::int)), '[]') from hr2_manual_results where deleted_at is null${id ? ` and candidate_id = 'MAN-${id}'` : ""}`));
const toggleDb = (down) => toggle(`/__db?down=${down}`);
const erpSnapshot = () => sql("select coalesce(md5(string_agg(r::text, '|' order by id)),'') from recruitment_test_results r")
  + sql("select md5(string_agg(a::text, '|' order by id)) from recruitment_test_assignments a")
  + sql("select md5(string_agg(c::text, '|' order by id)) from recruitment_candidates c");
const future = (ms = 86400000) => new Date(Date.now() + ms).toISOString();
const invite = (n, extra = {}) => ({ fullName: `Peserta ${n}`, whatsapp: `0855000000${n}`, email: `peserta${n}@luar.test`, positionApplied: "Accounting", level: 1, deadlineAt: future(), ...extra });

let ipSeq = 1;
async function newPage(browser, opts = {}) {
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": `10.0.0.${ipSeq++}` }, ...opts });
  return context.newPage();
}
const api = (req, url, data, method = "post") => req[method](B + url, { data }).then(async (r) => ({ status: r.status(), body: await r.json() }));

async function codeLogin(page, phone, code) {
  await page.goto(B + "/test/start");
  await page.getByRole("button", { name: "Punya kode akses dari HR? Klik di sini" }).click();
  await page.getByPlaceholder("No. telepon").fill(phone);
  await page.getByPlaceholder("Kode akses").fill(code);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
}
async function toDisc(page) {
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Lanjut ke Instruksi" }).click();
  await page.getByRole("link", { name: "Mulai DISC" }).click();
}
async function doDisc(page) {
  for (let i = 0; i < 24; i++) {
    await page.getByRole("button", { name: "Paling menggambarkan saya" }).nth(0).click();
    await page.getByRole("button", { name: "Paling tidak menggambarkan saya" }).nth(1).click();
    if (i < 23) await page.getByRole("button", { name: "Next" }).click();
  }
  await page.getByRole("button", { name: "Lanjut IQ Screening" }).click();
}
async function toIq(page) {
  await toDisc(page); await doDisc(page);
  await page.getByRole("button", { name: "Mulai IQ Screening" }).click();
  await page.locator("h2 ~ div button").first().click();
}
const submitBtn = (page) => page.getByRole("button", { name: /Submit Final|Submitting/ });

(async () => {
  const browser = await chromium.launch();
  const erpBefore = erpSnapshot();
  const historySql = "select md5(string_agg(l::text, '|' order by candidate_id)) from hr2_legacy_results l";
  const historyBefore = own(historySql);
  const writesBefore = (await (await toggle("/__writes")).json()).length;

  // ---------- HRGA ----------
  const admin = await newPage(browser);
  const anon = await newPage(browser);
  rec("API undangan tanpa sesi admin ditolak (GET/POST/PATCH)",
    (await api(anon.request, "/api/admin/invitations", undefined, "get")).status === 401
    && (await api(anon.request, "/api/admin/invitations", invite(1))).status === 401
    && (await api(anon.request, "/api/admin/invitations", { id: "x" }, "patch")).status === 401);
  await admin.goto(B + "/admin/login");
  rec("Akun bawaan admin/admin123 tidak bisa login", (await api(anon.request, "/api/admin/login", { username: "admin", password: "admin123" })).status === 401);
  const staff = await newPage(browser);
  await api(staff.request, "/api/admin/login", { username: "staf", password: "rahasia-staf-uji" });
  const denied = [
    await api(staff.request, "/api/admin/invitations", invite(9)),
    await api(staff.request, "/api/admin/invitations", invite(9, { whatsapp: "081300000001" })),
    await api(staff.request, "/api/admin/invitations", undefined, "get"),
    await api(staff.request, "/api/admin/invitations", { id: "x" }, "patch")
  ];
  rec("Admin non-HRGA: buat/daftar/cabut ditolak, tanpa bocoran status ERP", denied.every((r) => r.status === 403));
  const escalate = await api(staff.request, "/api/admin/users", { action: "update", username: "staf", role: "hrga" });
  rec("Admin non-HRGA tidak bisa menaikkan role sendiri", escalate.body.success === false);
  const login = await api(admin.request, "/api/admin/login", { username: "hrga1", password: "rahasia-hrga-uji" });
  rec("Login admin HRGA", login.status === 200);
  await admin.context().addCookies([{ name: "hr_admin_ui", value: "1", url: B }]);
  const post = (data) => api(admin.request, "/api/admin/invitations", data);

  for (const [label, data] of [
    ["nomor terdaftar di ERP", invite(9, { whatsapp: "081300000001" })],
    ["nomor ERP bertanda baca", invite(9, { whatsapp: "081277770001" })],
    ["email ERP (beda huruf, nomor lain)", invite(9, { email: "tanda_baca@contoh.TEST" })]
  ]) {
    const r = await post(data);
    rec(`Tolak undangan: ${label}`, r.status === 409 && /terdaftar di ERP/.test(r.body.message), `${r.status}`);
  }
  await toggle("/__erp?down=1");
  const held = await post(invite(9));
  rec("ERP tidak tersedia: penerbitan ditahan", held.status === 503 && /tidak dapat diverifikasi/.test(held.body.message), held.body.message);
  await toggle("/__erp?down=0");
  await toggle("/__auth?down=1");
  rec("Cek wewenang tidak tersedia: undangan gagal tertutup", (await post(invite(9))).status === 503);
  await toggle("/__auth?down=0");
  await toggleDb(1);
  const dbDownInvite = (await post(invite(9))).status;
  const dbDownLogin = (await api(anon.request, "/api/manual/login", { whatsapp: "08550000009", code: "AAAAAAAAAA" })).status;
  const dbDownErp = (await api(anon.request, "/api/candidate-login", { fullName: "Kandidat Empat", whatsapp: "081300000004" })).status;
  rec("Database rekrutmen mati: kedua jalur tertutup tanpa sukses palsu", dbDownInvite === 503 && dbDownLogin === 503 && dbDownErp >= 500, `${dbDownInvite}/${dbDownLogin}/${dbDownErp}`);
  await toggleDb(0);
  rec("Batas waktu lampau / level salah / email kosong ditolak",
    (await post(invite(9, { deadlineAt: future(-1000) }))).status === 400
    && (await post(invite(9, { level: 4 }))).status === 400
    && (await post(invite(9, { email: "" }))).status === 400);

  // Buat satu undangan lewat UI (level 2), sisanya lewat API yang sama.
  await admin.goto(B + "/admin/invitations");
  await admin.getByLabel("Nama lengkap*").fill("Peserta 2");
  await admin.getByLabel("Nomor WhatsApp*").fill("08550000002");
  await admin.getByLabel("Email*").fill("peserta2@luar.test");
  await admin.getByLabel("Posisi*").selectOption("Procurement");
  await admin.getByLabel("Level tes*").selectOption("2");
  const local = new Date(Date.now() + 86400000 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  await admin.getByLabel("Batas waktu kirim tes*").fill(local);
  await admin.getByRole("button", { name: "Buat undangan" }).click();
  const message = await admin.getByTestId("invitation-message").textContent();
  const inv = {};
  inv[2] = { code: message.match(/Kode akses: (\w+)/)[1], phone: "08550000002" };
  rec("UI HRGA: undangan dibuat dan kode ditampilkan sekali", /^[A-Z2-9]{10}$/.test(inv[2].code));
  if (SHOTS) await admin.screenshot({ path: SHOTS + "/hrga-undangan.png", fullPage: true });
  const listed = (await api(admin.request, "/api/admin/invitations", undefined, "get")).body.invitations;
  inv[2].id = listed[0].id;
  rec("Daftar undangan: terbaru di urutan pertama", (await admin.locator("table tbody tr").first().innerText()).includes("Peserta 2") && listed[0].fullName === "Peserta 2");
  const stored = own("select coalesce(json_agg(i), '[]') from hr2_manual_invitations i");
  rec("Kode akses tidak tersimpan/terdaftar dalam bentuk asli", stored.includes(inv[2].id) && !stored.includes(inv[2].code) && !JSON.stringify(listed).includes(inv[2].code));
  for (const [n, level] of [[1, 1], [3, 3], [4, 1], [5, 1], [6, 2]]) {
    const r = await post(invite(n, { level }));
    inv[n] = { code: r.body.code, id: r.body.invitation?.id, phone: `0855000000${n}` };
  }
  rec("Undangan aktif kedua untuk nomor sama ditolak", (await post(invite(1))).status === 409);
  const short = await post(invite(7, { deadlineAt: future(2000) }));
  await new Promise((r) => setTimeout(r, 2500));

  // ---------- Login peserta ----------
  const bad = await newPage(browser);
  const loginApi = (whatsapp, code) => api(bad.request, "/api/manual/login", { whatsapp, code });
  rec("Kode salah ditolak", (await loginApi(inv[1].phone, "AAAAAAAAAA")).status === 404);
  rec("Kode milik peserta lain ditolak", (await loginApi(inv[1].phone, inv[3].code)).status === 404);
  const exp = await loginApi("08550000007", short.body.code);
  rec("Kode kedaluwarsa ditolak", exp.status === 403 && /Batas waktu/.test(exp.body.message));
  await api(admin.request, "/api/admin/invitations", { id: inv[4].id }, "patch");
  const rev = await loginApi(inv[4].phone, inv[4].code);
  rec("Kode dicabut ditolak", rev.status === 403 && /dicabut/.test(rev.body.message));
  let last = 0;
  for (let i = 0; i < 12; i++) last = (await loginApi(inv[1].phone, "BBBBBBBBBB")).status;
  const erpStill = await api(bad.request, "/api/candidate-login", { fullName: "Kandidat Empat", whatsapp: "081300000004" });
  rec("Percobaan berulang dibatasi (429), login ERP tidak ikut terblokir", last === 429 && erpStill.status === 200, `${last}/${erpStill.status}`);

  // ---------- Status pengerjaan & prioritas ERP ----------
  const statusOf = async (name) => {
    await admin.goto(B + "/admin/invitations");
    const row = admin.locator("table tbody tr", { hasText: name });
    await row.waitFor({ timeout: 15000 });
    return row.innerText();
  };
  rec("Status sebelum login: Belum mulai", /Belum mulai/.test(await statusOf("Peserta 3")));
  // Konteks baru: konteks "bad" sedang dibatasi (429).
  const fresh = await newPage(browser);
  const loginFresh = (whatsapp, code) => api(fresh.request, "/api/manual/login", { whatsapp, code });
  await loginFresh(inv[3].phone, inv[3].code);
  rec("Status setelah peserta masuk: Sedang mengerjakan", /Sedang mengerjakan/.test(await statusOf("Peserta 3")));
  if (SHOTS) await admin.screenshot({ path: SHOTS + "/hrga-status.png", fullPage: true });

  const r9 = await post(invite(9));
  sql("insert into recruitment_candidates (position_id, full_name, email, phone_number) values ('00000000-0000-4000-8000-000000000001', 'Belakangan Daftar', 'baru@contoh.test', '628550000009')");
  const erpNow = await loginFresh("08550000009", r9.body.code);
  rec("Kemudian terdaftar di ERP: login manual ditolak dan undangan dicabut",
    erpNow.status === 403 && /ERP/.test(erpNow.body.message)
    && own(`select status from hr2_manual_invitations where id = '${r9.body.invitation.id}'`) === "revoked", `${erpNow.status}`);
  sql("delete from recruitment_candidates where phone_number = '628550000009'");

  // ---------- Pengerjaan lengkap level 1-3, tabel rekrutmen ERP tidak bisa diakses ----------
  await toggle("/__erp?down=1");
  const payloads = {};
  for (const n of [1, 2, 3]) {
    const page = await newPage(browser, n === 1 ? { viewport: { width: 390, height: 844 } } : {});
    if (n === 1 && SHOTS) {
      await page.goto(B + "/test/start");
      await page.getByRole("button", { name: "Punya kode akses dari HR? Klik di sini" }).click();
      await page.screenshot({ path: SHOTS + "/login-kode-ponsel.png" });
    }
    await codeLogin(page, inv[n].phone, inv[n].code.toLowerCase());
    await page.getByText("Data Kandidat").waitFor({ timeout: 15000 });
    rec(`L${n}: level mengikuti undangan`, (await page.locator("select").last().inputValue()) === String(n));
    await toIq(page);
    page.on("request", (q) => { if (q.url().endsWith("/api/manual/submit")) payloads[n] = q.postDataJSON(); });

    if (n === 3) {
      // Gangguan: database rekrutmen mati saat submit, lalu pulih.
      await toggleDb(1);
      let alertText = "";
      page.on("dialog", (d) => { if (!d.message().includes("kosong")) alertText = d.message(); d.accept().catch(() => {}); });
      await submitBtn(page).click();
      await page.waitForTimeout(3000);
      const kept = await page.evaluate(() => !!localStorage.getItem("hr_assessment_candidate_draft") && JSON.parse(localStorage.getItem("hr_assessment_iq_answers") || "[]").length);
      rec("Gangguan koneksi: tidak ada sukses palsu, draft utuh", page.url().includes("/test/iq") && /belum tersimpan/.test(alertText) && kept >= 1 && (await manualRows(inv[3].id)).length === 0);
      await toggleDb(0);
      await page.reload();
      await submitBtn(page).waitFor();
      rec("Gangguan koneksi: draft dipulihkan setelah muat ulang", (await page.getByText("Soal 1 dari 45").count()) === 1
        && (await page.evaluate(() => JSON.parse(localStorage.getItem("hr_assessment_iq_answers") || "[]").filter((a) => a.selectedAnswer).length)) === kept);
    }
    page.on("dialog", (d) => d.accept().catch(() => {}));
    await submitBtn(page).click();
    const done = await page.waitForURL("**/test/completed", { timeout: 20000 }).then(() => true).catch(() => false);
    const rows = await manualRows(inv[n].id);
    rec(`L${n}: submit berhasil, tepat satu hasil (tabel ERP tidak bisa diakses)`, done && rows.length === 1 && rows[0].level === n, `rows=${rows.length}`);
  }

  // ---------- Kepemilikan, submit ulang ----------
  const send = (data) => api(bad.request, "/api/manual/submit", data);
  const p1 = payloads[1];
  const again = await Promise.all(Array.from({ length: 5 }, () => send(p1)));
  rec("Submit berulang: dianggap sukses (already), tetap satu hasil", again.every((r) => r.status === 200 && r.body.already) && (await manualRows(inv[1].id)).length === 1);
  const relog = await api((await newPage(browser)).request, "/api/manual/login", { whatsapp: inv[1].phone, code: inv[1].code });
  rec("Login setelah selesai ditolak", relog.status === 403);

  const login6 = (await api((await newPage(browser)).request, "/api/manual/login", { whatsapp: inv[6].phone, code: inv[6].code })).body.candidate;
  const p6 = { ...payloads[2], candidate: { ...payloads[2].candidate, invitationId: login6.invitationId, invitationToken: login6.invitationToken } };
  const steal = await send({ ...p6, candidate: { ...p6.candidate, invitationId: inv[5].id } });
  rec("Token sendiri + undangan orang lain ditolak", steal.status === 403);
  rec("Token palsu / tanpa token ditolak",
    (await send({ ...p6, candidate: { ...p6.candidate, invitationToken: `${login6.invitationId}.deadbeef` } })).status === 403
    && (await send({ ...p6, candidate: { ...p6.candidate, invitationToken: undefined } })).status === 403);
  rec("Level diubah klien ditolak", (await send({ ...p6, candidate: { ...p6.candidate, assessmentLevel: 1 } })).status === 403);
  const asAdmin = await fetch(B + "/api/candidates", { headers: { cookie: `hr_admin_session=${login6.invitationToken}` } });
  rec("Token peserta tidak bisa dipakai sebagai sesi admin", asAdmin.status === 401);
  const erpRoute = await api(bad.request, "/api/submit", p6);
  rec("Peserta manual tidak bisa masuk lewat rute ERP", erpRoute.status === 400 && (await manualRows(inv[6].id)).length === 0);
  const forged = { ...p6, candidate: { ...p6.candidate, fullName: "=HYPERLINK(1)", positionApplied: "CEO", domicile: "=1+1", assignmentId: sql("select id from recruitment_test_assignments limit 1") } };
  const both = await Promise.all([send(forged), send(forged)]);
  const row6 = (await manualRows(inv[6].id))[0]?.record.candidate ?? {};
  rec("Identitas/posisi dari server; dua submit serentak = satu hasil",
    both.every((r) => r.status === 200) && (await manualRows(inv[6].id)).length === 1
    && row6.fullName === "Peserta 6" && row6.positionApplied === "Accounting"
    && !/invitationToken|assignmentId/.test(JSON.stringify(row6)),
    `${row6.fullName}/${row6.positionApplied}`);

  // Dicabut di tengah pengerjaan.
  const page5 = await newPage(browser);
  await codeLogin(page5, inv[5].phone, inv[5].code);
  await page5.getByText("Data Kandidat").waitFor();
  await toIq(page5);
  await api(admin.request, "/api/admin/invitations", { id: inv[5].id }, "patch");
  let msg5 = "";
  page5.on("dialog", (d) => { if (!d.message().includes("kosong")) msg5 = d.message(); d.accept().catch(() => {}); });
  await submitBtn(page5).click();
  await page5.waitForTimeout(3000);
  rec("Dicabut di tengah tes: submit ditolak, tidak ada hasil", /dicabut/.test(msg5) && (await manualRows(inv[5].id)).length === 0);
  const revUsed = await api(admin.request, "/api/admin/invitations", { id: inv[1].id }, "patch");
  rec("Undangan yang sudah dipakai tidak bisa dicabut", revUsed.status === 409);

  // Draft lama milik orang lain tidak ditimpa login manual.
  const shared = await newPage(browser);
  await shared.goto(B + "/test/start");
  await shared.evaluate(() => localStorage.setItem("hr_assessment_candidate_draft", JSON.stringify({ fullName: "Orang Lain", whatsapp: "0899", assessmentLevel: 1 })));
  await toggle("/__erp?down=0");
  const r8 = await post(invite(8));
  await toggle("/__erp?down=1");
  await shared.reload();
  rec("Draft lama tanpa login tampil sebagai form login", (await shared.getByPlaceholder("No. telepon").count()) === 1);
  await codeLogin(shared, "08550000008", r8.body.code);
  await shared.getByText(/Ada pengerjaan lain/).waitFor({ timeout: 10000 }).catch(() => {});
  rec("Draft orang lain: login manual ditahan, draft tidak berubah",
    (await shared.getByText(/Ada pengerjaan lain/).count()) === 1 && (await shared.evaluate(() => localStorage.getItem("hr_assessment_candidate_draft"))).includes("Orang Lain"));

  // ---------- Dashboard & perlindungan data ----------
  await toggle("/__erp?down=0");
  await admin.goto(B + "/admin/dashboard");
  await admin.getByText("Peserta 3").first().waitFor({ timeout: 15000 }).catch(() => {});
  const names = await admin.locator("body").innerText();
  rec("Dashboard HRGA menampilkan hasil manual dan hasil ERP", ["Peserta 1", "Peserta 2", "Peserta 3", "Peserta 6", "Kandidat Satu"].every((n) => names.includes(n)));
  if (SHOTS) await admin.screenshot({ path: SHOTS + "/hrga-dashboard.png", fullPage: true });
  const filter = admin.getByLabel("Filter sumber hasil");
  const visible = async () => (await admin.locator("table tbody").innerText());
  const expectations = [["manual", "Peserta 1", "Kandidat Satu"], ["erp", "Kandidat Satu", "Peserta 1"], ["lama", "Data Lama", "Kandidat Satu"]];
  for (const [value, shown, hidden] of expectations) {
    await filter.selectOption(value);
    const text = (await visible()).replace(/\s+/g, " ");
    rec(`Filter sumber "${value}"`, text.includes(shown) && !text.includes(hidden) && (value === "manual" || !text.includes("Peserta")));
    if (SHOTS && value === "manual") await admin.screenshot({ path: SHOTS + "/hrga-filter-manual.png", fullPage: true });
  }
  await filter.selectOption("");
  await admin.goto(B + "/admin/candidate/MAN-" + inv[2].id);
  await admin.getByText("Undangan manual").first().waitFor({ timeout: 15000 }).catch(() => {});
  rec("Detail hasil manual terbuka", (await admin.getByText("Undangan manual").count()) > 0);

  // Kandidat Empat sudah "started" sejak e2e.cjs, jadi selama skrip ini tidak boleh ada tulisan sama sekali.
  const writes = (await (await toggle("/__writes")).json()).slice(writesBefore);
  rec("Database ERP: jalur manual tidak menulis apa pun", writes.length === 0, writes.join(" ; "));
  rec("Database ERP: hasil historis & pelamar tidak berubah",
    erpBefore.slice(0, 32) === erpSnapshot().slice(0, 32) && erpBefore.slice(64) === erpSnapshot().slice(64));
  const listed2 = (await api(admin.request, "/api/candidates", undefined, "get")).body.candidates;
  rec("Data lama: tampil termasuk yang JSON-nya rusak/kosong; yang sudah dihapus tidak muncul",
    ["CAND-LAMA", "CAND-RUSAK", "CAND-KOSONG"].every((id) => listed2.some((c) => c.candidate_id === id)) && !listed2.some((c) => c.candidate_id === "CAND-HAPUS"));
  rec("Daftar tanpa duplikasi", new Set(listed2.map((c) => c.candidate_id)).size === listed2.length);
  const broken = (await api(admin.request, "/api/candidate/CAND-RUSAK", undefined, "get")).body.candidate;
  rec("Detail: data lama rusak dibaca dari kolom; data terhapus tidak bisa dibuka",
    broken?.full_name === "JSON Rusak" && (await api(admin.request, "/api/candidate/CAND-HAPUS", undefined, "get")).body.candidate === null);
  await admin.goto(B + "/admin/candidate/CAND-RUSAK");
  rec("Halaman detail data lama rusak tetap terbuka", await admin.getByText("JSON Rusak").first().waitFor({ timeout: 15000 }).then(() => true).catch(() => false));

  // Hapus hasil ERP dari HR2: hilang dari dashboard, baris asli ERP utuh.
  const erpId = listed2.find((c) => c.result_source === "erp").candidate_id;
  const erpCount = own("select count(*) from recruitment_test_results");
  const del = await api(admin.request, "/api/candidates/delete", { candidateIds: [erpId, "CAND-LAMA"] }, "delete");
  const listed3 = (await api(admin.request, "/api/candidates", undefined, "get")).body.candidates;
  rec("Hapus hasil ERP & data lama = sembunyi; hasil asli ERP tidak terhapus",
    del.body.deletedCount === 2 && !listed3.some((c) => [erpId, "CAND-LAMA"].includes(c.candidate_id))
    && own("select count(*) from recruitment_test_results") === erpCount
    && (await api(admin.request, "/api/candidate/" + erpId, undefined, "get")).body.candidate === null);

  // Pengaturan tersimpan di Supabase.
  await admin.goto(B + "/admin/settings");
  const box = admin.locator("textarea").first();
  await box.waitFor({ timeout: 15000 });
  await admin.waitForTimeout(1000);
  await box.fill("Halo {nama} dari uji");
  await admin.getByRole("button", { name: /Simpan/ }).first().click();
  await admin.waitForTimeout(1500);
  rec("Pengaturan tersimpan di database",
    own("select value from hr2_settings where key = 'whatsapp_candidate_message_template'") === "Halo {nama} dari uji");

  // Kelola akun lewat halaman Users oleh superadmin.
  const bossUi = await newPage(browser);
  await bossUi.goto(B + "/admin/login");
  await api(bossUi.request, "/api/admin/login", { username: "bos", password: "rahasia-bos-uji" });
  await bossUi.context().addCookies([{ name: "hr_admin_ui", value: "1", url: B }]);
  const added = await api(bossUi.request, "/api/admin/users", { action: "add", username: "Baru", password: "rahasia-baru-uji", role: "hrga" });
  const newLogin = await api((await newPage(browser)).request, "/api/admin/login", { username: "baru", password: "rahasia-baru-uji" });
  rec("Superadmin menambah akun HRGA; password tersimpan sebagai hash",
    added.body.success === true && newLogin.status === 200
    && own("select password_hash from hr2_admin_users where username = 'baru'").startsWith("scrypt$")
    && own("select count(*) from hr2_admin_users where password_hash like '%rahasia%'") === "0");
  await bossUi.goto(B + "/admin/users");
  rec("Halaman Users menampilkan akun", await bossUi.getByText("hrga1").first().waitFor({ timeout: 15000 }).then(() => true).catch(() => false));
  rec("Akun nonaktif hasil impor tidak bisa login",
    (await api((await newPage(browser)).request, "/api/admin/login", { username: "mantan", password: "rahasia-mantan-uji" })).status === 401);

  await toggle("/__auth?down=1");
  rec("Status akun tidak bisa diperiksa: data sensitif ditolak",
    (await api(admin.request, "/api/candidates", undefined, "get")).status === 503
    && (await api(admin.request, "/api/candidate/MAN-" + inv[2].id, undefined, "get")).status === 503);
  await toggle("/__auth?down=0");

  // Admin dinonaktifkan selagi sesinya masih berlaku.
  const boss = await newPage(browser);
  await api(boss.request, "/api/admin/login", { username: "bos", password: "rahasia-bos-uji" });
  rec("Sebelum dinonaktifkan: admin bisa membaca hasil", (await api(staff.request, "/api/candidates", undefined, "get")).status === 200);
  await api(boss.request, "/api/admin/users", { action: "update", username: "staf", active: false });
  const statuses = [
    await api(staff.request, "/api/candidates", undefined, "get"),
    await api(staff.request, "/api/candidate/MAN-" + inv[2].id, undefined, "get"),
    await api(staff.request, "/api/candidates/delete", { candidateIds: ["MAN-" + inv[2].id] }, "delete"),
    await api(staff.request, "/api/admin/users", undefined, "get"),
    await api(staff.request, "/api/settings", undefined, "get")
  ].map((r) => r.status);
  rec("Admin dinonaktifkan: sesi lama langsung ditolak di semua data sensitif",
    statuses.every((s) => s === 401) && (await manualRows(inv[2].id)).length === 1, statuses.join(","));
  await toggleDb(1);
  const noOwn = await api(admin.request, "/api/candidates", undefined, "get");
  rec("Database mati: dashboard menolak dengan jelas, bukan data kosong/contoh", noOwn.status === 503 && noOwn.body.success === false);
  await toggleDb(0);
  rec("Data lama tidak berubah selama pemakaian", own(historySql) === historyBefore);
  rec("Total hasil manual = 4 (L1, L2, L3, peserta 6)", (await manualRows()).length === 4);

  await api(admin.request, "/api/candidates/delete", { candidateIds: ["MAN-" + inv[1].id] }, "delete");
  const after = (await api(admin.request, "/api/candidates", undefined, "get")).body.candidates;
  const resend = await send(p1);
  rec("Hapus hasil manual: hilang dari dashboard, kirim ulang tidak menghidupkannya",
    !after.some((c) => c.candidate_id === "MAN-" + inv[1].id) && resend.status === 200 && (await manualRows(inv[1].id)).length === 0);

  await browser.close();
  const failed = out.filter((o) => !o.ok);
  console.log(`\nTOTAL ${out.length}, FAIL ${failed.length}`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
