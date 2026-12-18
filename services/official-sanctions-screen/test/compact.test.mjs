// The two answer shapes: the full answer (plain list names, dated lists beside them, the best fuzzy score also for a name that is not listed)
// and the compact one (the Intent's own fields and one sentence). The entries are added in memory. Run: node --test test/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readIndex, buildSearch } from "../lib/index.mjs";
import { screen, compact } from "../lib/answer.mjs";

const raw = readIndex(new URL("../data/index.json.gz", import.meta.url).pathname);
raw.entries.push({ id: "T-C1", t: "e", n: "ZORBAN ISLAMIC TRADING BANK", al: [], pr: ["TEST"], l: 0 });
raw.entries.push({ id: "T-C2", t: "e", n: "KELVARIN MARITIME FZE", al: [["KELVARIN SHIPPING", "s"]], pr: ["TEST-PROGRAM"], l: 0 });
const S = buildSearch(raw);

test("the lists are named plainly and their dates sit in lists_checked", () => {
  const r = screen(S, { name: "Kelvarin Maritime" });
  assert.ok(r.lists.length === S.lists.length);
  for (const l of r.lists) assert.doesNotMatch(l, /\d{4}/, l);
  assert.equal(r.lists_checked.length, S.lists.length);
  for (const l of r.lists_checked) assert.match(l, /\(\d{4}-\d{2}-\d{2}\)$/);
});

test("a name that is not listed still reports the closest score it has", () => {
  const r = screen(S, { name: "Zorban Holdings" });
  assert.equal(r.matched, false);
  assert.ok(r.match_score > 0.4 && r.match_score < 0.62, String(r.match_score));
  const clear = screen(S, { name: "Quillfeather Bakery" });
  assert.equal(clear.matched, false);
  assert.equal(clear.match_score, 0);
});

test("a plain name is shown as written", () => {
  assert.equal(screen(S, { name: "Kelvarin Maritime FZE." }).name, "Kelvarin Maritime FZE.");
  assert.equal(screen(S, { name: "  Kelvarin Maritime FZE  " }).name, "Kelvarin Maritime FZE");
});

test("the compact answer holds the Intent's fields and one sentence", () => {
  const hit = compact(screen(S, { name: "Kelvarin Maritime FZE" }));
  assert.deepEqual(Object.keys(hit).sort(), ["answer", "lists", "match_score", "matched", "matches", "name"]);
  assert.equal(hit.matched, true);
  assert.equal(typeof hit.matches[0], "string");
  assert.match(hit.matches[0], /^KELVARIN MARITIME FZE \(OFAC SDN; entity; TEST-PROGRAM; id T-C2\)$/);
  assert.match(hit.answer, /^Listed: /);
  const clear = compact(screen(S, { name: "Quillfeather Bakery" }));
  assert.equal(clear.matched, false);
  assert.deepEqual(clear.matches, []);
  assert.equal(clear.match_score, 0);
  assert.match(clear.answer, /^No match: "Quillfeather Bakery" is not on the OFAC SDN/);
  assert.ok(JSON.stringify(hit).length < 900 && JSON.stringify(clear).length < 600);
});

test("the compact answer keeps a near name as a note and not as a match", () => {
  const r = compact(screen(S, { name: "Hassan Nasr Allah" }));
  assert.equal(r.matched, false);
  assert.deepEqual(r.matches, []);
});
