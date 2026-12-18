import { readIndex, buildSearch } from "../lib/index.mjs";
import { matchNames, lookupIds } from "../lib/match.mjs";
const t0 = Date.now();
const raw = readIndex(new URL("../data/index.json.gz", import.meta.url).pathname);
const t1 = Date.now();
const S = buildSearch(raw);
const t2 = Date.now();
console.log(`load ${t1 - t0} ms, build ${t2 - t1} ms, variants ${S.vEntry.length}, vocab ${S.vocab.length}, mem ${(process.memoryUsage().rss / 1e6) | 0} MB`);
const qs = process.argv.slice(2);
for (const q of qs) {
  const t = process.hrtime.bigint();
  const r = matchNames(S, q, {});
  const ms = Number(process.hrtime.bigint() - t) / 1e6;
  console.log(`\n== ${q}   (${ms.toFixed(1)} ms)`);
  for (const c of r.slice(0, 6)) {
    const e = S.entries[c.entry];
    console.log(`  ${c.score.toFixed(3)} ${S.lists[e.l].code.padEnd(9)} ${e.t} ${e.n.slice(0, 44).padEnd(44)} via "${S.vDisp[c.variant].slice(0, 36)}" kind${c.kind} cq${c.covQ.toFixed(2)} cv${c.covV.toFixed(2)} ${c.note}`);
  }
}
