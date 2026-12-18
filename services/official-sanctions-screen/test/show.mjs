import { readIndex, buildSearch } from "../lib/index.mjs";
import { screen } from "../lib/answer.mjs";
const raw = readIndex(new URL("../data/index.json.gz", import.meta.url).pathname);
const S = buildSearch(raw);
for (const q of process.argv.slice(2)) {
  let input;
  try { input = JSON.parse(q); } catch { input = { name: q }; }
  const r = screen(S, input);
  console.log("\n### " + (typeof input.name === "string" ? input.name : JSON.stringify(input)).slice(0, 120));
  const s = JSON.stringify(r);
  if (process.env.BRIEF) console.log(`${r.label} matched=${r.matched} score=${r.match_score} conf=${r.confidence} | ${r.brief}\n${r.answer.slice(0, 420)}`);
  else console.log(JSON.stringify(r, null, 1).slice(0, 2600));
  console.log(`-- ${s.length} chars, ${r.ms} ms`);
}
