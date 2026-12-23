import http from "node:http";
import { loadGas } from "./gas-fake.mjs";
const PGRST = "http://localhost:3399";
let failResults = false, erpDown = false, gasDown = false;
const erpWrites = [];
const gas = loadGas();
gas.addUser("hrga1", "rahasia-hrga-uji", "hrga");
gas.addUser("staf", "rahasia-staf-uji", "admin");
gas.addUser("bos", "rahasia-bos-uji", "superadmin");
gas.addUser("admin", "admin123", "superadmin"); // akun bawaan lama yang sudah terlanjur ada
// Proxy /rest/v1 -> PostgREST (meniru Supabase) + saklar gangguan
http.createServer((req, res) => {
  if (req.url.startsWith("/__fail")) { failResults = req.url.includes("on=1"); res.end("ok"); return; }
  if (req.url.startsWith("/__erp")) { erpDown = req.url.includes("down=1"); res.end("ok"); return; }
  if (req.url.startsWith("/__gas")) { gasDown = req.url.includes("down=1"); res.end("ok"); return; }
  if (req.url.startsWith("/__writes")) { res.end(JSON.stringify(erpWrites)); return; }
  const chunks = []; req.on("data", c => chunks.push(c)); req.on("end", async () => {
    if (erpDown) { res.writeHead(503); res.end("{}"); return; }
    if (failResults && req.url.includes("recruitment_test_results") && req.method === "POST") { res.writeHead(503); res.end("{}"); return; }
    if (req.method !== "GET") erpWrites.push(`${req.method} ${req.url}`);
    const u = new URL(PGRST + req.url.replace(/^\/rest\/v1/, ""));
    const h = { ...req.headers }; delete h.host; delete h["content-length"]; delete h.authorization; delete h.apikey;
    const r = await fetch(u, { method: req.method, headers: h, body: ["GET","HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks) });
    res.writeHead(r.status, { "content-type": "application/json" }); res.end(Buffer.from(await r.arrayBuffer()));
  });
}).listen(3398);
// Proxy database HR2 (PostgREST kedua, database terpisah dari rekrutmen) + saklar gangguan
let hr2Down = false;
http.createServer((req, res) => {
  if (req.url.startsWith("/__hr2")) { hr2Down = req.url.includes("down=1"); res.end("ok"); return; }
  const chunks = []; req.on("data", c => chunks.push(c)); req.on("end", async () => {
    if (hr2Down) { res.writeHead(503); res.end("{}"); return; }
    const h = { ...req.headers }; delete h.host; delete h["content-length"]; delete h.authorization; delete h.apikey;
    const r = await fetch("http://localhost:3396" + req.url.replace(/^\/rest\/v1/, ""), { method: req.method, headers: h, body: ["GET","HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks) });
    res.writeHead(r.status, { "content-type": "application/json" }); res.end(Buffer.from(await r.arrayBuffer()));
  });
}).listen(3395);
// Apps Script lokal (BUKAN Sheets production). GET tanpa parameter = ringkasan baris hasil untuk tes.
http.createServer((req, res) => {
  res.setHeader("content-type", "application/json");
  const url = new URL(req.url, "http://x");
  if (req.method === "GET") {
    if (url.search && gasDown) { res.writeHead(500); return res.end("<html>down</html>"); }
    if (!url.search) return res.end(JSON.stringify(gas.table("Candidates").map(r => ({ id: r.candidate_id, level: Number(r.assessment_level), row: r }))));
    return res.end(JSON.stringify(gas.get(Object.fromEntries(url.searchParams))));
  }
  const chunks = []; req.on("data", c => chunks.push(c)); req.on("end", () => {
    if (gasDown) { res.writeHead(500); return res.end("<html>down</html>"); }
    res.end(JSON.stringify(gas.post(JSON.parse(Buffer.concat(chunks).toString()))));
  });
}).listen(3397);
console.log("infra up");
