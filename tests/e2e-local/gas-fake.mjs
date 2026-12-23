// Menjalankan google-apps-script/Code.gs + ManualAccess.gs asli di atas tiruan layanan Google (BUKAN Sheets asli).
// Tiruan meniru koersi Sheets yang relevan: teks angka menjadi number, teks "=…"/"+…" menjadi rumus.
import { readFileSync } from "node:fs";
import vm from "node:vm";

export function loadGas(secret = "local-secret") {
  const sheets = new Map();
  const locks = { held: false };
  const coerce = (v) => {
    if (typeof v !== "string") return v;
    if (/^[=+]/.test(v)) return `#FORMULA ${v}`;
    return /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v;
  };
  const makeSheet = (name) => {
    const rows = [];
    const sheet = {
      rows,
      appendRow: (r) => rows.push(r.map(coerce)),
      getLastColumn: () => rows[0]?.length ?? 0,
      getDataRange: () => ({ getValues: () => rows.map((r) => [...r]) }),
      getRange: (row, col, n = 1, m = 1) => ({
        getValues: () => Array.from({ length: n }, (_, i) => Array.from({ length: m }, (_, j) => rows[row - 1 + i]?.[col - 1 + j] ?? "")),
        setValue: (v) => { rows[row - 1][col - 1] = coerce(v); }
      })
    };
    sheets.set(name, sheet);
    return sheet;
  };
  const context = {
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({ getSheetByName: (n) => sheets.get(n) ?? null, insertSheet: makeSheet }),
      flush: () => {}
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => secret }) },
    LockService: {
      getScriptLock: () => ({
        waitLock: () => { if (locks.held) throw new Error("lock busy"); locks.held = true; },
        releaseLock: () => { locks.held = false; }
      })
    },
    ContentService: { MimeType: { JSON: "json" }, createTextOutput: (text) => ({ setMimeType: () => text }) }
  };
  vm.createContext(context);
  for (const file of ["Code.gs", "ManualAccess.gs"]) {
    vm.runInContext(readFileSync(new URL(`../../google-apps-script/${file}`, import.meta.url), "utf8"), context);
  }
  const post = (body) => JSON.parse(context.doPost({ postData: { contents: JSON.stringify({ secret, ...body }) } }));
  const get = (parameter) => JSON.parse(context.doGet({ parameter }));
  /** Baris sheet sebagai objek {header: nilai}. */
  const table = (name) => {
    const [head = [], ...rows] = sheets.get(name)?.rows ?? [];
    return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
  };
  return { post, get, table, locks };
}
