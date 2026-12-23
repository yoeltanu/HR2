// Undangan login manual psikotes (kandidat di luar ERP). Tambahkan file ini ke proyek Apps Script yang sama dengan Code.gs.
// Semua perubahan status dan penulisan hasil berjalan di dalam ScriptLock: satu undangan = satu hasil.
const INVITATIONS_SHEET = "ManualInvitations";
const INVITATIONS_HEADERS = ["id", "code_hash", "data_json"];
const MANAGER_ROLES = ["hrga", "superadmin"];

function handleManualAction(action, body) {
  // Dicatat sebelum menunggu lock: antrean tidak boleh membuat submit tepat waktu dianggap terlambat.
  const receivedAt = Date.now();
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    let out;
    // Kelola undangan hanya untuk administrator HRGA, diperiksa di sini (server terakhir) pada setiap permintaan.
    if (/^(create|list|revoke|check)Invitation/.test(action)) {
      const by = activeAdmin_(body.actor);
      if (!by || MANAGER_ROLES.indexOf(by.role) === -1) return fail_("forbidden");
    }
    if (action === "checkInvitationManager") out = { success: true };
    else if (action === "createInvitation") out = createInvitation_(body.invitation, body.codeHash);
    else if (action === "listInvitations") out = listInvitations_();
    else if (action === "revokeInvitation") out = revokeInvitation_(body.id);
    else if (action === "findInvitation") out = findInvitation_(body.codeHash, body.whatsapp);
    else if (action === "getInvitation") out = getInvitation_(body.id);
    else if (action === "submitInvitation") out = submitInvitation_(body.id, body.record, receivedAt);
    else return { success: false, message: "Unknown action: " + action };
    SpreadsheetApp.flush();
    return out;
  } finally {
    lock.releaseLock();
  }
}

function fail_(code) {
  return { success: false, code: code };
}

function invitationRows_() {
  const sheet = ensureSheet(INVITATIONS_SHEET, INVITATIONS_HEADERS);
  const data = sheet.getDataRange().getValues();
  const rows = [];
  for (let i = 1; i < data.length; i++) {
    if (!data[i][2]) continue;
    rows.push({ row: i + 1, codeHash: String(data[i][1]), inv: JSON.parse(data[i][2]) });
  }
  return { sheet: sheet, rows: rows };
}

function saveInvitation_(sheet, row, inv) {
  sheet.getRange(row, 3).setValue(JSON.stringify(inv));
}

// Teks yang diawali = + - @ akan dianggap rumus oleh Sheets.
function cleanText_(value) {
  return String(value === null || value === undefined ? "" : value).replace(/^[\s=+\-@]+/, "").slice(0, 200);
}

function createInvitation_(invitation, codeHash) {
  if (!invitation || !invitation.id || !codeHash) return fail_("invalid");
  const store = invitationRows_();
  const duplicate = store.rows.some(function(r) {
    return r.inv.whatsapp === invitation.whatsapp && r.inv.status === "active" &&
      Date.parse(r.inv.deadlineAt) > Date.now();
  });
  if (duplicate) return fail_("duplicate_active");
  invitation.fullName = cleanText_(invitation.fullName);
  invitation.positionApplied = cleanText_(invitation.positionApplied);
  invitation.email = cleanText_(invitation.email);
  invitation.status = "active";
  store.sheet.appendRow([invitation.id, codeHash, JSON.stringify(invitation)]);
  return { success: true, invitation: invitation };
}

function listInvitations_() {
  return { success: true, invitations: invitationRows_().rows.map(function(r) { return r.inv; }) };
}

function findRow_(store, predicate) {
  for (let i = 0; i < store.rows.length; i++) {
    if (predicate(store.rows[i])) return store.rows[i];
  }
  return null;
}

function findInvitation_(codeHash, whatsapp) {
  const found = findRow_(invitationRows_(), function(r) {
    return r.codeHash === codeHash && r.inv.whatsapp === whatsapp;
  });
  return found ? { success: true, invitation: found.inv } : fail_("not_found");
}

function getInvitation_(id) {
  const found = findRow_(invitationRows_(), function(r) { return r.inv.id === id; });
  return found ? { success: true, invitation: found.inv } : fail_("not_found");
}

/** Hasil tersimpan untuk undangan, termasuk baris yang sudah dihapus (soft delete) dari dashboard. */
function storedResult_(candidateId) {
  const sheet = ensureSheet("Candidates", CANDIDATES_HEADERS);
  const data = sheet.getDataRange().getValues();
  const idCol = data[0].indexOf("candidate_id");
  const jsonCol = data[0].indexOf("full_record_json");
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][idCol]) === candidateId) return JSON.parse(data[i][jsonCol]);
  }
  return null;
}

function revokeInvitation_(id) {
  const store = invitationRows_();
  const found = findRow_(store, function(r) { return r.inv.id === id; });
  if (!found) return fail_("not_found");
  if (found.inv.status === "used" || storedResult_("MAN-" + id)) return fail_("used");
  found.inv.status = "revoked";
  found.inv.revokedAt = new Date().toISOString();
  saveInvitation_(store.sheet, found.row, found.inv);
  return { success: true, invitation: found.inv };
}

function markUsed_(store, found, candidateId) {
  if (found.inv.status === "used") return;
  found.inv.status = "used";
  found.inv.usedAt = new Date().toISOString();
  found.inv.resultId = candidateId;
  saveInvitation_(store.sheet, found.row, found.inv);
}

function submitInvitation_(id, record, receivedAt) {
  const store = invitationRows_();
  const found = findRow_(store, function(r) { return r.inv.id === id; });
  if (!found) return fail_("not_found");
  const candidateId = "MAN-" + id;

  const stored = storedResult_(candidateId);
  if (stored) {
    markUsed_(store, found, candidateId);
    return { success: true, already: true, record: stored };
  }
  if (found.inv.status !== "active") return fail_(found.inv.status === "revoked" ? "revoked" : "inconsistent");
  if (receivedAt > Date.parse(found.inv.deadlineAt)) return fail_("expired");
  if (!record || !record.candidate) return fail_("invalid");

  record.candidate_id = candidateId;
  Object.keys(record.candidate).forEach(function(key) {
    if (typeof record.candidate[key] === "string") record.candidate[key] = cleanText_(record.candidate[key]);
  });
  const saved = saveAssessment(record);
  if (!saved.success) return fail_("invalid");
  markUsed_(store, found, candidateId);
  return { success: true, already: false, record: record };
}
