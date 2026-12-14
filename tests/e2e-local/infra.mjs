import http from "node:http";
const PGRST = "http://localhost:3399";
let failResults = false;
const gas = [];
// Proxy /rest/v1 -> PostgREST (meniru Supabase) + saklar gangguan koneksi
http.createServer((req, res) => {
  if (req.url.startsWith("/__fail")) { failResults = req.url.includes("on=1"); res.end("ok"); return; }
  const chunks = []; req.on("data", c => chunks.push(c)); req.on("end", async () => {
    if (failResults && req.url.includes("recruitment_test_results") && req.method === "POST") { res.writeHead(503); res.end("{}"); return; }
    const u = new URL(PGRST + req.url.replace(/^\/rest\/v1/, ""));
    const h = { ...req.headers }; delete h.host; delete h["content-length"]; delete h.authorization; delete h.apikey;
    const r = await fetch(u, { method: req.method, headers: h, body: ["GET","HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks) });
    res.writeHead(r.status, { "content-type": "application/json" }); res.end(Buffer.from(await r.arrayBuffer()));
  });
}).listen(3398);
// Stub Google Apps Script (BUKAN Sheets production)
http.createServer((req, res) => {
  if (req.method === "GET") { res.end(JSON.stringify(gas.map(g => ({ id: g.record.candidate_id, level: g.record.candidate.assessmentLevel })))); return; }
  const chunks = []; req.on("data", c => chunks.push(c)); req.on("end", () => {
    const b = JSON.parse(Buffer.concat(chunks).toString());
    if (b.action === "submitAssessment") gas.push(b);
    res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ success: true }));
  });
}).listen(3397);
console.log("infra up");
