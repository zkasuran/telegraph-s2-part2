import { readFileSync } from "node:fs";
import { readIndex, buildSearch } from "../lib/index.mjs";
import { screen } from "../lib/answer.mjs";
const S = buildSearch(readIndex(new URL("../data/index.json.gz", import.meta.url).pathname));
const sample = JSON.parse(readFileSync("/tmp/weak_sample.json", "utf8"));
let t = 0, rv = 0, per = 0; const misses = [];
for (const [prim, alias] of sample) { const r = screen(S, { name: alias }); if (r.matched) t++; else misses.push([alias, prim, r.brief]); }
console.log(`weak aliases asked: ${sample.length}, matched ${t} (${(t / sample.length * 100).toFixed(1)} percent)`);
for (const m of misses.slice(0, 14)) console.log("  not matched:", JSON.stringify(m));
