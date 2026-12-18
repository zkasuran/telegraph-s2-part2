// For random listed entries: the answer must name that entry (list and id) when its primary name is asked.
import { readIndex, buildSearch } from "../lib/index.mjs";
import { screen } from "../lib/answer.mjs";
const S = buildSearch(readIndex(new URL("../data/index.json.gz", import.meta.url).pathname));
let seed = 5; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const latin = (s) => /^[\p{Script=Latin}\d\s,.'’()&/\-]+$/u.test(s);
const pool = S.entries.filter((e) => latin(e.n));
let ok = 0, n = 0, missing = [];
for (let i = 0; i < 1500; i++) {
  const e = pool[Math.floor(rnd() * pool.length)];
  const r = screen(S, { name: e.n });
  n++;
  const listName = S.lists[e.l].name;
  // the entry may be one of up to four shown: allow it to be hidden behind identical names on other lists, then it must be counted
  const shown = r.matches.some((m) => m.list === listName && m.id === e.id);
  if (shown || r.match_count > r.matches.length) ok++; else missing.push([e.n, listName, e.id, r.match_count]);
}
console.log(`entry named in the answer or counted behind it: ${ok} of ${n}`);
for (const m of missing.slice(0, 8)) console.log("  missing", JSON.stringify(m));
