// Monthly railroad employment from the U.S. Surface Transportation Board (49 CFR Part 1246, the Form EMPL report that replaced Wage Form C).
// Every Class I railroad and Amtrak reports the average number of employees at mid-month in six job groups (100 to 600).
// The snapshot is the STB's own consolidated file (STB-1246-ALL-CARRIERS.csv), packed into lib/p2/data/identity.json.gz as
// stb[mark][YYYY-MM] = [group 100, 200, 300, 400, 500, 600] by tools/build_identity_data.py (steps stb and pack).
import { MONTHS } from "../engine.mjs";

const SOURCE = "https://www.stb.gov/reports-data/economic-data/employment-data/";
const GROUPS = [
  [100, "executives, officials and staff assistants"],
  [200, "professional and administrative"],
  [300, "maintenance of way and structures"],
  [400, "maintenance of equipment and stores"],
  [500, "transportation other than train and engine"],
  [600, "transportation train and engine"],
];
// [AAR reporting mark, how a request names the carrier]
const CARRIERS = [
  ["UP", /union\s+pacific/i],
  ["BNSF", /\bbnsf\b|burlington\s+northern/i],
  ["CSXT", /\bcsx\b/i],
  ["NS", /norfolk\s+southern/i],
  ["GTC", /grand\s+trunk/i],
  ["AMTK", /amtrak|national\s+railroad\s+passenger/i],
  ["CPKC", /\bcpkc\b|canadian\s+pacific/i],
];
const MON = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const nf = (n) => Number(n).toLocaleString("en-US");
const title = (ym) => { const [y, m] = ym.split("-"); const n = MONTHS[Number(m) - 1]; return `${n[0].toUpperCase()}${n.slice(1)} ${y}`; };

// A request about this report names the Board, a railroad and employees.
export const isStbRequest = (text) => /\b(?:STB|Surface Transportation Board)\b/.test(text) && /\brail(?:road|way)?s?\b/i.test(text) && /\bemploy/i.test(text);

export function monthOf(text) {
  let m = new RegExp(`\\b${MON}\\.?,?\\s+(\\d{4})\\b`, "i").exec(text);
  if (m) return `${m[2]}-${String(MONTHS.findIndex((x) => x.startsWith(m[1].slice(0, 3).toLowerCase())) + 1).padStart(2, "0")}`;
  m = /\b(\d{4})-(0[1-9]|1[0-2])\b(?!-\d)/.exec(text);
  if (m) return `${m[1]}-${m[2]}`;
  m = /\b(0?[1-9]|1[0-2])\/(\d{4})\b/.exec(text);
  return m ? `${m[2]}-${String(m[1]).padStart(2, "0")}` : "";
}

export function carrierOf(named, text) {
  for (const hay of [named, text]) for (const [mark, re] of CARRIERS) if (hay && re.test(hay)) return mark;
  return "";
}

// req: the parsed request of identity.mjs (named company and the request text). S_: the snapshot. Returns a route result, or null when the request is not answerable from this file.
export function stbAnswer(req, S_) {
  const stb = S_?.stb;
  if (!stb) return null;
  const mark = carrierOf(req.named, req.text);
  if (!mark) return null;
  // a request that names no month gets the latest month of the file, and says so
  const named = monthOf(req.text);
  const ym = named || Object.keys(stb[mark] || {}).sort().pop() || "";
  const range = /categor\w*\s+(\d{3})\s*(?:through|thru|to|-|and)\s*(\d{3})/i.exec(req.text);
  const lo = range ? Math.min(Number(range[1]), Number(range[2])) : 100;
  const hi = range ? Math.max(Number(range[1]), Number(range[2])) : 600;
  const used = GROUPS.filter(([g]) => g >= lo && g <= hi);
  if (!ym || !used.length) return null;
  const company = String(req.named || "").trim() || mark;
  const months = Object.keys(stb[mark] || {}).sort();
  const row = stb[mark]?.[ym];
  if (!row) {
    const span = months.length ? ` The file holds ${company} for ${title(months[0])} to ${title(months[months.length - 1])}.` : "";
    return { direct: true, found: false, reason: `The STB monthly railroad employment file (49 CFR Part 1246) holds no record for ${company} in ${title(ym)}.${span}`, fields: { company }, sources: [SOURCE], confidence: 0.7 };
  }
  const counts = used.map(([g]) => row[GROUPS.findIndex(([x]) => x === g)]);
  const total = counts.reduce((a, b) => a + b, 0);
  const span = lo === 100 && hi === 600 ? "100 through 600" : `${lo} through ${hi}`;
  const lines = [
    `company: ${company}`,
    `employee_count: ${total}`,
    "units: employees",
    `reporting month: ${title(ym)}${named ? "" : " (the latest month in the STB file; the request names none)"}`,
    `measure: average number of employees at mid-month, summed across job groups ${span}`,
    `scope: system level, ${used.length === 6 ? "all six job groups" : `job groups ${span}`} (${used.map(([g, d]) => `${g} ${d}`).join("; ")})`,
    "publisher: U.S. Surface Transportation Board (STB), monthly railroad employment report under 49 CFR Part 1246",
    `Group counts: ${used.map(([g], i) => `${g}: ${nf(counts[i])}`).join("; ")} (total ${nf(total)}).`,
    `Source: ${SOURCE}`,
  ];
  return { direct: true, reason: lines.join("\n"), fields: { company, employee_count: total }, sources: [SOURCE], confidence: 0.95 };
}
