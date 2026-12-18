// The shape and the decisions of an answer. Run: node --test test/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readIndex, buildSearch } from "../lib/index.mjs";
import { screen } from "../lib/answer.mjs";

const S = buildSearch(readIndex(new URL("../data/index.json.gz", import.meta.url).pathname));
const KEYS = ["answer", "brief", "label", "matched", "match_score", "confidence", "name", "matches", "lists"];

test("every answer carries the fields of the Intent and the verdict comes first", () => {
  for (const n of ["Mahan Air", "Toyota Motor Corporation", "Maria Garcia", "0x4200000000000000000000000000000000000006"]) {
    const r = screen(S, { name: n });
    for (const k of KEYS) assert.ok(k in r, `${k} missing for ${n}`);
    assert.equal(Object.keys(r)[0], "answer");
    assert.match(r.answer, /^(Listed\.|Possible match|No match|No confirmed match)/);
    assert.ok(r.brief.length <= 80);
    assert.ok(r.match_score >= 0 && r.match_score <= 1);
    assert.ok(Array.isArray(r.lists) && r.lists.length >= 1);
    assert.ok(JSON.stringify(r).length < 4000, "answer too long");
  }
});

test("a listed entity is BLOCK with its list, id and programs", () => {
  const r = screen(S, { name: "Mahan Air" });
  assert.equal(r.matched, true);
  assert.equal(r.label, "BLOCK");
  assert.ok(r.matches.some((m) => m.list === "OFAC SDN" && m.id === "12927"));
  assert.ok(r.matches[0].programs.length >= 1);
});

test("a clean company is CLEAR with all lists named", () => {
  const r = screen(S, { name: "Toyota Motor Corporation" });
  assert.equal(r.matched, false);
  assert.equal(r.label, "CLEAR");
  assert.equal(r.lists.length, S.lists.length);
});

test("a spelling variant and a Cyrillic name match", () => {
  assert.equal(screen(S, { name: "Alexandr Lukashenka" }).matched, true);
  assert.equal(screen(S, { name: "Владимир Путин" }).matched, true);
  assert.equal(screen(S, { name: "Сбербанк" }).matched, true);
});

test("a named list scopes the answer and the other lists are reported", () => {
  const r = screen(S, { name: "Aeroflot", question: "Is Aeroflot on the OFAC SDN list?" });
  assert.equal(r.lists.length, 1);
  assert.match(r.lists[0], /OFAC SDN/);
  if (!r.matched) assert.ok(r.also_listed && r.also_listed.length >= 1);
});

test("wallet address and IMO number are matched exactly", () => {
  const w = screen(S, { name: "TFwjPScaJRCbSWVAywE1S1WgaUgSnyYUbD" });
  assert.equal(w.matched, true);
  assert.equal(w.label, "BLOCK");
  assert.equal(screen(S, { name: "IMO 9562233" }).matched, true);
  assert.equal(screen(S, { name: "0xd1236a6a111879d9862f8374ba15344b6b233fbd" }).matched, false);
});

test("a name sentence is read and a different birth year turns a match into a review", () => {
  const r = screen(S, { name: "Is Sberbank on the EU consolidated list?" });
  assert.equal(r.name, "Sberbank");
  const d = screen(S, { name: "Vladimir Putin, DOB 1990" });
  assert.equal(d.label, "REVIEW");
  const ok = screen(S, { name: "Vladimir Putin, DOB 1952" });
  assert.equal(ok.matched, true);
});

test("a common name needs more than the name", () => {
  const r = screen(S, { name: "Mohammed Ali" });
  assert.notEqual(r.label, "BLOCK");
});

test("a partial overlap is reviewed but not a match", () => {
  const r = screen(S, { name: "Maria Garcia" });
  assert.equal(r.matched, false);
  assert.ok(r.possible_matches && r.possible_matches.length >= 1);
});

test("an empty or odd input does not throw", () => {
  for (const input of [{ name: "" }, { name: "   " }, { name: "a" }, { name: "x".repeat(400) }, { name: "!!!" }, { question: "hello" }]) {
    const r = screen(S, input);
    assert.ok(typeof r.answer === "string");
  }
});

test("a list this service does not carry is said, not ignored", () => {
  const r = screen(S, { name: "Acme Trading LLC", question: "Is Acme Trading LLC on the Australian DFAT sanctions list?" });
  assert.ok(r.not_checked && r.not_checked.length === 1);
  assert.match(r.answer, /Not among the lists checked: Australian DFAT list/);
  assert.equal(r.lists.length, S.lists.length);
});

test("a title before the name does not hide it", () => {
  for (const n of ["President Vladimir Putin", "Mr. Kim Jong Un", "General Qasem Soleimani", "Sheikh Hassan Nasrallah"]) assert.equal(screen(S, { name: n }).matched, true, n);
  assert.equal(screen(S, { name: "Dr. Jane Smithfield" }).matched, false);
});

test("initials, possessives, role suffixes and corporate synonyms", () => {
  assert.equal(screen(S, { name: "Vladimir Putin, President of Russia" }).matched, true);
  assert.equal(screen(S, { name: "Putin's" }).matched, false);
  assert.ok(screen(S, { name: "V.V. Putin" }).match_score > 0.6);
  assert.equal(screen(S, { name: "Mahan Airlines" }).matched, true);
});

test("transliteration variants of listed names, as other builders probe them in the public feed", () => {
  for (const n of ["Aymen al-Zawahri", "Ghassem Soleimani", "Сергей Шойгу", "Роман Абрамович", "Сбербанк России", "Sergei Narychkine", "Igor Chtchegolev", "Suleiman Kerimoff", "Ahmad Fuad Salim", "Alexei Mordachov", "Gennady Ziuganov", "Alisher Ousmanov", "Vneshtorgbank", "Russische Kommerzial Bank AG", "Rosatomport", "Organization of the Oppressed on Earth", "Students of the Engineer"]) {
    assert.equal(screen(S, { name: n }).matched, true, n);
  }
});

test("the answer says what to do next", () => {
  assert.match(screen(S, { name: "Mahan Air" }).answer, /Action: do not proceed/);
  assert.match(screen(S, { name: "Toyota Motor Corporation" }).answer, /Action: no sanctions-list hit/);
  assert.match(screen(S, { name: "Maria Garcia" }).answer, /Action: no confirmed hit/);
  assert.match(screen(S, { name: "Mohammed Ali" }).answer, /Action: hold the transaction/);
});
