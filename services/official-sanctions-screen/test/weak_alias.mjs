// Weak a.k.a. names drawn from the lists: how many does the service count as matches (for review)?
import { readIndex, buildSearch } from "../lib/index.mjs";
import { screen } from "../lib/answer.mjs";
const S = buildSearch(readIndex(new URL("../data/index.json.gz", import.meta.url).pathname));
let seed = 9; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const weak = [];
for (const e of S.entries) for (const a of e.al || []) if (a[1] === "w" && /^[\x20-\x7e]+$/.test(a[0])) weak.push([e.n, a[0]]);
const sample = [];
while (sample.length < 300) sample.push(weak.splice(Math.floor(rnd() * weak.length), 1)[0]);
let t = 0; const misses = [];
for (const [prim, alias] of sample) { const r = screen(S, { name: alias }); if (r.matched) t++; else misses.push([alias, prim]); }
console.log(`weak aliases asked: ${sample.length}, matched ${t} (${(t / sample.length * 100).toFixed(1)} percent)`);
for (const m of misses.slice(0, 12)) console.log("  not matched:", JSON.stringify(m));
