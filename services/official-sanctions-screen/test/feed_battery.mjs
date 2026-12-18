// Runs every distinct name that real callers sent to the sanctions Intent (public feed) and compares the matched flag with what the miners answered.
import { readFileSync } from "node:fs";
import { readIndex, buildSearch } from "../lib/index.mjs";
import { screen } from "../lib/answer.mjs";
const S = buildSearch(readIndex(new URL("../data/index.json.gz", import.meta.url).pathname));
const rows = readFileSync(process.argv[2], "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.routing?.intent === "SANCTIONS_SCREENING_MATCH_GENERAL");
const byName = new Map();
for (const r of rows) {
  const m = r.question.text.match(/\{"name":"(.*)"\}$/);
  const name = m ? m[1].replace(/\\"/g, '"') : null;
  if (!name) continue;
  const res = r.execution?.result || {};
  const flag = res.matched ?? res.is_match ?? (res.on_list !== undefined ? !!res.on_list : undefined);
  if (flag === undefined) continue;
  const e = byName.get(name) || { t: 0, f: 0, by: new Set() };
  flag ? e.t++ : e.f++;
  e.by.add(r.routing.miner_slug);
  byName.set(name, e);
}
let agree = 0, differ = [];
for (const [name, e] of byName) {
  const mine = screen(S, { name });
  const theirs = e.t >= e.f;
  if (mine.matched === theirs) agree++; else differ.push({ name, theirs: `${e.t}T/${e.f}F by ${[...e.by].slice(0, 3).join(",")}`, ours: `${mine.matched} ${mine.label} ${mine.match_score}`, brief: mine.brief });
}
console.log(`${byName.size} distinct names answered by other miners: same flag on ${agree}, different on ${differ.length}`);
for (const d of differ) console.log("  ", JSON.stringify(d));
