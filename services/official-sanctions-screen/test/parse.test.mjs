// Request parsing: the name to screen is found in bare names and in sentences. Run: node --test test/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readIndex, buildSearch } from "../lib/index.mjs";
import { parseRequest } from "../lib/parse.mjs";

const S = buildSearch(readIndex(new URL("../data/index.json.gz", import.meta.url).pathname));

// [input, expected entity, expected lists (array or null), expected years]
const CASES = [
  [{ name: "Mahan Air" }, "Mahan Air", null, []],
  [{ name: "Vladimir Putin" }, "Vladimir Putin", null, []],
  [{ name: "Coinbase Global, Inc." }, "Coinbase Global, Inc.", null, []],
  [{ name: "Kraken (Payward, Inc.)" }, "Kraken (Payward, Inc.)", null, []],
  [{ name: "BlackRock USD Institutional Digital Liquidity Fund Ltd." }, "BlackRock USD Institutional Digital Liquidity Fund Ltd.", null, []],
  [{ name: "PUTIN, Vladimir Vladimirovich" }, "PUTIN, Vladimir Vladimirovich", null, []],
  [{ name: "Ivan Petrov, DOB 1974, Cyprus" }, "Ivan Petrov", null, [1974]],
  [{ name: "Garantex Europe OU, Estonia" }, "Garantex Europe OU", null, []],
  [{ name: "Is Rosoboronexport on the OFAC SDN list?" }, "Rosoboronexport", ["OFAC_SDN"], []],
  [{ name: "Screen Bank Rossiya against OFAC and EU sanctions lists." }, "Bank Rossiya", ["OFAC_SDN", "OFAC_CONS", "EU"], []],
  [{ name: "Is 'Mahan Air' sanctioned?" }, "Mahan Air", null, []],
  [{ name: "Check if Wagner Group appears on any sanctions list." }, "Wagner Group", null, []],
  [{ name: "Does Viktor Bout appear on the OFAC SDN list?" }, "Viktor Bout", ["OFAC_SDN"], []],
  [{ name: "Run a sanctions screening on Hamas." }, "Hamas", null, []],
  [{ name: "Sanctions check for Lazarus Group" }, "Lazarus Group", null, []],
  [{ name: "Our customer is Alfa-Bank. Is this entity subject to US sanctions?" }, "Alfa-Bank", ["OFAC_SDN", "OFAC_CONS"], []],
  [{ name: "Verify whether Sergey Lavrov is on the EU sanctions list." }, "Sergey Lavrov", ["EU"], []],
  [{ name: "Is Evraz Plc under sanctions?" }, "Evraz Plc", null, []],
  [{ name: "Please screen Aeroflot against the UN, EU and UK consolidated sanctions lists" }, "Aeroflot", ["UN", "EU", "UK"], []],
  [{ name: "We are about to onboard Yevgeny Prigozhin, born 1961. Screen him." }, "Yevgeny Prigozhin", null, [1961]],
  [{ name: "A tanker charter counterparty is Sovcomflot. Is it on a sanctions list?" }, "Sovcomflot", null, []],
  [{ name: "Before paying a freight invoice, screen the carrier Mahan Air against the sanctions lists." }, "Mahan Air", null, []],
  [{ name: "Check whether the vessel named Petrel 8 is sanctioned." }, "Petrel 8", null, []],
  [{ name: "sanctions status of Sberbank" }, "Sberbank", null, []],
  [{ name: "Does 'Rosneft' appear in any consolidated sanctions list (OFAC, EU, UN)?" }, "Rosneft", ["OFAC_SDN", "OFAC_CONS", "EU", "UN"], []],
  [{ name: "Screen the following name against sanctions lists: Kim Jong Un" }, "Kim Jong Un", null, []],
  [{ name: "Is Tornado Cash sanctioned?" }, "Tornado Cash", null, []],
  [{ name: "Check if \"Nord Stream 2 AG\" is subject to sanctions." }, "Nord Stream 2 AG", null, []],
  [{ name: "Customer name: Acme Trading LLC. Country: UAE. Run an OFAC check." }, "Acme Trading LLC", ["OFAC_SDN", "OFAC_CONS"], []],
  [{ name: "Screen 'Ivan Petrov, DOB 1974, Cyprus' against the OFAC SDN and EU consolidated lists and report matches with confidence." }, "Ivan Petrov", ["OFAC_SDN", "EU"], [1974]],
  [{ name: "Is the entity 0xd1236a6a111879d9862f8374ba15344b6b233fbd on the OFAC SDN sanctions list?" }, "0xd1236a6a111879d9862f8374ba15344b6b233fbd", ["OFAC_SDN"], []],
  [{ name: "Screen Hezbollah" }, "Hezbollah", null, []],
  [{ name: "Is Banco Nacional de Cuba listed on the OFAC SDN list?" }, "Banco Nacional de Cuba", ["OFAC_SDN"], []],
  [{ name: "Mohammed bin Salman" }, "Mohammed bin Salman", null, []],
  [{ name: "mahan air" }, "mahan air", null, []],
  [{ name: "MAHAN AIR CO." }, "MAHAN AIR CO.", null, []],
  [{ name: "Dmitry Peskov", question: "Is Dmitry Peskov on the UK sanctions list?" }, "Dmitry Peskov", ["UK"], []],
  [{ question: "Is Dmitry Peskov on the UK sanctions list?" }, "Dmitry Peskov", ["UK"], []],
  [{ name: "Ahmed Hassan", dob: "12/05/1980", country: "Egypt" }, "Ahmed Hassan", null, [1980]],
  [{ name: "John Smith (b. 1971)" }, "John Smith", null, [1971]],
  [{ name: "Check IMO 9562233 for sanctions" }, "IMO 9562233", null, []],
  [{ name: "Mahan Air (Iran)" }, "Mahan Air", null, []],
  [{ name: "Garantex Europe OU (Estonia)" }, "Garantex Europe OU", null, []],
];

for (const [input, entity, lists, years] of CASES) {
  test(JSON.stringify(input).slice(0, 90), () => {
    const r = parseRequest(input, S);
    assert.equal(r.entity, entity);
    assert.deepEqual(r.lists ? [...r.lists].sort() : null, lists ? [...lists].sort() : null);
    assert.deepEqual([...r.years].sort(), years);
  });
}
