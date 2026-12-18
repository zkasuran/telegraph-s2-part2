// B2B identity enrichment: fill out a partial business record (a domain, a brand, a ticker or a company name) with its registered identity.
// Facts come from public registries: the SEC EDGAR company record for US filers (legal name, federal EIN, state of incorporation,
// SIC industry, business address) and the GLEIF Global LEI Index for companies that do not file with the SEC. Wikidata maps a
// web domain to its company. The SEC and Wikidata parts are a snapshot read from lib/p2/data/identity.json.gz (built by
// tools/build_identity_data.py), so a request never has to call SEC.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { makeRoute, S, N } from "../engine.mjs";
import { normName, similarity, claimVals, wdLabels, extractCompany, detectCountry } from "./business.mjs";
import { isStbRequest, stbAnswer } from "./stb.mjs";
import { getJson, cached } from "./kit.mjs";

// GLEIF record by LEI: legal name, jurisdiction, status, registration number and the legal and headquarters addresses.
async function gleifByLei(lei) {
  const d = await cached(`gl-lei:${lei}`, 900e3, () => getJson(`https://api.gleif.org/api/v1/lei-records/${lei}`, { timeout: 11000, retries: 1 })).catch(() => null);
  const a = d?.data?.attributes; const e = a?.entity;
  if (!e?.legalName?.name) return null;
  const addr = (x) => (x ? [...(x.addressLines || []), x.city, x.postalCode, x.country].filter(Boolean).join(", ") : "");
  const rel = d.data.relationships || {};
  const hasParent = !!(rel["direct-parent"]?.links?.["relationship-record"] || rel["direct-parent"]?.links?.related);
  const altName = (e.otherNames || []).find((o) => o.type === "ALTERNATIVE_LANGUAGE_LEGAL_NAME" && /^en/i.test(o.language || ""))?.name || "";
  return { lei: a.lei, legal: e.legalName.name, altName, jurisdiction: e.jurisdiction || "", status: String(e.status || "").toUpperCase(), category: e.category || "", reg: e.registeredAs || "", legalAddress: addr(e.legalAddress), hqAddress: addr(e.headquartersAddress), hasParent };
}
// GLEIF's legalName filter matches on tokens: "Enel S.p.A." finds nothing while "Enel SpA" finds the parent, filed as "ENEL - SPA".
// Ask with the name as written, then with the dots of its legal form removed, then with the bare name, inside the country the request gives
// (and again without it). A candidate counts when its name minus the legal form equals the request's, so "ENEL ENERGIA S.P.A." is not "Enel".
const FORM_WORDS = new Set("spa srl sas sa nv bv ag gmbh kg ab as asa oy oyj llc lp ltd inc incorporated corp corporation co company plc limited se kk pte pty sarl".split(" "));
const FORM_PHRASES = [[/societ[a\u00e0]'?\s+per\s+azioni/gi, "spa"], [/aktiengesellschaft/gi, "ag"], [/gesellschaft\s+mit\s+beschr[a\u00e4]nkter\s+haftung/gi, "gmbh"], [/naamloze\s+vennootschap/gi, "nv"],
  [/soci[e\u00e9]t[e\u00e9]\s+anonyme/gi, "sa"], [/sociedad\s+an[o\u00f3]nima/gi, "sa"], [/public\s+limited\s+company/gi, "plc"], [/limited\s+liability\s+company/gi, "llc"]];
export function coreWords(n) {
  let t = String(n).normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase().replace(/&/g, " and ");
  for (const [re, w] of FORM_PHRASES) t = t.replace(re, ` ${w} `);
  t = t.replace(/(?<=\p{L})\.(?=\p{L})/gu, "").replace(/[^\p{L}\p{N} ]+/gu, " ");
  const out = [];
  for (const w of t.split(/\s+/).filter(Boolean)) {
    // a legal form spelled with spaces ("S A", "N V", "S P A") is one token; one lone letter stays a word of the name
    if (w.length === 1 && /\p{L}/u.test(w) && out.length && /^\p{L}$/u.test(out[out.length - 1].tail || "")) { out[out.length - 1].w += w; out[out.length - 1].tail = w; out[out.length - 1].n++; }
    else out.push({ w, tail: w.length === 1 ? w : "", n: 1 });
  }
  return out.map((x) => x.w).filter((w) => !FORM_WORDS.has(w));
}
async function gleifSearch(name, iso) {
  const u = `https://api.gleif.org/api/v1/lei-records?filter[entity.legalName]=${encodeURIComponent(name)}${iso ? `&filter[entity.legalAddress.country]=${iso}` : ""}&page[size]=50`;
  const d = await cached(`gl-name:${u}`, 900e3, () => getJson(u, { timeout: 11000, retries: 1 })).catch(() => null);
  return (d?.data || []).map((r) => ({
    lei: r.attributes.lei, name: r.attributes.entity?.legalName?.name || "", active: String(r.attributes.entity?.status).toUpperCase() === "ACTIVE",
    fund: r.attributes.entity?.category === "FUND", parent: !!r.relationships?.["direct-parent"]?.links?.["relationship-record"],
  }));
}
async function gleifByName(name, iso = "") {
  const want = coreWords(name).join(" ");
  if (!want) return "";   // a name that is only a legal form ("S.p.A.") has nothing to search for
  const asks = [...new Set([name, name.replace(/(?<=\p{L})\.(?=\p{L})/gu, "").replace(/\.$/, ""), want])].filter(Boolean);
  let near = "";
  // a country the request gives is kept: the parent of "Nestle S.A., Switzerland" is not a subsidiary of the same name in another country
  for (const where of [iso || ""]) for (const ask of asks) {
    const rows = await gleifSearch(ask, where);
    // exact: the same name once the legal form is dropped (the parent first, then an active one)
    const same = rows.filter((x) => want && coreWords(x.name).join(" ") === want && !x.fund);
    if (same.length) { same.sort((x, y) => y.active - x.active || x.parent - y.parent); return same[0].lei; }
    // near: kept as a fallback only, so a later query can still find the exact entity
    rows.sort((x, y) => similarity(y.name, name) - similarity(x.name, name) || y.active - x.active);
    if (!near && rows[0] && similarity(rows[0].name, name) >= 0.7) near = rows[0].lei;
  }
  return near;
}
import { fmtN } from "./kit.mjs";

const SECOND_LEVEL = new Set(["co", "com", "org", "net", "gov", "edu", "ac"]);
function registrable(host) {
  const p = host.split(".");
  return p.length >= 3 && SECOND_LEVEL.has(p[p.length - 2]) ? p.slice(-3).join(".") : p.slice(-2).join(".");
}
// The index entries for a domain: its own, or, when it has none, those of its subdomains (the registrable domain itself never overrides a direct entry).
function domainHits(S_, d) {
  const own = S_.dom[d];
  if (own?.length) return own;
  const out = [];
  for (const sub of S_.subs.get(registrable(d)) || []) out.push(...S_.dom[sub]);
  return out;
}

// ---------------- snapshot (read on the first request, never at import) ----------------
let SNAP = null;
function snap() {
  if (SNAP) return SNAP;
  const file = new URL("./data/identity.json.gz", import.meta.url);
  const d = JSON.parse(gunzipSync(readFileSync(file)).toString("utf8"));
  // record layout: [name, ein, stateCode, stateName, sic, sicName, street1, street2, city, bizState, zip, bizStateName, formerNames, tickers, entityType]
  const byName = new Map();
  for (const [cik, r] of Object.entries(d.sec)) {
    const key = normName(r[0]);
    if (key && !byName.has(key)) byName.set(key, cik);
    for (const fn of r[12] || []) { const k = normName(fn); if (k && !byName.has(k)) byName.set(k, cik); }
  }
  const byCore = new Map();
  for (const [cik, r] of Object.entries(d.sec)) for (const nm of [r[0], ...(r[12] || [])]) { const k = coreWords(cleanName(nm)).join(" "); if (k && !byCore.has(k)) byCore.set(k, cik); }
  const current = new Set(Object.values(d.tick).map(String));
  // 349 registrable domains exist in the Wikidata index only as a subdomain entry (corporate.exxonmobil.com): index those under the registrable domain
  const subs = new Map();
  for (const h of Object.keys(d.dom)) { const r = registrable(h); if (r !== h) subs.set(r, [...(subs.get(r) || []), h]); }
  const qidByCik = new Map(), leisByCik = new Map(), qidByLei = new Map();
  for (const hits of Object.values(d.dom)) for (const h of hits) {
    if (h[2] && !qidByCik.has(String(h[2]))) qidByCik.set(String(h[2]), h[0]);
    if (h[2]) leisByCik.set(String(h[2]), [...new Set([...(leisByCik.get(String(h[2])) || []), ...(h[3] || [])])]);
    for (const l of h[3] || []) if (!qidByLei.has(l)) qidByLei.set(l, h[0]);
  }
  // A foreign company filed through an ADR programme carries its depositary bank's New York address, one address for many unrelated filers.
  const depot = new Map();
  for (const r of Object.values(d.sec)) if (r[2] && !STATES[r[2]] && STATES[r[9]]) { const k = streetKey(r[6]); if (k) depot.set(k, (depot.get(k) || 0) + 1); }
  SNAP = { ...d, byName, byCore, current, subs, qidByCik, leisByCik, qidByLei, depot, built: d.built };
  return SNAP;
}

const STATES = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia",
  FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana",
  ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska",
  NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio",
  OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas",
  UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};
