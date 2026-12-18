// WHO health statistics (RESEARCH_QUERY) and code review with a static scan (CODE_REVIEW).
import { makeRoute, S, I, L, E } from "../engine.mjs";
import { keywords, getJson, cached, clip, fmtN } from "./kit.mjs";

const enc = encodeURIComponent;

// ---------------- WHO Global Health Observatory ----------------
const WHO = "https://ghoapi.azureedge.net/api";
const HEALTH_RX = /(life expectancy|mortality|death|births?|immuni[sz]ation|vaccin|malaria|tubercul|\bhiv\b|\baids\b|cholera|measles|obesity|overweight|smok|tobacco|alcohol|health|disease|prevalence|incidence|physician|doctors?|nurse|nursing|hospital|sanitation|drinking water|nutrition|stunting|wasting|anaemia|anemia|suicide|cancer|diabetes|maternal|infant|neonatal|child|\bwho\b|hypertension|blood pressure|fertility|obese|expenditure on health|health expenditure)/i;
const GENERIC = new Set("who rate according world health organization organisation estimate estimates estimated statistics statistic data number percent percentage per level value values report reported year years country countries global worldwide people population".split(" "));
const sq = (s) => String(s).replace(/'/g, "''");

async function whoIndicators(text) {
  const t = keywords(text, 14).terms.map((x) => x.toLowerCase()).filter((x) => x.length > 2 && !GENERIC.has(x) && !/^\d+$/.test(x));
  const sets = [t.slice(0, 3), t.slice(0, 2), t.slice(0, 1)].filter((a) => a.length);
  const seen = new Set();
  for (const set of sets) {
    const key = set.join("|");
    if (seen.has(key)) continue; seen.add(key);
    const filt = set.map((w) => `contains(tolower(IndicatorName),'${sq(w)}')`).join(" and ");
    const u = `${WHO}/Indicator?$filter=${enc(filt)}&$select=IndicatorCode,IndicatorName&$top=25`;
    const d = await cached(`who:i:${u}`, 3600e3, () => getJson(u, { timeout: 9000, retries: 1 })).catch(() => null);
    const list = d?.value || [];
    if (!list.length) continue;
    list.sort((a, b) => a.IndicatorName.length - b.IndicatorName.length);
    return list.slice(0, 4);
  }
  return [];
}
async function whoCountry(text) {
  const words = [...String(text).matchAll(/\b([A-Z][a-z\u00c0-\u024f]+(?:\s+(?:and|of|the)?\s*[A-Z][a-z\u00c0-\u024f]+){0,2})\b/g)].map((m) => m[1]);
  const cands = [...new Set(words.flatMap((w) => { const p = w.split(/\s+/); return p.length > 1 ? [w, ...p] : [w]; }))].filter((w) => w.length > 3 && !/^(What|Which|According|World|Health|Organization|Who|How|Was|Were|Is|Are|Does|Did|Tell|Show|Find|The|Global)$/.test(w));
  for (const c of cands.slice(0, 6)) {
    const u = `${WHO}/DIMENSION/COUNTRY/DimensionValues?$filter=${enc(`contains(Title,'${sq(c)}')`)}`;
    const d = await cached(`who:c:${u}`, 3600e3, () => getJson(u, { timeout: 8000, retries: 1 })).catch(() => null);
    const v = (d?.value || []).sort((a, b) => a.Title.length - b.Title.length)[0];
    if (v) return { code: v.Code, title: v.Title };
  }
  return null;
}
const SEX = { SEX_BTSX: "both sexes", SEX_MLE: "male", SEX_FMLE: "female" };

export const who = makeRoute({
  intent: "RESEARCH_QUERY",
  params: ["question"],
  persona: "a public health analyst who answers from World Health Organization statistics and established knowledge",
  guide: "When FACTS give WHO values, state the indicator, the country, the year and the value with its unit and its confidence interval when one is given, and say which sex or group each value covers. Use the both-sexes value unless the question names a sex. For questions that are not about health statistics answer from established knowledge in the same style.",
  fields: [S("answer", "the one-paragraph research answer"), I("source_count"), L("sources"), S("brief", "the answer in one plain sentence of at most 80 characters")],
  skipLlm: ["source_count", "sources"],
  words: 110,
  maxTokens: 450,
  deadline: 9000,
  llmTimeout: 11000,
  async run(input) {
    const text = input.text;
    if (!HEALTH_RX.test(text)) return { facts: [] };
    const inds = await whoIndicators(text);
    if (!inds.length) return { facts: [] };
    const ctry = await whoCountry(text);
    const year = /\b(19[6-9]\d|20[0-3]\d)\b/.exec(text)?.[1];
    let ind = inds[0], rows = [], u = "";
    if (ctry) {
      for (const cand of inds) {
        const f = `SpatialDim eq '${ctry.code}'${year ? ` and TimeDim eq ${year}` : ""}`;
        u = `${WHO}/${cand.IndicatorCode}?$filter=${enc(f)}&$orderby=TimeDim desc&$top=${year ? 12 : 9}`;
        const d = await cached(`who:d:${u}`, 3600e3, () => getJson(u, { timeout: 10000, retries: 1 })).catch(() => null);
        rows = (d?.value || []).filter((r) => r.NumericValue !== null && r.NumericValue !== undefined);
        if (rows.length) { ind = cand; break; }
      }
    }
    const facts = [`WHO Global Health Observatory indicator ${ind.IndicatorCode}: ${ind.IndicatorName}.`];
    const sources = [`https://www.who.int/data/gho/data/indicators/indicator-details/GHO/${ind.IndicatorCode}`];
    if (ctry && rows.length) {
      const byYear = new Map();
      for (const r of rows) { const k = r.TimeDim; byYear.set(k, [...(byYear.get(k) || []), r]); }
      for (const [y, rs] of [...byYear.entries()].slice(0, year ? 1 : 3)) {
        facts.push(`${ctry.title}, ${y}: ${rs.map((r) => `${SEX[r.Dim1] || r.Dim1 || "all"} ${r.Value || r.NumericValue}`).join("; ")}.`);
      }
      sources.push(u);
    } else if (ctry) facts.push(`WHO publishes no value of this indicator for ${ctry.title}${year ? ` in ${year}` : ""}. Other indicators with a similar name were checked as well.`);
    else facts.push("The request names no country that the WHO country list recognises, so no country value was read.");
    return { facts, sources, fields: { source_count: sources.length, sources } };
  },
  finish: (out, { reason }) => { if (!out.answer) out.answer = reason; },
});

// ---------------- code review ----------------
const RULES = [
  [/\b(select|insert|update|delete)\b[^;\n]*(\+\s*\w|\$\{|%s|\.format\(|f["'])/i, "builds an SQL statement from strings, which allows SQL injection; use bound parameters"],
  [/\beval\s*\(|\bexec\s*\(|os\.system\s*\(|shell\s*=\s*True|child_process\.exec\(/, "runs a dynamic command or code string; validate the input or avoid the call"],
  [/(password|passwd|secret|api[_-]?key|token)\s*[:=]\s*["'][^"'\s]{6,}["']/i, "hard-coded credential; move it to configuration or a secret store"],
  [/\bexcept\s*:\s*(?:pass)?\s*$|catch\s*\([^)]*\)\s*\{\s*\}/, "swallows every error silently; catch the specific error and handle or log it"],
  [/def\s+\w+\([^)]*=\s*(\[\]|\{\}|set\(\))/, "mutable default argument is shared between calls"],
  [/,\s*_\s*:?=\s*\w+[.(]/, "ignores a returned error or value; check it"],
  [/\bstrcpy\s*\(|\bgets\s*\(|\bsprintf\s*\(/, "unbounded C string call can overflow the buffer; use a bounded variant"],
  [/\bmd5\b|\bsha1\b|\bDES\b/i, "weak hash or cipher; use SHA-256 or an authenticated modern cipher"],
  [/\bMath\.random\(\)|\brandom\.random\(\)/, "non-cryptographic random source; use a cryptographic generator for secrets or tokens"],
];
function scan(code) {
  const out = [];
  const lines = String(code).split("\n");
  lines.forEach((ln, i) => {
    for (const [rx, msg] of RULES) if (msg && rx.test(ln) && out.length < 8) out.push(`Line ${i + 1} (\`${clip(ln.trim(), 70)}\`): ${msg}.`);
  });
  const div = lines.map((ln, i) => [i + 1, ln]).filter(([, ln]) => /[\w)\]]\s*\/\s*[a-zA-Z_]\w*\s*[;)\n]?/.test(ln) && !/\/\/|\/\*|http|["'][^"']*\/[^"']*["']/.test(ln));
  if (div.length && !/\b(if|assert|raise|panic|throw|return\s+err)\b[^\n]*(==\s*0|!=\s*0|\bzero\b)/i.test(code)) out.push(`Line ${div[0][0]}: divides by a variable with no visible zero check; guard the divisor.`);
  return out;
}
const LANG = (c) => (/\bfunc\s+\w+\(|:=|package\s+main/.test(c) ? "Go" : /\bdef\s+\w+\(|import\s+\w+\s*$|self\./m.test(c) ? "Python" : /\bfunction\b|=>|console\.log|const\s+\w+\s*=/.test(c) ? "JavaScript or TypeScript" : /public\s+(static\s+)?\w+|System\.out/.test(c) ? "Java" : /#include|->|\bint\s+main\b/.test(c) ? "C or C++" : /\bfn\s+\w+\(|let\s+mut\b/.test(c) ? "Rust" : "unknown language");

export const review = makeRoute({
  intent: "CODE_REVIEW",
  params: ["code"],
  persona: "a senior software engineer who reviews code for correctness, security and maintainability",
  guide: `Review the code in the request. Open with the verdict in one sentence. Then list the concrete defects in order of severity, each with the line or symbol, why it fails with a minimal input that triggers it, and the fix. Mention only real problems that the code shows. If the code is correct say so and name what you checked. verdict is Request changes when any defect can fail or be exploited, Comment when only style or minor points remain, and Approve when the code is correct and safe. findings holds one short string per defect.`,
  fields: [E("verdict", ["Approve", "Request changes", "Comment"], "review verdict"), L("findings", "one short string per finding"), S("summary", "two sentence summary of the review")],
  words: 130,
  maxTokens: 650,
  deadline: 5000,
  llmTimeout: 13000,
  defaults: { verdict: "Comment" },
  async run(input) {
    const code = input.text;
    const hints = scan(code);
    const facts = [`Language guess: ${LANG(code)}; ${code.split("\n").length} lines.`];
    if (hints.length) facts.push(`Static scan hints (verify each against the code before repeating it): ${hints.join(" ")}`);
    else facts.push("Static scan found none of the common risky patterns.");
    return { facts };
  },
});
