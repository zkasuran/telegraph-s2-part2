// Checks the STB railroad employment route against the STB's own file: every carrier and month asked, the answer must hold the sum of the six job groups.
//   node test/stb_check.mjs [route] [--n 80] [--live https://telegraph-answers-p2.vercel.app]
// The expected values come from the downloaded CSV (tools/build_identity_data.py stb), read here independently of the packed snapshot.
import { readFileSync } from "node:fs";
import { call } from "./call.mjs";

const CSV = process.env.STB_CSV;
if (!CSV) { console.error("set STB_CSV to STB-1246-ALL-CARRIERS.csv (python3 tools/build_identity_data.py stb saves it as identity-build/stb.csv)"); process.exit(2); }
const args = process.argv.slice(2);
const route = args[0] && !args[0].startsWith("--") ? args[0] : "company";
const n = args.includes("--n") ? Number(args[args.indexOf("--n") + 1]) : 80;
const live = args.includes("--live") ? args[args.indexOf("--live") + 1] : "";

// CSV reader that honours quoted fields: sub_measure holds commas ("L100-Executives, Officials, and Staff Assistants")
function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n") { row.push(cell.replace(/\r$/, "")); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.length > 1);
}
const table = parseCsv(readFileSync(CSV, "utf8"));
const head = table[0];
const col = (name) => { const i = head.indexOf(name); if (i < 0) throw new Error(`column ${name} not in ${CSV}`); return i; };
const iMark = col("railroad_aar_reporting_mark"), iStart = col("report_period_start_date"), iSub = col("sub_measure"), iVal = col("fact_value");
const sums = new Map();
for (const c of table.slice(1)) {
  const m = /^L([1-6]00)/.exec(c[iSub] || "");
  if (!m) continue;
  const key = `${c[iMark]}|${c[iStart].slice(0, 7)}`;
  const cur = sums.get(key) || { total: 0, lines: 0 };
  cur.total += Math.round(Number(c[iVal]));
  cur.lines++;
  sums.set(key, cur);
}
const NAMES = { UP: "Union Pacific Railroad Company", BNSF: "BNSF Railway Company", CSXT: "CSX Transportation, Inc.", NS: "Norfolk Southern Railway Company", GTC: "Grand Trunk Corporation", AMTK: "National Railroad Passenger Corporation (Amtrak)", CPKC: "Canadian Pacific Kansas City" };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const keys = [...sums.entries()].filter(([, v]) => v.lines === 6).map(([k]) => k);
// a spread over the whole file, not the first rows
const pick = Array.from({ length: Math.min(n, keys.length) }, (_, i) => keys[Math.floor((i * keys.length) / Math.min(n, keys.length))]);

async function ask(p) {
  if (live) {
    const r = await fetch(`${live.replace(/\/$/, "")}/${route}?${new URLSearchParams(p)}`, { headers: { "user-agent": "curl/8.5.0" } });
    return r.json();
  }
  return (await call(route, p)).out;
}

let pass = 0;
const bad = [];
for (const k of pick) {
  const [mark, ym] = k.split("|");
  const [y, m] = ym.split("-");
  const company = NAMES[mark];
  const question = `I need a source-backed staffing enrichment for ${company}, for the month ${MONTHS[Number(m) - 1]} ${y}. Use this railroad reporting system and month, rather than a different company or period. Retrieve people in the STB railroad-employees table, summed across categories 100 through 600. Answer as compact labelled text: company, employee_count, units, reporting month, measure, scope and publisher.`;
  const out = await ask({ company, question });
  const want = sums.get(k).total;
  const ok = out.found !== false && out.employee_count === want && String(out.reason).includes(`employee_count: ${want}`) && String(out.reason).includes(`reporting month: ${MONTHS[Number(m) - 1]} ${y}`);
  if (ok) pass++; else bad.push(`${mark} ${ym}: want ${want}, got ${out.employee_count} (${String(out.reason).slice(0, 80)})`);
}
// a range of categories, a month outside the file and a carrier the file does not hold
const r1 = await ask({ company: NAMES.UP, question: `Staffing enrichment for ${NAMES.UP}, March 2017, STB railroad-employees table, summed across categories 300 through 600.` });
const up = sums.get("UP|2017-03");
const rowsUP = table.slice(1).filter((c) => c[iMark] === "UP" && c[iStart].startsWith("2017-03") && /^L[3-6]00/.test(c[iSub]));
const want300 = rowsUP.reduce((a, c) => a + Math.round(Number(c[iVal])), 0);
const rangeOk = r1.employee_count === want300 && want300 > 0 && want300 < up.total;
const r2 = await ask({ company: NAMES.UP, question: `Staffing for ${NAMES.UP}, month March 2009, STB railroad-employees table, categories 100 through 600.` });
const outsideOk = r2.found === false && /holds no record/.test(String(r2.reason));
console.log(`categories 300 through 600: want ${want300}, got ${r1.employee_count} ${rangeOk ? "ok" : "WRONG"}`);
console.log(`month outside the file: found=${r2.found} ${outsideOk ? "ok" : "WRONG"}`);
console.log(`${live ? "live " + live : "in-process"} route /${route}: ${pass}/${pick.length} carrier-months equal the STB sum (${keys.length} complete carrier-months in the file)`);
if (bad.length) console.log("failing:\n" + bad.slice(0, 10).join("\n"));
process.exit(pick.length > 0 && pass === pick.length && rangeOk && outsideOk ? 0 : 1);
