import http from "node:http";
const PGRST = "http://localhost:3399";
let failResults = false, erpDown = false, dbDown = false, authDown = false;
const erpWrites = [];
// Proxy /rest/v1 -> PostgREST (meniru Supabase) + saklar gangguan
http.createServer((req, res) => {
  if (req.url.startsWith("/__fail")) { failResults = req.url.includes("on=1"); res.end("ok"); return; }
  if (req.url.startsWith("/__erp")) { erpDown = req.url.includes("down=1"); res.end("ok"); return; }
  if (req.url.startsWith("/__db")) { dbDown = req.url.includes("down=1"); res.end("ok"); return; }
  if (req.url.startsWith("/__auth")) { authDown = req.url.includes("down=1"); res.end("ok"); return; }
  if (req.url.startsWith("/__writes")) { res.end(JSON.stringify(erpWrites)); return; }
  const chunks = []; req.on("data", c => chunks.push(c)); req.on("end", async () => {
    // __db = seluruh database mati; __erp = hanya tabel rekrutmen ERP yang tidak bisa diperiksa.
    const manual = /\/(rpc\/)?hr2_/.test(req.url);
    if (authDown && req.url.includes("/hr2_admin_users")) { res.writeHead(503); res.end("{}"); return; }
    if (dbDown || (erpDown && !manual)) { res.writeHead(503); res.end("{}"); return; }
    if (failResults && req.url.includes("recruitment_test_results") && req.method === "POST") { res.writeHead(503); res.end("{}"); return; }
    if (req.method !== "GET" && !manual) erpWrites.push(`${req.method} ${req.url}`);
    const u = new URL(PGRST + req.url.replace(/^\/rest\/v1/, ""));
    const h = { ...req.headers }; delete h.host; delete h["content-length"]; delete h.authorization; delete h.apikey;
    const r = await fetch(u, { method: req.method, headers: h, body: ["GET","HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks) });
    res.writeHead(r.status, { "content-type": "application/json" }); res.end(Buffer.from(await r.arrayBuffer()));
  });
}).listen(3398);
console.log("infra up");
