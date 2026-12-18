// Arabic-script names of listed entries, looked up with only the Latin names indexed: how many reach their entry through the consonants.
import { readIndex, buildSearch } from "../lib/index.mjs";
import { screen } from "../lib/answer.mjs";
const raw = readIndex(new URL("../data/index.json.gz", import.meta.url).pathname);
const AR = /[\u0600-\u06ff]/;
const tests = [];
for (const e of raw.entries) {
  if (AR.test(e.n) || !/[A-Za-z]/.test(e.n)) continue;
  for (const a of e.al || []) if (AR.test(a[0]) && !/[A-Za-z]/.test(a[0])) { tests.push({ id: e.id, l: e.l, name: a[0], latin: e.n }); break; }
}
// the index without Arabic-script names: the Latin names are all there is to find
for (const e of raw.entries) e.al = (e.al || []).filter((a) => !AR.test(a[0]));
const S = buildSearch(raw);
let seed = 99; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const sample = tests.length > 500 ? Array.from({ length: 500 }, () => tests[Math.floor(rnd() * tests.length)]) : tests;
let matched = 0, found = 0, nameHits = 0; const miss = [];
for (const t of sample) {
  const r = screen(S, { name: t.name });
  const ids = new Set([...(r.matches || []), ...(r.possible_matches || [])].map((m) => m.list + "|" + m.id));
  const key = S.lists[t.l].name + "|" + t.id;
  if (r.matched) matched++;
  if (ids.has(key)) found++;
  else if (miss.length < 14) miss.push([t.name, t.latin.slice(0, 36), r.brief.slice(0, 40)]);
}
console.log(`tested ${sample.length} Arabic-script names of listed entries with only the Latin names indexed: matched=true on ${matched}, the entry itself shown on ${found}`);
for (const m of miss) console.log("  miss:", JSON.stringify(m));
