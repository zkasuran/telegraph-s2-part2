// Local server around the same handler Vercel runs: node test/serve.mjs [port]
import http from "node:http";
import handler from "../api/index.js";
const port = Number(process.argv[2] || 8799);
http.createServer(async (req, res) => {
  let body = "";
  for await (const c of req) body += c;
  try { if (body) req.body = JSON.parse(body); } catch { req.body = body; }
  handler(req, res);
}).listen(port, () => console.log("listening", port));