const streetKey = (x) => String(x || "").toUpperCase().replace(/\s+/g, " ").trim();
// A filer registered through a depositary receipt programme carries the depositary bank's New York address, not the company's. Two signs, both with a US business address:
// an ADR or ADS marker in the filer's name ("Adyen N.V./ADR", where SEC leaves the state of incorporation blank), or 8 or more foreign-incorporated filers at one street
// (measured: 120 Broadway 80, 60 Wall Street 20, 383 Madison Avenue 10; real offices sit at 1 to 6). An ADR filer whose SEC address is a foreign one keeps it.
const ADR_MARK = /(?:^|[\/ (,])(?:ADR|ADS)(?:[\/ ),.]|$)/i;
const isDepositary = (S_, r) => !!(STATES[r[9]] && (ADR_MARK.test(String(r[0])) || /\b(?:DEPOSITARY|ADR DEPT|ADR DEPARTMENT)\b/i.test(String(r[6])) || (r[2] && !STATES[r[2]] && (S_.depot.get(streetKey(r[6])) || 0) >= 8)));
const cleanName = (n) => String(n || "").trim().replace(/\s*\/[A-Za-z]{2,4}\/?$/, "");
const title = (s) => String(s || "").toLowerCase().replace(/(^|[\s.,'/(-])([a-z])/g, (_, a, b) => a + b.toUpperCase()).replace(/\b(Nw|Ne|Sw|Se|Po|Usa|Us)\b/g, (m) => m.toUpperCase());

function secFacts(cik, r) {
  const code = r[2];
  const foreign = !STATES[code];                    // SEC state codes of a US state are two letters in STATES; anything else is a foreign code or blank
  const jur = STATES[code] || (r[3] && r[3].length > 2 ? r[3] : "") || "";
  const street = [r[6], r[7]].filter(Boolean).map(title).join(", ");
  const city = title(r[8]);
  const bizState = r[9] || "";
  const country = r[11] && r[11].length > 2 ? r[11] : "";
  // a US address ends with "City, ST 12345"; a foreign one keeps SEC's own text and ends with the country name, not SEC's two-character code
  const usAddr = STATES[bizState];
  const zip = /^0+$/.test(String(r[10] || "")) ? "" : r[10];   // SEC writes 00000 when a foreign filer has no postcode
  const place = usAddr ? [city, [bizState, zip].filter(Boolean).join(" ")].filter(Boolean).join(", ")
    : [city, zip, country].filter(Boolean).join(", ").replace(new RegExp(`,\\s*${country}\\s*,\\s*${country}$`, "i"), `, ${country}`);
  const ein = r[1] && /^\d{9}$/.test(r[1]) ? `${r[1].slice(0, 2)}-${r[1].slice(2)}` : "";
  return {
    source: "sec", cik: String(cik).padStart(10, "0"), legal: cleanName(r[0]), ein, jurisdiction: jur, foreign, country, sic: r[4], industry: r[5],
    address: [street, place].filter(Boolean).join(", "), hq: place, former: (r[12] || []).map(cleanName).filter((x) => normName(x) !== normName(cleanName(r[0]))),
    tickers: r[13] || [], url: `https://data.sec.gov/submissions/CIK${String(cik).padStart(10, "0")}.json`,
  };
}

// ---------------- evidence in the request ----------------
// A request can carry its own evidence: a JSON block of register records (Norwegian BRREG extracts, for example) and a question that
// names one entity in them. The answer then comes from the record the request itself points at, matched by registration number first
// and by name second, because the block also holds a record for another company.
const NUM = /\b(\d{9})\b/g;
function evidenceBlock(text) {
  const m = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  if (!m) return null;
  try {
    const v = JSON.parse(m[1]);
    const recs = (Array.isArray(v) ? v : [v]).map((r) => ({ f: r.fields || r, url: r.source_url || "" })).filter((r) => r.f && typeof r.f === "object");
    return recs.length ? recs : null;
  } catch { return null; }
}
const lc = (s) => String(s ?? "").toLowerCase();
function pickRecord(recs, text) {
  const outside = String(text).replace(/```[\s\S]*?```/g, " ");
  const ids = [...outside.matchAll(NUM)].map((m) => m[1]);
  const idOf = (r) => String(r.f.organisasjonsnummer ?? r.f.organisation_number ?? r.f.registration_id ?? r.f.id ?? "");
  const byId = recs.filter((r) => ids.includes(idOf(r)));
  if (byId.length === 1) return byId[0];
  const nameOf = (r) => String(r.f.navn ?? r.f.name ?? r.f.company ?? r.f.legal_name ?? "");
  const named = recs.filter((r) => nameOf(r) && lc(outside).includes(lc(nameOf(r))));
  if (named.length === 1) return named[0];
  return null;
}
function fromEvidence(req) {
  const recs = evidenceBlock(req.text);
  if (!recs) return null;
  const r = pickRecord(recs, req.text);
  if (!r) return { direct: true, found: false, reason: "The supplied evidence holds no record for the entity the request names.", fields: {} };
  const f = r.f;
  const name = f.navn ?? f.name ?? f.company ?? f.legal_name;
  const id = f.organisasjonsnummer ?? f.organisation_number ?? f.registration_id ?? f.id;
  const emp = f.antallAnsatte ?? f.employee_count ?? f.employees;
  const nk = f.naeringskode1 || f.industry_code || null;
  const industry = nk && typeof nk === "object" ? [nk.kode, nk.beskrivelse].filter(Boolean).join(" ") : nk || f.industry || "";
  const date = /\b(20\d{2}-\d{2}-\d{2})\b/.exec(String(req.text).replace(/```[\s\S]*?```/g, " "))?.[1] || "";
  const lines = [`company: ${name}`, id ? `organisation_number: ${id}` : "", emp !== undefined ? `employee_count: ${emp}` : "", emp !== undefined ? "employee_count_unit: employees" : "", industry ? `industry: ${industry}` : "", date ? `evidence_date_utc: ${date}` : ""].filter(Boolean);
  const reason = lines.join("\n") + (r.url ? `\nSource: ${r.url}` : "");
  return { direct: true, reason, fields: { company: String(name), legal_name: String(name), headquarters: undefined }, sources: r.url ? [r.url] : [], confidence: 0.95, extra: { organisation_number: id !== undefined ? String(id) : undefined, employee_count: emp !== undefined ? Number(emp) : undefined, industry: industry || undefined } };
}

// A company name written in plain text ("Enrich Equinor ASA: ...", "Fill in the legal entity for Equinor ASA"). The verb is never part of the name.
const VERB = "(?:enrich|profile|identify|resolve|look\\s*up|lookup|find|check|verify|complete|fill\\s+(?:in|out)|append|populate|match|research)";
const NAME = "([A-Z0-9][\\w&.'\\-]*(?:\\s+(?:(?:and|of|de|van|von|der|den|du|la|le|et|&)\\s+)?[A-Z0-9][\\w&.'\\-]*){0,6})";
function nameFromText(text) {
  const t = String(text).replace(/```[\s\S]*?```/g, " ");
  const quoted = /["\u201c]([^"\u201d]{2,80})["\u201d]/.exec(t)?.[1];
  if (quoted) return quoted.trim();
  const vm = new RegExp(`\\b${VERB}\\s+(?:the\\s+)?(?:(?:company|business|account|firm)\\s+)?`, "i").exec(t);
  if (vm) { const c = new RegExp(`^${NAME}`).exec(t.slice(vm.index + vm[0].length)); if (c) return c[1].replace(/[\s.,]+$/, ""); }
  const f = new RegExp(`\\b(?:for|of|about|on)\\s+(?:the\\s+)?${NAME}`).exec(t);
  return f ? f[1].replace(/[\s.,]+$/, "") : "";
}

// ---------------- reading the request ----------------
const DOMAIN = /\b((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:com|org|net|io|co|ai|app|dev|xyz|us|uk|de|fr|eu|no|fi|se|nl|ch|jp|cn|in|ca|au|edu|gov|biz|info|tv|me|ly|so|sh))\b/gi;
const NOT_DOMAIN = /^(?:e\.g|i\.e|etc|u\.s|inc|corp|co\.uk)$/i;
function readInput(input) {
  const text = String(input.text || "");
  const p = input.params || {};
  // "industry=blank", "legal name=unknown" and "employees=blank" describe what the record lacks. They are not requests.
  const asked = text.replace(/\b[\w ]{2,24}\s*=\s*(?:blank|unknown|empty|none|n\/a)\b/gi, " ");
  const ask = {
    legal: /\b(legal\s+(?:entity|name)|registered\s+legal\s+name|official\s+(?:company\s+)?name|company\s+name|legal\s+root|canonical\s+identity)\b/i.test(asked),
    ein: /\b(EIN|tax\s*ID|employer\s+identification|federal\s+tax)\b/i.test(asked),
    juris: /\b(incorporat\w*|jurisdiction|state\s+of\s+incorporation|domicile)\b/i.test(asked),
    industry: /\b(industry|SIC|line\s+of\s+business|sector)\b/i.test(asked),
    hq: /\b(headquarters?|HQ|business\s+address|registered\s+(?:business\s+)?address|principal\s+business\s+address|address)\b/i.test(asked),
    headcount: /\b(headcount|employees?|employee\s+count|workforce|staff\s+size)\b/i.test(asked),
    founded: /\b(founded|founding\s+year|year\s+(?:of\s+)?(?:founding|incorporation|establishment)|inception)\b/i.test(asked),
    ceo: /\b(CEO|chief\s+executive|executives?)\b/i.test(asked),
    lei: /\b(LEI|legal\s+entity\s+identifier)\b/i.test(asked),
    status: /\b(entity\s+status|registration\s+status|still\s+active)\b/i.test(asked),
    cik: /\bCIK\b/i.test(asked),
  };
  const registry = ask.legal || ask.ein || ask.juris || ask.industry || ask.hq;
  const extra = ask.headcount || ask.ceo || ask.lei || ask.status || ask.founded;
  if (!registry && !extra) Object.assign(ask, { legal: true, ein: true, juris: true, industry: true, hq: true });
  else if (!registry && extra) ask.legal = true;  // the company's own name is the subject of any enrichment
  const doms = [...new Set([...String(p.company || "").matchAll(DOMAIN), ...text.matchAll(DOMAIN)].map((m) => m[1].toLowerCase().replace(/^www\./, "")))].filter((d) => !NOT_DOMAIN.test(d));
  const ticker = /\(\s*ticker\s+([A-Z.\-]{1,6})\s*\)/i.exec(text)?.[1] || /\bticker[:\s]+([A-Z]{1,5})\b/.exec(text)?.[1] || "";
  const brand = /\bthe\s+brand\s+([A-Z][\w&.'\- ]{1,40}?)(?:\s*\(|[,.:;]|\s+but\b|\s+and\b)/.exec(text)?.[1]?.trim() || "";
  let named = p.company && !DOMAIN.test(String(p.company)) ? String(p.company).trim() : "";
  DOMAIN.lastIndex = 0;
  if (!doms.length && !ticker && !brand && !named) named = nameFromText(text) || String(extractCompany(text, p) || "").replace(new RegExp(`^${VERB}\\s+`, "i"), "");
  return { ask, doms, ticker: ticker.toUpperCase(), brand, named, text };
}

// "Enel S.p.A., Italy" and "Vendor GmbH (Austria)": a country the request gives narrows the registry search and is not part of the name.
function nameAndCountry(named, text) {
  const m = /^(.*\S)\s*(?:,|\()\s*([A-Za-z][A-Za-z .'-]{2,30}?)\s*\)?$/.exec(named || "");
  if (m && detectCountry(m[2])) return { name: m[1].trim(), iso: detectCountry(m[2]) };
  const n = named ? String(text).indexOf(named) : -1;
  if (n >= 0) {
    const after = /^\s*\(\s*([A-Za-z][A-Za-z .'-]{2,30}?)\s*\)/.exec(String(text).slice(n + named.length));
    if (after && detectCountry(after[1])) return { name: named, iso: detectCountry(after[1]) };
  }
  return { name: named || "", iso: "" };
}

// ---------------- resolving the company ----------------
// A filer that no longer appears in the SEC ticker file was merged, renamed or reorganised. Look for a current filer that carries the same
// name stem, or the same ticker, as the old record.
function successor(domain, stale) {
  const S_ = snap();
  if (!S_.opByWords) {
    S_.opByWords = new Map();
    for (const cik of S_.current) {
      const r = S_.sec[cik];
      if (!r || !(r[13] || []).length || r[14] !== "operating") continue;
      const k = keyWords(r[0]);
      if (k) S_.opByWords.set(k, [...(S_.opByWords.get(k) || []), cik]);
    }
  }
  // The old record's distinctive words must equal exactly one current operating filer's, and that filer must trade under a ticker.
  // Measured over the 1,838 domains whose Wikidata CIK is no longer in the ticker file: 51 matches, none known wrong
  // (a name that also carries "group" or "financial" is a different company: Prudential plc is not Prudential Financial, Triumph Group is not Triumph Financial).
  const hits = [...new Set(stale.map((c) => {
    const k = keyWords(S_.sec[c.cik][0]);
    const m = k && S_.opByWords.get(k);
    return m && m.length === 1 && m[0] !== c.cik ? m[0] : null;
  }).filter(Boolean))];
  if (hits.length === 1) return { cik: hits[0], how: "successor", ref: domain };
  // Second form, for a company whose name changed in spacing (EXXON MOBIL CORP -> ExxonMobil Holdings Corp): the words joined without spaces are equal.
  if (!S_.opJoined) {
    S_.opJoined = new Map();
    for (const [k, v] of S_.opByWords) S_.opJoined.set(k.replace(/ /g, ""), [...(S_.opJoined.get(k.replace(/ /g, "")) || []), ...v]);
  }
  const joined = [...new Set(stale.map((c) => {
    const k = keyWords(S_.sec[c.cik][0]).replace(/ /g, "");
    const m = k && S_.opJoined.get(k);
    return m && m.length === 1 && m[0] !== c.cik ? m[0] : null;
  }).filter(Boolean))];
  return joined.length === 1 ? { cik: joined[0], how: "successor", ref: domain } : null;
}
const KEY_DROP = /\b(inc|incorporated|corp|corporation|co|company|ltd|limited|plc|sa|ag|nv|se|asa|ab|oyj|llc|lp|holdings?|adr|ads|the|finance)\b/g;
const keyWords = (n) => cleanName(n).toLowerCase().replace(/&/g, " and ").replace(KEY_DROP, " ").replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(Boolean).join(" ");
// Does the legal name carry the domain's own name as a whole word of the name (siemens.com -> Siemens Aktiengesellschaft, bmw.com -> Bayerische Motoren Werke does not)?
const sameName = (legal, domain) => {
  const stem = domain.split(".")[0].replace(/[^a-z0-9]/g, "");
  const words = normName(legal).split(" ");
  return normName(legal).replace(/ /g, "") === stem || (words[0] === stem && words.length <= 3);
};
// The group's own SEC filer under the domain's name (toyota.com -> TOYOTA MOTOR CORP). The distinctive words of a current filer's name must be the
// domain's name alone, or the name plus "motor": that keeps Toyota Motor Corp and refuses Toyota Tsusho, Siemens Energy and Siemens Healthineers, which are
// other listed companies. Measured on 14 known groups: 6 correct picks, 6 correct abstentions, 0 wrong.
const LEGAL = /\b(inc|incorporated|corp|corporation|co|company|ltd|limited|plc|sa|ag|nv|se|asa|ab|oyj|llc|lp|group|holdings?|adr|ads|the)\b/g;
const nameWords = (n) => cleanName(n).toLowerCase().replace(/&/g, " and ").replace(LEGAL, " ").replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(Boolean);
function groupFiler(domain) {
  const S_ = snap();
  const stem = domain.split(".")[0].replace(/[^a-z0-9]/g, "");
  if (stem.length < 2) return null;
  const ok = [...S_.current].filter((cik) => {
    const r = S_.sec[cik];
    if (!r || !(r[13] || []).length) return false;
    const w = nameWords(r[0]);
    return w[0] === stem && w.slice(1).every((x) => x === "motor" || x === "motors");
  });
  return ok.length === 1 ? { cik: ok[0], how: "group", ref: domain } : null;
}
// A domain can belong to several Wikidata items (a company and the subsidiary it absorbed). Prefer the filer whose name or ticker is the domain's own name.
function bestForDomain(cands, domain) {
  const S_ = snap();
  const stem = domain.split(".")[0].replace(/[^a-z0-9]/g, "");
  const score = (c) => {
    const r = S_.sec[c.cik];
    const nm = normName(cleanName(r[0])).replace(/ /g, "");
    const tick = (r[13] || []).some((t) => t.toLowerCase() === stem);
    return (nm.includes(stem) || stem.includes(nm) ? 3 : 0) + (tick ? 2 : 0) + similarity(cleanName(r[0]), stem) + ((r[13] || []).length ? 0.5 : 0);
  };
  return [...cands].sort((x, y) => score(y) - score(x))[0];
}
function resolve(req) {
  const S_ = snap();
  const tried = [];
  const byCik = (cik, how, ref) => (S_.sec[String(Number(cik))] ? { cik: String(Number(cik)), how, ref } : null);
  for (const d of req.doms) {
    const hits = domainHits(S_, d);
    // prefer a Wikidata item that names its CIK and whose SEC record we hold, then one whose LEI we can ask GLEIF about
    const withCik = hits.map((h) => h[2] && byCik(h[2], "domain", d)).filter(Boolean);
    const liveOnes = withCik.filter((c) => S_.current.has(c.cik));
    if (liveOnes.length) return liveOnes.length === 1 ? liveOnes[0] : bestForDomain(liveOnes, d);
    // every CIK Wikidata gives is a superseded registrant: look for a current filer under the domain's own name or ticker first (exxonmobil.com -> ExxonMobil Holdings)
    const succ = successor(d, withCik);
    if (succ) return succ;
    if (withCik.length) return { ...(withCik.length === 1 ? withCik[0] : bestForDomain(withCik, d)), superseded: true };
    // the Wikidata item that is the company itself: the one named like the domain, else the one with the most LEIs (a group lists its own LEIs, a subsidiary one)
    const stem0 = d.split(".")[0].replace(/[^a-z0-9]/g, "");
    const withLei = hits.filter((h) => h[3]?.length).sort((x, y) => (normName(y[1]).replace(/ /g, "") === stem0) - (normName(x[1]).replace(/ /g, "") === stem0) || y[3].length - x[3].length);
    if (withLei[0]) tried.push({ leis: withLei[0][3], label: withLei[0][1], domain: d });
    // the domain's own name against SEC names and tickers: visa.com -> VISA INC., exxonmobil.com -> EXXON MOBIL CORP
    const stem = d.split(".")[0];
    const t = S_.tick[stem.toUpperCase()];
    const nameKey = [...S_.byName.keys()].find((k) => k.replace(/ /g, "") === stem.replace(/[^a-z0-9]/g, ""));
    const viaTicker = t && byCik(t, "ticker", d);
    const viaName = nameKey && byCik(S_.byName.get(nameKey), "name", d);
    if (viaName) return viaName;
    if (viaTicker && hits.length === 0) return viaTicker;
    if (hits[0]?.[1]) {
      const key = normName(hits[0][1]);
      const cik = S_.byName.get(key);
      if (cik && byCik(cik, "name", d)) return byCik(cik, "name", d);
    }
  }
  if (req.ticker && S_.tick[req.ticker]) return byCik(S_.tick[req.ticker], "ticker", req.ticker);
  for (const nm of [req.brand, req.named].filter(Boolean)) {
    // the loose name first (as before), then the exact name minus its legal form and its country: "TotalEnergies SE, France" is a filer, "Heineken N.V." is not "Heineken Holding"
    const cik = S_.byName.get(normName(nm)) || S_.byCore.get(coreWords(nameAndCountry(nm, req.text).name).join(" "));
    if (cik) return byCik(cik, "name", nm);
    // a brand that is a word of exactly one filer's name (Meta -> META PLATFORMS) is not safe to guess: only exact names and tickers resolve
  }
  return tried.length ? { lei: tried[0] } : null;
}

// Optional facts (headcount, chief executive, LEI) must never cost the answer: each gets a time budget and is dropped when it misses it.
const within = (promise, ms, fallback) => Promise.race([Promise.resolve(promise).catch(() => fallback), new Promise((r) => setTimeout(() => r(fallback), ms))]);
const ASKED_MS = 6000, QUIET_MS = 2500;   // a fact the request asked for may take longer than one read only for a structured field

// ---------------- extras: headcount and chief executive from Wikidata, LEI and status from GLEIF ----------------
const WDAPI = "https://www.wikidata.org/w/api.php";
async function wikidataExtras(qid, req) {
  const want = { ...req.ask, headcount: true };   // employee_count is a scored field of the intent: read it for every answer, state it in the sentence only when asked
  if (!qid) return {};
  try {
    const u = `${WDAPI}?action=wbgetentities&ids=${qid}&props=claims&format=json&origin=*`;
    const d = await cached(`wdx:${u}`, 900e3, () => getJson(u, { timeout: 7000, retries: 1 }));
    const c = d.entities?.[qid]?.claims || {};
    const out = {};
    if (want.headcount) {
      const emp = claimVals(c, "P1128").sort((a, b) => String(b.when || "").localeCompare(String(a.when || "")))[0];
      if (emp && isFinite(Number(emp.v.amount))) { out.employees = Number(emp.v.amount); out.empYear = emp.when ? emp.when.slice(1, 5) : ""; }
    }
    if (want.founded) { const y = claimVals(c, "P571")[0]?.v?.time?.slice(1, 5); if (y && /^\d{4}$/.test(y)) out.founded = y; }
    if (want.ceo) {
      const cur = (c.P169 || []).filter((x) => x.rank !== "deprecated" && x.mainsnak?.datavalue && !x.qualifiers?.P582);
      const id = cur[0]?.mainsnak?.datavalue?.value?.id;
      if (id) { const name = (await wdLabels([id]))[id]; if (name && !/^Q\d+$/.test(name)) out.ceo = name; }
    }
    return out;
  } catch { return {}; }
}
async function leiForFiler(S_, cik, legal) {
  for (const l of (S_.leisByCik.get(String(Number(cik))) || []).slice(0, 3)) {
    const g = await gleifByLei(l);
    if (g && g.status === "ACTIVE" && similarity(g.legal, legal) >= 0.5) return g;
  }
  return null;
}
const extraLines = (a, ex, lei) => [  // a is the request's own ask: nothing is stated that was not asked for
  a.headcount ? (ex.employees !== undefined ? `It has ${fmtN(ex.employees)} employees${ex.empYear ? ` (as of ${ex.empYear})` : ""} according to Wikidata.` : "Wikidata lists no employee count for it.") : "",
  a.founded ? (ex.founded ? `It was founded in ${ex.founded} according to Wikidata.` : "Wikidata lists no founding year for it.") : "",
  a.ceo ? (ex.ceo ? `Its chief executive officer is ${ex.ceo} according to Wikidata.` : "Wikidata lists no current chief executive for it.") : "",
  a.lei ? (lei ? `Its LEI is ${lei.lei}.` : "No active LEI record in the GLEIF index matches it.") : "",
  a.status && lei ? `Its entity status in the GLEIF index is ${lei.status.toLowerCase()}.` : "",
].filter(Boolean);

// The Wikidata item of the company behind a depositary filer: it carries the domain's own name as its website host and holds a headcount, an LEI or a headquarters.
async function wikidataCompany(stem, secName) {
  const q = coreWords(cleanName(secName)).join(" ");
  if (!q || !stem) return null;
  const s1 = `${WDAPI}?action=wbsearchentities&search=${encodeURIComponent(q)}&language=en&type=item&limit=5&format=json&origin=*`;
  const sd = await cached(`wds:${s1}`, 900e3, () => getJson(s1, { timeout: 7000, retries: 1 }));
  const ids = (sd.search || []).map((x) => x.id).slice(0, 5);
  if (!ids.length) return null;
  const s2 = `${WDAPI}?action=wbgetentities&ids=${ids.join("|")}&props=claims|labels&languages=en&format=json&origin=*`;
  const ed = await cached(`wde:${s2}`, 900e3, () => getJson(s2, { timeout: 8000, retries: 1 }));
  for (const id of ids) {
    const e = ed.entities?.[id], c = e?.claims;
    if (!c) continue;
    const sites = claimVals(c, "P856").map((x) => registrable(host(x.v)).split(".")[0]);
    const rich = claimVals(c, "P1128").length || claimVals(c, "P1278").length || claimVals(c, "P159").length;
    if (sites.includes(stem) && rich) return { qid: id, label: e.labels?.en?.value || "", claims: c };
  }
  return null;
}
const host = (u) => String(u || "").toLowerCase().replace(/^[a-z]+:\/\//, "").split("/")[0].replace(/^www\./, "");
async function depositaryAnswer(S_, cik, f, req, ref, confidence) {
  const stem = (req.doms[0] ? req.doms[0].split(".")[0] : coreWords(f.legal).join("")).replace(/[^a-z0-9]/g, "");
  const wd = await within(wikidataCompany(stem, f.legal), 8000, null);
  if (!wd) return null;
  const a = req.ask, c = wd.claims;
  const lei = String(claimVals(c, "P1278")[0]?.v || "");
  const hqId = claimVals(c, "P159")[0]?.v?.id, ctryId = claimVals(c, "P17")[0]?.v?.id;
  const [g, ex, lab] = await Promise.all([
    lei ? within(gleifByLei(lei), 7000, null) : null,
    within(wikidataExtras(wd.qid, req), ASKED_MS, {}),
    within(wdLabels([hqId, ctryId]), 5000, {}),
  ]);
  const place = [lab[hqId], lab[ctryId]].filter((x) => x && !/^Q\d+$/.test(x)).join(", ");
  const legal = (g && (/[^\u0000-\u024f]/.test(g.legal) && g.altName ? g.altName : g.legal)) || wd.label || f.legal;
  const parts = [`${legal} is the legal entity behind ${ref}${lei ? ` (LEI ${lei})` : ""}.`, `Its SEC filing (CIK ${f.cik}) is a US depositary receipt registration, so SEC holds no headquarters of the company.`];
  if (a.juris && g) parts.push(`It is registered in ${g.jurisdiction}${g.reg ? ` with registration number ${g.reg}` : ""}. Its status is ${g.status.toLowerCase()}.`);
  if (a.hq) parts.push(place || g ? `Its headquarters is ${place ? `in ${place} according to Wikidata` : "at the registered address"}${g ? `, and its registered address in the GLEIF index is ${g.hqAddress || g.legalAddress}` : ""}.` : "No verified headquarters address is available.");
  parts.push(...extraLines({ ...a, lei: false }, ex, null));
  parts.push(`Source: ${g ? "GLEIF Global LEI Index, " : ""}Wikidata, SEC EDGAR ${f.url}.`);
  return { direct: true, reason: parts.join(" "), fields: { company: legal, legal_name: legal, jurisdiction: g?.jurisdiction || undefined, headquarters: place || undefined, cik: f.cik, lei: lei || undefined, employee_count: ex.employees, ceo: ex.ceo, founded: ex.founded, domain: req.doms[0] }, sources: [f.url, ...(g ? [`https://api.gleif.org/api/v1/lei-records/${g.lei}`] : [])], confidence: Math.min(confidence, 0.85) };
}

async function secAnswer(cik, req, ref, confidence) {
  const S_ = snap();
  const f = secFacts(cik, S_.sec[cik]);
  const dep = isDepositary(S_, S_.sec[cik]);
  if (dep) { const alt = await depositaryAnswer(S_, cik, f, req, ref, confidence); if (alt) return alt; }
  const a = req.ask;
  const askedExtra = a.headcount || a.ceo || a.founded;
  const [ex, lei] = await Promise.all([
    within(wikidataExtras(S_.qidByCik.get(String(Number(cik))), req), askedExtra ? ASKED_MS : QUIET_MS, {}),
    a.lei || a.status ? within(leiForFiler(S_, cik, f.legal), ASKED_MS, null) : null,
  ]);
  // the headcount the structured field carries was read for every answer: the sentence mentions it only when the request asked
  const parts = [`${f.legal} is the legal entity behind ${ref} (SEC CIK ${f.cik}).`];
  if (a.ein) parts.push(f.ein ? `Its federal EIN is ${f.ein}.` : "SEC holds no federal EIN for this filer.");
  if (a.juris) parts.push(f.jurisdiction ? `It is incorporated in ${f.jurisdiction}.` : f.country ? `SEC records no state of incorporation for this filer, which is based in ${f.country}.` : "SEC records no state of incorporation for this filer.");
  if (a.industry) parts.push(f.industry ? `Its industry is ${f.industry} (SIC ${f.sic}).` : "SEC assigns this filer no SIC industry.");
  if (a.hq) parts.push(dep ? `SEC lists only the address of a US depositary bank for this filer (${f.address}), so it gives no verified headquarters.` : `Its headquarters is at ${f.address}.`);
  parts.push(...extraLines(a, ex, lei));
  const usedWd = (a.headcount && ex.employees !== undefined) || (a.ceo && ex.ceo) || (a.founded && ex.founded);
  parts.push(`Source: SEC EDGAR ${f.url}${usedWd ? ", Wikidata" : ""}${lei && (a.lei || a.status) ? ", GLEIF Global LEI Index" : ""}.`);
  return { direct: true, reason: parts.join(" "), fields: { company: f.legal, legal_name: f.legal, ein: f.ein || undefined, jurisdiction: f.jurisdiction || undefined, industry: f.industry || undefined, sic: f.sic || undefined, headquarters: dep ? undefined : f.address, cik: f.cik, lei: lei?.lei, employee_count: ex.employees, ceo: ex.ceo, founded: ex.founded, domain: req.doms[0] }, sources: [f.url], confidence };
}

async function gleifAnswer(g, req, ref) {
  const S_ = snap();
  const a = req.ask;
  const ex = await within(wikidataExtras(S_.qidByLei.get(g.lei), req), a.headcount || a.ceo || a.founded ? ASKED_MS : QUIET_MS, {});
  const legal = /[^\u0000-\u024f]/.test(g.legal) && g.altName ? g.altName : g.legal;
  const parts = [`${legal} is the legal entity behind ${ref} (LEI ${g.lei}).`];
  if (a.juris) parts.push(`It is registered in ${g.jurisdiction}${g.reg ? ` with registration number ${g.reg}` : ""}. Its status is ${g.status.toLowerCase()}.`);
  if (a.status && !a.juris) parts.push(`Its entity status in the GLEIF index is ${g.status.toLowerCase()}.`);
  if (a.hq) parts.push(`Its registered address is ${g.legalAddress}${g.hqAddress && g.hqAddress !== g.legalAddress ? ` and its headquarters is at ${g.hqAddress}` : ""}.`);
  if (a.ein) parts.push("A federal tax ID applies to US registrants only: this entity is not a US SEC filer.");
  parts.push(...extraLines({ ...a, lei: false }, ex, null));
  // "say plainly which fields no public registry supplies": the GLEIF record is a legal-entity record and holds no firmographics
  if (/\bsay\s+(?:so|plainly)\b|instead of guessing|no public registry|cannot be verified/i.test(req.text)) parts.push("The GLEIF record holds no employee count, revenue or industry classification for it.");
  const usedWd = (a.headcount && ex.employees !== undefined) || (a.ceo && ex.ceo) || (a.founded && ex.founded);
  parts.push(`Source: GLEIF Global LEI Index, api.gleif.org${usedWd ? ", Wikidata" : ""}.`);
  return { direct: true, reason: parts.join(" "), fields: { company: legal, legal_name: legal, jurisdiction: g.jurisdiction || undefined, headquarters: g.hqAddress || g.legalAddress || undefined, lei: g.lei, employee_count: ex.employees, ceo: ex.ceo, founded: ex.founded, domain: req.doms[0] }, sources: [`https://api.gleif.org/api/v1/lei-records/${g.lei}`], confidence: 0.85 };
}

export const identity = makeRoute({
  intent: "B2B_IDENTITY_ENRICHMENT",
  params: ["company"],
  persona: "a corporate identity analyst",
  fields: [S("company"), S("legal_name"), S("ein"), S("jurisdiction"), S("industry"), S("sic"), S("headquarters"), S("cik"), S("lei"), N("employee_count"), S("ceo"), S("founded"), S("domain")],
  noLlmFields: true,
  words: 90,
  deadline: 14000,
  async run(input) {
    const req = readInput(input);
    const fromEv = fromEvidence(req);
    if (fromEv) return fromEv;
    if (isStbRequest(req.text)) { const stb = stbAnswer(req, snap()); if (stb) return stb; }
    if (!req.doms.length && !req.ticker && !req.brand && !req.named) return { direct: true, found: false, reason: "The request names no company, brand, ticker or web domain to enrich.", fields: {} };
    const hit = resolve(req);
    const ref = req.doms[0] || (req.brand && (req.ticker ? `${req.brand} (ticker ${req.ticker})` : req.brand)) || req.ticker || req.named;
    if (hit && hit.cik) return secAnswer(hit.cik, req, ref, 0.9);
    const cand = hit?.lei;
    const nameQ = req.brand || req.named;
    let g = null;
    {
      const recs = (await within(Promise.all((cand?.leis || []).slice(0, 6).map(gleifByLei)), 9000, [])).filter((x) => x && x.status === "ACTIVE" && x.category !== "FUND");
      g = recs.find((x) => !x.hasParent) || recs[0] || null;
    }
    if (!g && nameQ) { const nc = nameAndCountry(nameQ, req.text); const l = await within(gleifByName(nc.name, nc.iso), 9000, ""); if (l) g = await within(gleifByLei(l), 8000, null); }
    if (g && req.doms[0] && !sameName(g.legal, req.doms[0])) {
      // the entity found does not carry the domain's own name (Toyota Motor Sales for toyota.com): the group's own SEC filer, when exactly one carries the name, is the better answer
      const grp = groupFiler(req.doms[0]);
      if (grp) return secAnswer(grp.cik, req, ref, 0.85);
    }
    if (g) return gleifAnswer(g, req, ref);
    const name = cand?.label || nameQ;
    return { direct: true, found: false, reason: `No registry record was found for ${ref}. SEC EDGAR holds no filer and the GLEIF index holds no entity that matches it.`, fields: { company: name || undefined, domain: req.doms[0] } };
  },
});
