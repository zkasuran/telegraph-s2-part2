// Calls a route of the local handler in process: node test/call.mjs <route> "<question>" [name=value ...]
import handler from "../api/index.js";

export async function call(route, params) {
  const qs = new URLSearchParams(params).toString();
  const req = { url: `/${route}?${qs}`, headers: { "user-agent": "local-test" } };
  let body = "";
  const res = { statusCode: 0, setHeader() {}, end(b) { body = b; } };
  const t0 = Date.now();
  await handler(req, res);
  return { ms: Date.now() - t0, out: JSON.parse(body) };
}

if (process.argv[1].endsWith("call.mjs")) {
  const [route, question, ...rest] = process.argv.slice(2);
  const params = Object.fromEntries(rest.map((x) => x.split(/=(.*)/s).slice(0, 2)));
  if (question) params.question = question;
  const { ms, out } = await call(route, params);
  console.log(`${ms} ms | found=${out.found} verdict=${out.verdict} conf=${out.confidence} ai=${out.ai_generated}`);
  const { reason, answer, summary, sources, ...rest2 } = out;
  console.log("REASON:", String(reason || answer || "").slice(0, 1400));
  console.log("FIELDS:", JSON.stringify(rest2).slice(0, 700));
  if (sources?.length) console.log("SOURCES:", JSON.stringify(sources).slice(0, 300));
}
