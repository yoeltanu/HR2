// HANYA untuk spreadsheet UJI yang masih kosong. Jangan ditambahkan ke proyek Apps Script Production.
// Jalankan setupUji sekali dari editor: membuat sheet, SECRET_KEY, dan tiga akun uji. Hasilnya tampil di Execution log.
function setupUji() {
  const props = PropertiesService.getScriptProperties();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const filled = ["Candidates", "AdminUsers"].some(function (name) {
    const sheet = ss.getSheetByName(name);
    return sheet && sheet.getDataRange().getValues().length > 1;
  });
  if (props.getProperty("SECRET_KEY") || filled) {
    throw new Error("Dibatalkan: spreadsheet ini sudah berisi data atau SECRET_KEY. Gunakan spreadsheet uji baru yang kosong.");
  }

  const random = function () { return Utilities.getUuid().replace(/-/g, ""); };
  setupSheets();
  const users = ss.getSheetByName("AdminUsers");
  const lines = [["uji-hrga", "hrga"], ["uji-admin", "admin"], ["uji-super", "superadmin"]].map(function (user) {
    const password = "Uji-" + random().slice(0, 12);
    users.appendRow([user[0], password, user[1], true, new Date().toISOString(), ""]);
    return user[0] + "  " + password + "  (" + user[1] + ")";
  });
  const secret = random() + random();
  props.setProperty("SECRET_KEY", secret);
  Logger.log("GOOGLE_SCRIPT_SECRET untuk Vercel:\n" + secret + "\n\nAkun uji (simpan di tempat aman):\n" + lines.join("\n"));
}
