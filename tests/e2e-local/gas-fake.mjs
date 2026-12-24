// Menjalankan google-apps-script/Code.gs + ManualAccess.gs asli di atas tiruan layanan Google (BUKAN Sheets asli).
// Tiruan meniru koersi Sheets yang relevan: teks angka menjadi number, teks "=…"/"+…" menjadi rumus.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { randomUUID } from "node:crypto";

/** secret = isi Script Properties ("" = belum dikonfigurasi). */
export function loadGas(secret = "local-secret", extraFiles = []) {
  const sheets = new Map();
  const locks = { held: false, manual: false, unlockedWrites: 0 };
  // Titik sisip untuk uji: dipanggil tepat sebelum setiap penulisan (simulasi permintaan menyela / gagal di tengah).
  const hooks = { beforeWrite: null };
  const write = (sheet) => {
    if (locks.manual && !locks.held) locks.unlockedWrites++;
    hooks.beforeWrite?.(sheet);
  };
  const coerce = (v) => {
    if (typeof v !== "string") return v;
    if (v.startsWith("'")) return v.slice(1); // apostrof = paksa teks, tidak ikut terbaca
    if (/^[=+@]|^-\D/.test(v)) return `#RUMUS ${v}`;
    return /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v;
  };
  const makeSheet = (name) => {
    const rows = [];
    const sheet = {
      rows,
      appendRow: (r) => { write(name); rows.push(r.map(coerce)); },
      getLastColumn: () => rows[0]?.length ?? 0,
      getDataRange: () => ({ getValues: () => rows.map((r) => [...r]) }),
      getRange: (row, col, n = 1, m = 1) => ({
        getValues: () => Array.from({ length: n }, (_, i) => Array.from({ length: m }, (_, j) => rows[row - 1 + i]?.[col - 1 + j] ?? "")),
        setValue: (v) => { write(name); (rows[row - 1] ??= [])[col - 1] = coerce(v); }
      })
    };
    sheets.set(name, sheet);
    return sheet;
  };
  const properties = { SECRET_KEY: secret };
  const logs = [];
  const context = {
    Utilities: { getUuid: () => randomUUID() },
    Logger: { log: (text) => logs.push(String(text)) },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({ getSheetByName: (n) => sheets.get(n) ?? null, insertSheet: makeSheet }),
      flush: () => {}
    },
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: (k) => properties[k] ?? "", setProperty: (k, v) => { properties[k] = v; } })
    },
    LockService: {
      getScriptLock: () => ({
        waitLock: () => { if (locks.held) throw new Error("lock busy"); locks.held = true; },
        releaseLock: () => { locks.held = false; }
      })
    },
    ContentService: { MimeType: { JSON: "json" }, createTextOutput: (text) => ({ setMimeType: () => text }) }
  };
  vm.createContext(context);
  for (const file of ["Code.gs", "ManualAccess.gs", ...extraFiles]) {
    vm.runInContext(readFileSync(new URL(`../../google-apps-script/${file}`, import.meta.url), "utf8"), context);
  }
  const post = (body) => {
    const outer = locks.manual;
    locks.manual = /Invitation|copyManual/.test(body.action);
    try {
      return JSON.parse(context.doPost({ postData: { contents: JSON.stringify({ secret, ...body }) } }));
    } finally {
      locks.manual = outer;
    }
  };
  /** Meniru pengisian manual sheet AdminUsers oleh pemilik (tidak ada akun bawaan). */
  const addUser = (username, password, role, active = true) => {
    const sheet = sheets.get("AdminUsers") ?? makeSheet("AdminUsers");
    if (!sheet.rows.length) sheet.rows.push(["username", "password", "role", "active", "created_at", "updated_at"]);
    sheet.rows.push([username, password, role, active, "", ""]);
  };
  const get = (parameter) => JSON.parse(context.doGet({ parameter }));
  /** Baris sheet sebagai objek {header: nilai}. */
  const table = (name) => {
    const [head = [], ...rows] = sheets.get(name)?.rows ?? [];
    return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
  };
  return { post, get, table, locks, hooks, addUser, context, properties, logs };
}
