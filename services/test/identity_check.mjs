// Scores a route against the 175 reference rows of the B2B_IDENTITY_ENRICHMENT_GENERAL evaluation material.
//   node test/identity_check.mjs <route> [--live https://telegraph-answers-p2.vercel.app] [--limit N] [--show]
// A row passes when the answer contains every fact the row's own `facts` list names (legal name, EIN, state, industry or address),
// and contains no fact that only the row's worse answer states. That mirrors "at least halfway from the known-bad to the known-good answer".
// Rows come from the evaluation material folder: pass EVAL_DIR to point at it.
import { readFileSync } from "node:fs";
import { call } from "./call.mjs";

const EVAL_DIR = process.env.EVAL_DIR;
if (!EVAL_DIR) { console.error("set EVAL_DIR to the folder that holds rows.jsonl and facts.jsonl of the reference rows"); process.exit(2); }
const args = process.argv.slice(2);
const route = args[0] || "company-v2";
const live = args.includes("--live") ? args[args.indexOf("--live") + 1] : "";
const limit = args.includes("--limit") ? Number(args[args.indexOf("--limit") + 1]) : 0;
const show = args.includes("--show");

const rows = readFileSync(`${EVAL_DIR}/rows.jsonl`, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const facts = readFileSync(`${EVAL_DIR}/facts.jsonl`, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const norm = (s) => String(s).toLowerCase().replace(/&amp;/g, "&").replace(/[\s]+/g, " ").replace(/[.,]+(?=\s|$)/g, "").trim();
const has = (hay, needle) => norm(hay).includes(norm(needle));

async function ask(prompt) {
  if (live) {
    const u = `${live.replace(/\/$/, "")}/${route}?${new URLSearchParams({ question: prompt })}`;
    const r = await fetch(u, { headers: { "user-agent": "curl/8.5.0" } });
    return (await r.json());
  }
  return (await call(route, { question: prompt })).out;
}


// Longest common subsequence of words; the runs of `b` outside it are what the worse answer changed.
function wrongSpans(chosen, rejected) {
  const A = chosen.split(/\s+/), B = rejected.split(/\s+/);
  const key = (w) => w.toLowerCase().replace(/[.,;:]+$/, "");
  const L = Array.from({ length: A.length + 1 }, () => new Array(B.length + 1).fill(0));
  for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--) L[i][j] = key(A[i]) === key(B[j]) ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const keep = new Set();
  let i = 0, j = 0;
  while (i < A.length && j < B.length) {
    if (key(A[i]) === key(B[j])) { keep.add(j); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++;
  }
  const spans = [];
  let cur = [];
  for (let k = 0; k < B.length; k++) { if (keep.has(k)) { if (cur.length) spans.push(cur.join(" ")); cur = []; } else cur.push(B[k]); }
  if (cur.length) spans.push(cur.join(" "));
  return spans.map((x) => x.replace(/[.,;:()]+$/g, "").replace(/^[(]+/, "")).filter((x) => x.length > 2);
}

let pass = 0, n = 0, found = 0;
const fails = [];
const byKind = {};
const todo = rows.map((r, i) => [r, facts[i], i]).slice(0, limit || rows.length);
const pool = 6;
let next = 0;
async function worker() {
  while (next < todo.length) {
    const [r, f, i] = todo[next++];
    let out;
    try { out = await ask(r.prompt); } catch (e) { out = { reason: "ERROR " + e.message }; }
    const text = `${out.reason || ""} ${out.answer || ""}`;
    const miss = f.filter((x) => !has(text, x));
    // wrong values: the words of the worse answer that the better answer does not contain, found with a word-level diff
    const bad = wrongSpans(r.chosen, r.rejected);
    // A wrong value counts only when it appears outside the echoed input (the domain in the question) and outside the correct facts:
    // "Texas" inside TEXAS INSTRUMENTS or "IBM" inside ibm.com is not a wrong state or a wrong name.
    let probe = text;
    for (const d of r.prompt.match(/[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi) || []) probe = probe.split(new RegExp(d.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi")).join(" ");
    for (const x of f) probe = probe.split(new RegExp(String(x).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi")).join(" ");
    const wrong = bad.filter((x) => has(probe, x));
    const ok = out.found !== false && miss.length === 0 && wrong.length === 0;
    n++; if (out.found !== false) found++; if (ok) pass++;
    byKind[r.label_kind] = byKind[r.label_kind] || [0, 0]; byKind[r.label_kind][1]++; if (ok) byKind[r.label_kind][0]++;
    if (!ok) fails.push({ i, prompt: r.prompt.slice(0, 170), missing: miss, wrong, got: String(out.reason || "").slice(0, 200) });
  }
}
await Promise.all(Array.from({ length: pool }, worker));
fails.sort((a, b) => a.i - b.i);
console.log(`${live ? "LIVE " + live : "in-process"} route /${route}: ${pass}/${n} rows pass (${((100 * pass) / n).toFixed(1)}%), found=true on ${found}`);
if (show) for (const f of fails.slice(0, 40)) console.log(`FAIL row ${f.i}: missing=${JSON.stringify(f.missing)} wrong=${JSON.stringify(f.wrong)}\n   ${f.prompt}\n   -> ${f.got}`);
else console.log(`failing rows: ${fails.length} (run with --show to list them)`);
