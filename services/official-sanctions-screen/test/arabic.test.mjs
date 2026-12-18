// Names written in Arabic or Persian script. The entries are added to the index in memory, so the tests do not depend on what the lists carry today.
// Run: node --test test/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readIndex, buildSearch } from "../lib/index.mjs";
import { screen } from "../lib/answer.mjs";
import { roughToken, roughTokens, hasArabicScript } from "../lib/arabic.mjs";
import { fold } from "../lib/text.mjs";

const raw = readIndex(new URL("../data/index.json.gz", import.meta.url).pathname);
raw.entries.push({ id: "T-A1", t: "p", n: "NASRALLAH, Hamid Zaker", al: [], pr: ["TEST"], l: 0 });
raw.entries.push({ id: "T-A2", t: "p", n: "Farhad Soleimanzadeh", al: [["فرهاد سلیمانزاده", "o"]], pr: ["TEST"], l: 0 });
raw.entries.push({ id: "T-A3", t: "p", n: "KHOSHNAV, Behrouz Ardeshir", al: [], pr: ["TEST"], l: 0 });
const S = buildSearch(raw);

test("Arabic and Persian letters that are the same letter are folded together", () => {
  assert.equal(fold("سليماني"), fold("سلیمانی"));
  assert.equal(fold("كريم"), fold("کریم"));
  assert.equal(fold("ـــسلیمانی"), fold("سلیمانی"));
});

test("a word in Arabic script becomes a token with the consonant skeletons it can have", () => {
  assert.equal(hasArabicScript("قاسم"), true);
  assert.equal(hasArabicScript("Qasem"), false);
  const t = roughToken(fold("قاسم"));
  assert.ok(t.startsWith("~") && t.slice(1).split("|").includes("ksm"), t);
  assert.equal(roughToken("qasem"), null);
  assert.equal(roughTokens(["qasem", "smith"]), null);
  assert.ok(roughTokens([fold("قاسم"), fold("سليماني")]).info >= 7);
});

test("an Arabic-script name meets its Latin listing", () => {
  const r = screen(S, { name: "حامد نصر الله زاكر" });
  assert.equal(r.matched, true);
  assert.equal(r.label, "REVIEW");
  assert.ok(r.matches.some((m) => m.id === "T-A1"));
  assert.match(r.answer, /Arabic script/);
});

test("a Persian name with Arabic letters matches the listed Persian name exactly", () => {
  const r = screen(S, { name: "فرهاد سليمانزاده" });
  assert.equal(r.matched, true);
  assert.equal(r.label, "BLOCK");
  assert.ok(r.matches.some((m) => m.id === "T-A2"));
});

test("a Persian-letter spelling reaches the same entry", () => {
  const r = screen(S, { name: "بهروز اردشیر خوشناو" });
  assert.equal(r.matched, true);
  assert.ok(r.matches.some((m) => m.id === "T-A3"));
});

test("a short common Arabic name alone is not a match", () => {
  for (const n of ["عبد الله", "محمد", "بوتين"]) {
    const r = screen(S, { name: n });
    assert.equal(r.matched, false, n);
    assert.notEqual(r.label, "BLOCK", n);
  }
});

test("clean Arabic names stay clear", () => {
  for (const n of ["بنك الراجحي", "جامعة القاهرة", "سوق دبي المالي", "نجيب محفوظ"]) {
    const r = screen(S, { name: n });
    assert.equal(r.matched, false, n);
  }
});
