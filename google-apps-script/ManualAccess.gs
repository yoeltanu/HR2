// Jalur login manual. Tambahkan file ini ke proyek Apps Script yang sama dengan Code.gs.
// Data utama undangan dan hasil ada di database HR2. Sheets hanya: cek wewenang admin dan salinan hasil.
const MANAGER_ROLES = ["hrga", "superadmin"];

function handleManualAction(action, body) {
  if (action === "checkAdminActive") {
    return activeAdmin_(body.actor) ? { success: true } : { success: false, code: "inactive" };
  }
  if (action === "checkInvitationManager") {
    const by = activeAdmin_(body.actor);
    return by && MANAGER_ROLES.indexOf(by.role) !== -1 ? { success: true } : { success: false, code: "forbidden" };
  }
  return copyManualResult_(body.record);
}

/** Satu baris per candidate_id, juga bila dipanggil berulang atau bersamaan. Baris yang sudah dihapus tidak dibuat lagi. */
function copyManualResult_(record) {
  if (!record || !record.candidate || String(record.candidate_id).indexOf("MAN-") !== 0) {
    return { success: false, code: "invalid" };
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sheet = ensureSheet("Candidates", CANDIDATES_HEADERS);
    const data = sheet.getDataRange().getValues();
    const idCol = data[0].indexOf("candidate_id");
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][idCol]) === record.candidate_id) return { success: true, already: true };
    }
    const saved = saveAssessment(record);
    if (!saved.success) return { success: false, code: "invalid" };
    SpreadsheetApp.flush();
    return { success: true, already: false };
  } finally {
    lock.releaseLock();
  }
}
