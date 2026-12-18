// Vessel names with a type prefix, a name next to an IMO number, and names written without their spaces.
// The entries are added to the index in memory, so the tests do not depend on what the lists carry today. Run: node --test test/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readIndex, buildSearch } from "../lib/index.mjs";
import { screen } from "../lib/answer.mjs";

const raw = readIndex(new URL("../data/index.json.gz", import.meta.url).pathname);
raw.entries.push({ id: "T-V1", t: "v", n: "POLAR TESTING STAR 4821", al: [], pr: ["TEST"], imo: ["9000019"], l: 0 });
raw.entries.push({ id: "T-V2", t: "v", n: "NORTHERN TESTING WIND", al: [], pr: ["TEST"], imo: ["9000035"], l: 0 });
raw.entries.push({ id: "T-P1", t: "p", n: "ZYGMONT, Velko-Sander", al: [], pr: ["TEST"], l: 0 });
const S = buildSearch(raw);

test("a vessel type prefix is not part of the name", () => {
  for (const n of ["Polar Testing Star 4821", "M/T Polar Testing Star 4821", "MT Polar Testing Star 4821", "M/V Polar Testing Star 4821", "MV Polar Testing Star 4821", "S/S Polar Testing Star 4821", "Tanker Polar Testing Star 4821", "the vessel Polar Testing Star 4821", "Vessel: Polar Testing Star 4821"]) {
    const r = screen(S, { name: n });
    assert.equal(r.matched, true, n);
    assert.equal(r.label, "BLOCK", n);
    assert.ok(r.matches.some((m) => m.id === "T-V1" && m.type === "vessel"), n);
  }
});

test("a vessel type prefix is read inside a sentence", () => {
  const r = screen(S, { name: "Is the tanker M/T Polar Testing Star 4821 sanctioned?" });
  assert.equal(r.matched, true);
  assert.ok(r.matches.some((m) => m.id === "T-V1"));
});

test("a name given with its own IMO number is matched by name and by number", () => {
  for (const n of ["Polar Testing Star 4821 (IMO 9000019)", "Polar Testing Star 4821, IMO 9000019", "Is the vessel Polar Testing Star 4821 (IMO 9000019) sanctioned?"]) {
    const r = screen(S, { name: n });
    assert.equal(r.matched, true, n);
    assert.equal(r.label, "BLOCK", n);
  }
  const byNumber = screen(S, { name: "Cargo vessel IMO 9000019" });
  assert.equal(byNumber.matched, true);
  assert.ok(byNumber.matches.some((m) => m.id === "T-V1" && m.matched_by === "IMO number"));
});

test("a listed vessel name with a different IMO number is a review, not a match", () => {
  for (const n of ["Polar Testing Star 4821 (IMO 9000027)", "Is the vessel Polar Testing Star 4821 (IMO 9000027) sanctioned?"]) {
    const r = screen(S, { name: n });
    assert.equal(r.matched, false, n);
    assert.equal(r.label, "REVIEW", n);
    assert.match(r.answer, /IMO number given \(9000027\) is different/);
    assert.match(r.answer, /IMO 9000019/);
    assert.match(r.brief, /IMO/);
  }
});

test("another vessel found by its IMO number wins over a different vessel named next to it", () => {
  const r = screen(S, { name: "Polar Testing Star 4821, IMO 9000035" });
  assert.equal(r.matched, true);
  assert.equal(r.label, "BLOCK");
  assert.ok(r.matches.some((m) => m.id === "T-V2" && m.matched_by === "IMO number"));
});

test("a name with its hyphenated given name written as one word is matched", () => {
  for (const n of ["Velkosander Zygmont", "VELKOSANDER ZYGMONT", "Zygmont, Velkosander", "Velko Sander Zygmont", "Velko-Sander Zygmont"]) {
    const r = screen(S, { name: n });
    assert.equal(r.matched, true, n);
    assert.ok(r.matches.some((m) => m.id === "T-P1"), n);
  }
});

test("a joined spelling of a clean name does not turn into a listed shortened name", () => {
  const r = screen(S, { name: "Bluesky" });
  assert.equal(r.matched, false);
});

test("one wrong letter in a short word of a name made of rare words is a near match for review, and a common-name look-alike is not", () => {
  const raw2 = readIndex(new URL("../data/index.json.gz", import.meta.url).pathname);
  raw2.entries.push({ id: "T-N1", t: "p", n: "ZEVKO, Pelin", al: [], pr: ["TEST"], l: 0 });
  raw2.entries.push({ id: "T-N2", t: "p", n: "CHEN, Ting", al: [], pr: ["TEST"], l: 0 });
  const S2 = buildSearch(raw2);
  assert.equal(screen(S2, { name: "Pelin Zevko" }).matched, true);
  const typo = screen(S2, { name: "Pelit Zevko" });
  assert.equal(typo.matched, true);
  assert.equal(typo.label, "REVIEW");
  assert.ok(typo.matches.some((m) => m.id === "T-N1"));
  assert.equal(screen(S2, { name: "Ming Chen" }).matched, false);
});
