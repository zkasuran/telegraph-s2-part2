// The prepared copy of the search structures must give exactly the answers of the index built from scratch.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readIndex, buildSearch } from "../lib/index.mjs";
import { revive } from "../lib/prepared.mjs";
import { loadSearch } from "../lib/load.mjs";
import { screen } from "../lib/answer.mjs";

const dir = new URL("../data/", import.meta.url);
test("prepared and built search give identical answers", { skip: !existsSync(new URL("search.json.gz", dir).pathname) }, () => {
  const built = buildSearch(readIndex(new URL("index.json.gz", dir).pathname));
  const { S: prepared, via } = loadSearch(dir);
  assert.equal(via, "prepared");
  let seed = 3; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const names = ["Mahan Air", "Sberbank", "Toyota Motor Corporation", "Vladimir Putin", "Mohammed Ali", "Maria Garcia", "Владимир Путин", "Igor Chtchegolev", "President Putin", "V. Putin", "Garantex Europe OU", "TFwjPScaJRCbSWVAywE1S1WgaUgSnyYUbD", "IMO 9562233", "Adaeze Okonkwo Farms", "Wei Zhang", "Ahmed Hassan"];
  for (let i = 0; i < 600; i++) {
    const e = built.entries[Math.floor(rnd() * built.entries.length)];
    const pool = [e.n, ...(e.al || []).map((a) => a[0])];
    let n = pool[Math.floor(rnd() * pool.length)];
    if (rnd() < 0.3 && n.length > 8) n = n.slice(0, 4) + n.slice(5);
    names.push(n);
  }
  for (const n of names) {
    const a = screen(built, { name: n }), b = screen(prepared, { name: n });
    delete a.screened_at; delete b.screened_at;
    assert.deepEqual(b, a, n);
  }
});
