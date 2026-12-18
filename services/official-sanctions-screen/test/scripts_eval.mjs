// Names written in their original script (Arabic, Chinese, Korean, Hebrew, Cyrillic), taken from the lists and put back as queries: each must reach its own entry.
import { readIndex, buildSearch } from "../lib/index.mjs";
import { screen } from "../lib/answer.mjs";
const raw = readIndex(new URL("../data/index.json.gz", import.meta.url).pathname);
const S = buildSearch(raw);
const SCRIPTS = { arabic: /[\u0600-\u06ff]/, cjk: /[\u4e00-\u9fff]/, hangul: /[\uac00-\ud7af]/, hebrew: /[\u0590-\u05ff]/, cyrillic: /[\u0400-\u04ff]/ };
let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
for (const [sc, re] of Object.entries(SCRIPTS)) {
  const pool = [];
  raw.entries.forEach((e, i) => { for (const n of [e.n, ...(e.al || []).map((a) => a[0])]) if (re.test(n) && !/[A-Za-z]/.test(n)) pool.push([i, n]); });
  const N = Math.min(120, pool.length); let ok = 0, okEntry = 0; const bad = [];
  for (let k = 0; k < N; k++) {
    const [i, n] = pool[Math.floor(rnd() * pool.length)];
    const r = screen(S, { name: n });
    const hit = r.matched; const same = r.matches.some((m) => m.id === raw.entries[i].id);
    if (hit) ok++; if (same) okEntry++; else if (bad.length < 4) bad.push([n, r.brief]);
  }
  console.log(sc.padEnd(9), "pool", String(pool.length).padStart(5), "tested", N, "matched", ok, "right entry", okEntry, bad.length ? JSON.stringify(bad) : "");
}
