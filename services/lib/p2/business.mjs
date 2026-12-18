// Business routes: company registers (Norway, France, Finland, Czechia, GLEIF), company identity from Wikidata and news from Google News RSS.
import { makeRoute, S, N, I, B, L } from "../engine.mjs";
import { postJson } from "../util.mjs";
import { keywords, getJson, getText, cached, clip, tag, blocks, decode, fmtN } from "./kit.mjs";

const enc = encodeURIComponent;

// ---------------- jurisdictions ----------------
const COUNTRIES = {
  NO: ["norway", "norwegian", "brreg", "bronnoysund", "br\u00f8nn\u00f8ysund", "enhetsregisteret"],
  FR: ["france", "french", "siren", "siret", "infogreffe", "rcs"],
  FI: ["finland", "finnish", "prh", "y-tunnus", "ytj"],
  CZ: ["czech republic", "czechia", "czech", "ares", "i\u010do", "ico"],
  GB: ["united kingdom", "great britain", "britain", "british", "england", "scotland", "wales", "companies house", "uk"],
  US: ["united states", "american", "usa", "delaware", "california", "new york", "texas", "nevada", "florida", "u.s."],
  DE: ["germany", "german", "handelsregister", "deutschland"], SE: ["sweden", "swedish", "bolagsverket"], DK: ["denmark", "danish", "cvr"],
  NL: ["netherlands", "dutch", "kvk", "holland"], BE: ["belgium", "belgian"], CH: ["switzerland", "swiss"], AT: ["austria", "austrian"],
  IT: ["italy", "italian"], ES: ["spain", "spanish"], PT: ["portugal", "portuguese"], IE: ["ireland", "irish"], PL: ["poland", "polish", "krs"],
  LU: ["luxembourg"], CA: ["canada", "canadian"], AU: ["australia", "australian", "abn", "asic"], SG: ["singapore", "acra"], HK: ["hong kong"],
  JP: ["japan", "japanese"], KR: ["south korea", "korea", "korean"], CN: ["china", "chinese"], IN: ["india", "indian"], AE: ["united arab emirates", "uae", "dubai", "abu dhabi"],
  BR: ["brazil", "brazilian"], MX: ["mexico", "mexican"], ZA: ["south africa"], NZ: ["new zealand"], KY: ["cayman islands", "cayman"], BM: ["bermuda"], VG: ["british virgin islands", "bvi"],
};
const NAMES = { NO: "Norway", FR: "France", FI: "Finland", CZ: "Czechia", GB: "the United Kingdom", US: "the United States", DE: "Germany", SE: "Sweden", DK: "Denmark", NL: "the Netherlands", BE: "Belgium", CH: "Switzerland", AT: "Austria", IT: "Italy", ES: "Spain", PT: "Portugal", IE: "Ireland", PL: "Poland", LU: "Luxembourg", CA: "Canada", AU: "Australia", SG: "Singapore", HK: "Hong Kong", JP: "Japan", KR: "South Korea", CN: "China", IN: "India", AE: "the United Arab Emirates", BR: "Brazil", MX: "Mexico", ZA: "South Africa", NZ: "New Zealand", KY: "the Cayman Islands", BM: "Bermuda", VG: "the British Virgin Islands" };
export function detectCountry(text) {
  const t = ` ${String(text).toLowerCase().replace(/[^\p{L}\p{N}.\- ]+/gu, " ")} `;
  let best = null;
  for (const [iso, names] of Object.entries(COUNTRIES)) for (const n of names) {
    const i = t.indexOf(` ${n} `);
    if (i >= 0 && (!best || n.length > best.len)) best = { iso, len: n.length };
  }
  return best?.iso || null;
}
const SUFFIX = /\b(ltd|limited|inc|incorporated|corp|corporation|co|company|plc|llc|llp|lp|gmbh|ag|sa|sas|sarl|s\.a\.|ab|asa|as|oy|oyj|bv|nv|pte|pty|srl|spa|sp\.?\s*z\.?\s*o\.?\s*o|a\.s\.|s\.r\.o\.|kk|oyj|ehf|aps|a\/s|holding|holdings|group)\b\.?/gi;
export const normName = (s) => String(s).toLowerCase().replace(/&/g, " and ").replace(SUFFIX, " ").replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/g, " ").trim();
export function similarity(a, b) {
  const x = normName(a), y = normName(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const A = new Set(x.split(" ")), Bs = new Set(y.split(" "));
  const inter = [...A].filter((w) => Bs.has(w)).length;
  return inter / Math.max(A.size, Bs.size);
}
const CORP_NAME = /((?:[A-Z0-9\u00c0-\u024f][\w&'.\u00c0-\u024f\-]*[ ,]+){0,7}(?:Ltd\.?|Limited|Inc\.?|Incorporated|Corp\.?|Corporation|GmbH|AG|S\.A\.|SAS|SARL|AB|ASA|AS|Oyj|Oy|PLC|plc|LLC|LLP|L\.P\.|B\.V\.|BV|N\.V\.|NV|Pte\.? Ltd\.?|Pty\.? Ltd\.?|S\.r\.l\.|S\.p\.A\.|s\.r\.o\.|a\.s\.|A\/S|ApS|Co\.|Company|Holdings?|Group))/;
const CAPRUN = /^([A-Z\u00c0-\u024f0-9&][\w&'.\u00c0-\u024f\-]*(?:\s+(?:[A-Z\u00c0-\u024f0-9&][\w&'.\u00c0-\u024f\-]*|and|of|de|van|von|der|den|du|la|le|des|et))*)/;
export function extractCompany(text, params) {
  const p = params?.company || params?.name || params?.entity;
  if (p && String(p).trim()) return String(p).trim();
  const q = /["\u201c]([^"\u201d]{2,80})["\u201d]/.exec(text)?.[1];
  if (q) return q.trim();
  const body = String(text).replace(/^\s*(?:please\s+)?(?:can you\s+|could you\s+)?(?:check|verify|confirm|look\s*up|lookup|find|search(?:\s+for)?|get|show|give me|tell me about)\s+(?:me\s+)?(?:the\s+)?(?:legal\s+details\s+(?:of|for)\s+|registry\s+record\s+(?:of|for)\s+|company\s+|firm\s+|entity\s+)?/i, "");
  const m = CORP_NAME.exec(body);
  if (m) return m[1].replace(/^(?:the|for|of|against|about)\s+/i, "").replace(/[ ,]+$/, "").trim();
  const lead = CAPRUN.exec(body);
  if (lead && lead[1].length > 2) return lead[1].replace(/\s+(?:and|of|de|et)$/i, "").trim();
  const t = /\b(?:for|of|about|on)\s+([A-Z][\w&'.\-]*(?:\s+[A-Z][\w&'.\-]*){0,5})/.exec(text);
  return t ? t[1].trim() : "";
}
const ymd = (s) => (s ? String(s).slice(0, 10) : "");

// ---------------- national registers ----------------
async function brreg(name, id) {
  const org = id || (/^\d{9}$/.test(name.replace(/\s/g, "")) ? name.replace(/\s/g, "") : "");
  let rows = [];
  if (org) {
    const u = `https://data.brreg.no/enhetsregisteret/api/enheter/${org}`;
    const r = await cached(`no:${u}`, 900e3, () => getJson(u, { timeout: 9000, retries: 1 })).catch((e) => (e.status === 404 || e.status === 410 ? null : Promise.reject(e)));
    if (r) rows = [r];
  } else {
    const u = `https://data.brreg.no/enhetsregisteret/api/enheter?navn=${enc(name)}&size=5`;
    const d = await cached(`no:${u}`, 900e3, () => getJson(u, { timeout: 9000, retries: 1 }));
    rows = d._embedded?.enheter || [];
  }
  return rows.map((r) => {
    const a = r.forretningsadresse || r.postadresse || {};
    const gone = !!(r.konkurs || r.underAvvikling || r.underTvangsavviklingEllerTvangsopplosning || r.slettedato);
    const why = [r.konkurs && "bankrupt", r.underAvvikling && "under liquidation", r.underTvangsavviklingEllerTvangsopplosning && "under compulsory dissolution", r.slettedato && `deleted ${r.slettedato}`].filter(Boolean).join(", ");
    return { legal_name: r.navn, registration_id: r.organisasjonsnummer, active: !gone, note: why, form: r.organisasjonsform?.beskrivelse, iso: "NO", address: [...(a.adresse || []), [a.postnummer, a.poststed].filter(Boolean).join(" "), a.land].filter(Boolean).join(", "), incorporated: r.stiftelsesdato || r.registreringsdatoEnhetsregisteret, source: "the Norwegian Central Coordinating Register for Legal Entities (Br\u00f8nn\u00f8ysund Register Centre, data.brreg.no)" };
  });
}
async function france(name, id) {
  const q = id || name;
  const u = `https://recherche-entreprises.api.gouv.fr/search?q=${enc(q)}&per_page=5`;
  const d = await cached(`fr:${u}`, 900e3, () => getJson(u, { timeout: 9000, retries: 1 }));
  return (d.results || []).map((r) => ({ legal_name: r.nom_complet || r.nom_raison_sociale, registration_id: r.siren, active: r.etat_administratif === "A", note: r.etat_administratif === "C" ? `ceased ${r.date_fermeture || ""}`.trim() : "", form: r.nature_juridique ? `legal form code ${r.nature_juridique}` : "", iso: "FR", address: r.siege?.adresse || "", incorporated: r.date_creation, source: "the French business directory (Recherche d'entreprises, SIRENE register of INSEE, recherche-entreprises.api.gouv.fr)" }));
}
async function finland(name, id) {
  const u = id ? `https://avoindata.prh.fi/opendata-ytj-api/v3/companies?businessId=${enc(id)}` : `https://avoindata.prh.fi/opendata-ytj-api/v3/companies?name=${enc(name)}&maxResults=5`;
  const d = await cached(`fi:${u}`, 900e3, () => getJson(u, { timeout: 14000, retries: 1 }));
  return (d.companies || []).slice(0, 5).map((c) => {
    const nm = (c.names || []).filter((n) => !n.endDate && String(n.type) === "1").sort((a, b) => String(b.registrationDate).localeCompare(String(a.registrationDate)))[0] || (c.names || []).find((n) => !n.endDate) || c.names?.[0] || {};
    const adr = (c.addresses || []).find((a) => a.type === 1) || c.addresses?.[0] || {};
    const city = (adr.postOffices || []).find((p) => p.languageCode === "1")?.city || adr.postOffices?.[0]?.city || "";
    const form = (c.companyForms || [])[0]?.descriptions?.find((x) => x.languageCode === "3")?.description;
    const sit = (c.companySituations || []).map((s) => (s.descriptions || []).find((x) => x.languageCode === "3")?.description || s.type).filter(Boolean);
    const ceased = (c.registeredEntries || []).some((e) => /ceased|dissolved|deleted|removed|bankrupt|liquidat/i.test((e.descriptions || []).map((x) => x.description).join(" ")));
    const gone = !!c.businessId?.endDate || ceased || sit.length > 0;
    return { legal_name: nm.name, registration_id: c.businessId?.value, active: !gone, note: sit.join(", "), form, iso: "FI", address: [[adr.street, adr.buildingNumber].filter(Boolean).join(" "), [adr.postCode, city].filter(Boolean).join(" "), "Finland"].filter(Boolean).join(", "), incorporated: c.businessId?.registrationDate, source: "the Finnish Trade Register (Patent and Registration Office PRH, avoindata.prh.fi)" };
  });
}
async function czechia(name, id) {
  const base = "https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty";
  let rows = [];
  if (id) { const r = await cached(`cz:${id}`, 900e3, () => getJson(`${base}/${id}`, { timeout: 9000, retries: 1 })).catch((e) => (e.status === 404 || e.status === 400 ? null : Promise.reject(e))); if (r) rows = [r]; }
  else rows = (await cached(`cz:n:${name}`, 900e3, () => postJson(`${base}/vyhledat`, { obchodniJmeno: name, pocet: 5, start: 0 }, { timeout: 12000 }))).ekonomickeSubjekty || [];
  return rows.map((r) => {
    const st = r.seznamRegistraci?.stavZdrojeVr || r.seznamRegistraci?.stavZdrojeRos;
    const gone = !!r.datumZaniku || /ZANIK|VYMAZ/i.test(String(st));
    const ad = r.adresaDorucovaci;
    return { legal_name: r.obchodniJmeno, registration_id: r.ico, active: !gone, note: r.datumZaniku ? `ceased ${r.datumZaniku}` : "", form: r.pravniForma ? `legal form code ${r.pravniForma}` : "", iso: "CZ", address: ad ? [ad.radekAdresy1, ad.radekAdresy2, ad.radekAdresy3, "Czechia"].filter(Boolean).join(", ") : [r.sidlo?.nazevUlice, r.sidlo?.nazevObce, "Czechia"].filter(Boolean).join(", "), incorporated: r.datumVzniku, source: "the Czech Administrative Register of Economic Entities (ARES, ares.gov.cz)" };
  });
}
export async function gleif(name, iso, id) {
  const base = "https://api.gleif.org/api/v1/lei-records";
  const urls = [];
  if (id) urls.push(`${base}?filter[entity.registeredAs]=${enc(id)}&page[size]=5`);
  if (name) {
    if (iso) urls.push(`${base}?filter[entity.legalName]=${enc(name)}&filter[entity.legalAddress.country]=${iso}&page[size]=10`);
    urls.push(`${base}?filter[entity.legalName]=${enc(name)}&page[size]=10`);
    if (iso) urls.push(`${base}?filter[fulltext]=${enc(name)}&filter[entity.legalAddress.country]=${iso}&page[size]=10`);
    urls.push(`${base}?filter[fulltext]=${enc(name)}&page[size]=10`);
  }
  let best = [];
  for (const u of urls) {
    const d = await cached(`gl:${u}`, 900e3, () => getJson(u, { timeout: 12000, retries: 1 })).catch(() => null);
    const rows = (d?.data || []).map((r) => {
      const e = r.attributes?.entity || {}, a = e.legalAddress || {};
      const country = a.country || e.jurisdiction?.slice(0, 2);
      const region = a.region ? a.region.replace(/^[A-Z]{2}-/, "") : "";
      return { legal_name: e.legalName?.name, registration_id: e.registeredAs || "", lei: r.attributes?.lei, active: String(e.status).toUpperCase() === "ACTIVE", note: e.status && String(e.status).toUpperCase() !== "ACTIVE" ? String(e.status).toLowerCase() : "", iso: country, address: [...(a.addressLines || []), a.city, /^[A-Z]{2,4}$/.test(region) ? "" : region, a.postalCode, a.country].filter(Boolean).join(", "), incorporated: ymd(e.creationDate), ra: e.registeredAt?.id, source: "the GLEIF Global LEI Index (api.gleif.org, CC0 Golden Copy)" };
    });
    if (!rows.length) continue;
    if (id || !name) return rows;
    rows.sort((x, y) => similarity(y.legal_name, name) - similarity(x.legal_name, name) || (y.iso === iso) - (x.iso === iso) || y.active - x.active);
    if (similarity(rows[0].legal_name, name) >= 0.8) return rows;
    if (!best.length || similarity(rows[0].legal_name, name) > similarity(best[0].legal_name, name)) best = rows;
  }
  return best;
}

export const registry = makeRoute({
  intent: "CORPORATE_REGISTRY_LOOKUP",
  params: ["company", "jurisdiction"],
  persona: "a corporate registry analyst",
  fields: [S("legal_name"), S("registration_id"), B("active"), S("jurisdiction"), S("registered_address"), S("incorporated")],
  noLlmFields: true,
  words: 90,
  async run(input) {
    const text = input.text;
    const iso = detectCountry(`${input.params.jurisdiction || ""} ${text}`);
    let name = extractCompany(text, input.params);
    const idm = /\b(\d{7}-\d)\b|\b(\d{14})\b|\b(\d{9})\b|\b(\d{8})\b/.exec(`${name} ${text}`);
    const regId = idm ? (idm[1] || idm[2] || idm[3] || idm[4]) : "";
    if (!name && !regId) return { direct: true, found: false, reason: "The request names no company or registry number to look up.", fields: {} };
    let rows = [];
    const tries = [];
    const hasId = !!regId && !name.replace(/[\d\s-]/g, "");
    const national = { NO: brreg, FR: france, FI: finland, CZ: czechia };
    const order = iso && national[iso] ? [iso] : hasId ? (regId.length === 9 ? ["NO", "FR"] : regId.includes("-") ? ["FI"] : regId.length === 8 ? ["CZ"] : regId.length === 14 ? ["FR"] : []) : [];
    for (const c of order) {
      try { rows = await national[c](hasId ? "" : name, hasId ? regId : ""); } catch (e) { tries.push(`${c}:${e.message}`); }
      if (rows.length) break;
    }
    if (!rows.length) rows = await gleif(hasId ? "" : name, iso && !hasId ? iso : "", hasId ? regId : "").catch((e) => { tries.push(`GLEIF:${e.message}`); return []; });
    if (!rows.length) return { direct: true, found: false, reason: `No register record was found for ${name || regId}${iso ? ` in ${NAMES[iso] || iso}` : ""} in ${order.length ? "the national register or " : ""}the GLEIF LEI index.`, fields: { jurisdiction: iso || undefined } };
    if (!hasId) rows.sort((a, b) => similarity(b.legal_name, name) - similarity(a.legal_name, name));
    const r = rows[0];
    if (!hasId && name && similarity(r.legal_name, name) < 0.5) return { direct: true, found: false, reason: `No register record matched ${name}${iso ? ` in ${NAMES[iso] || iso}` : ""}. The closest record, ${r.legal_name}, is a different entity.`, fields: { jurisdiction: iso || undefined } };
    const ctry = NAMES[r.iso] || r.iso || (iso && NAMES[iso]) || "";
    const status = r.active ? "active" : r.note && r.note !== "inactive" ? `inactive (${r.note})` : "inactive (no longer an active entity in the register)";
    const reason = `${r.legal_name}${ctry ? ` (${ctry})` : ""}: ${status}.\nRegistration number ${r.registration_id || "not stated"}, registered address ${r.address || "not stated"}. Incorporated ${r.incorporated || "not stated in the record"}.${r.form && !/code \d+$/.test(r.form) ? ` Legal form: ${r.form}.` : ""}\nSource: ${r.source}${r.lei ? `, LEI ${r.lei}` : ""}.`;
    return { direct: true, reason, fields: { legal_name: r.legal_name, registration_id: r.registration_id, active: r.active, jurisdiction: r.iso || iso || undefined, registered_address: r.address, incorporated: r.incorporated }, sources: [r.source.replace(/^.*\(([^)]+)\)$/, "$1").replace(/^.*, /, "https://")], confidence: similarity(r.legal_name, name) >= 0.6 ? 0.95 : 0.7 };
  },
});

// ---------------- Wikidata company identity ----------------
const WD = "https://www.wikidata.org/w/api.php";
export const claimVals = (c, pid) => (c?.[pid] || []).filter((s) => s.rank !== "deprecated" && s.mainsnak?.datavalue).map((s) => ({ v: s.mainsnak.datavalue.value, when: s.qualifiers?.P585?.[0]?.datavalue?.value?.time, rank: s.rank }));
export async function wdLabels(ids) {
  const list = [...new Set(ids)].filter(Boolean).slice(0, 20);
  if (!list.length) return {};
  const u = `${WD}?action=wbgetentities&ids=${list.join("|")}&props=labels&languages=en&format=json&origin=*`;
  const d = await cached(`wdl:${u}`, 3600e3, () => getJson(u, { timeout: 9000, retries: 1 }));
  return Object.fromEntries(Object.entries(d.entities || {}).map(([k, e]) => [k, e.labels?.en?.value || k]));
}
const COMPANY_DESC = /compan|business|corporat|enterprise|manufactur|retail|bank|airline|brand|firm|startup|conglomerate|provider|operator|multinational|organization|organisation|publisher|developer|platform|service/i;
export const wikidataorg = makeRoute({
  intent: "B2B_IDENTITY_ENRICHMENT",
  params: ["company"],
  persona: "a company data analyst",
  fields: [S("company"), S("domain"), N("employee_count"), S("industry"), S("headquarters")],
  noLlmFields: true,
  words: 90,
  async run(input) {
    const text = input.text;
    const dom = /\b((?:[a-z0-9-]+\.)+(?:com|org|net|io|co|ai|app|dev|de|fr|uk|eu|no|fi|se|nl|ch|jp|cn|in|us|ca|au|edu|gov))\b/i.exec(text)?.[1]?.toLowerCase();
    let name = extractCompany(text, input.params) || (dom ? dom.replace(/^www\./, "").split(".")[0] : "") || keywords(text, 4).terms.join(" ");
    if (input.params.company && !extractCompany("", {})) name = String(input.params.company).replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\.[a-z]{2,}(\/.*)?$/i, "");
    if (!name) return { direct: true, found: false, reason: "The request names no company or domain.", fields: {} };
    const s = `${WD}?action=wbsearchentities&search=${enc(name)}&language=en&type=item&limit=7&format=json&origin=*`;
    const sd = await cached(`wds:${s}`, 900e3, () => getJson(s, { timeout: 9000, retries: 1 }));
    const cands = sd.search || [];
    if (!cands.length) return { direct: true, found: false, reason: `Wikidata holds no item named ${name}.`, fields: { company: name } };
    const ids = cands.map((c) => c.id);
    const g = `${WD}?action=wbgetentities&ids=${ids.join("|")}&props=claims|labels|descriptions&languages=en&format=json&origin=*`;
    const gd = await cached(`wdg:${g}`, 900e3, () => getJson(g, { timeout: 12000, retries: 1 }));
    const ents = ids.map((id) => gd.entities?.[id]).filter(Boolean);
    const score = (e) => {
      const web = claimVals(e.claims, "P856").map((x) => String(x.v).toLowerCase());
      const domHit = dom && web.some((w) => w.includes(dom.replace(/^www\./, ""))) ? 5 : 0;
      const isCo = COMPANY_DESC.test(e.descriptions?.en?.value || "") || claimVals(e.claims, "P452").length || claimVals(e.claims, "P1128").length ? 2 : 0;
      const kinds = claimVals(e.claims, "P31").map((x) => x.v.id);
      const corp = kinds.some((k) => ["Q4830453", "Q783794", "Q6881511", "Q891723", "Q43229", "Q161726", "Q1058914", "Q1137109", "Q2085381", "Q3895768"].includes(k)) ? 3 : 0;
      const rich = (claimVals(e.claims, "P1128").length ? 1.5 : 0) + (claimVals(e.claims, "P159").length ? 1 : 0) + (claimVals(e.claims, "P452").length ? 0.5 : 0);
      return domHit + isCo + corp + rich + similarity(e.labels?.en?.value || "", name) + (web.length ? 0.5 : 0);
    };
    ents.sort((a, b) => score(b) - score(a));
    const e = ents[0], c = e.claims || {};
    const label = e.labels?.en?.value || name;
    const web = claimVals(c, "P856")[0]?.v;
    const domain = web ? String(web).replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "") : dom || "";
    const emp = claimVals(c, "P1128").sort((a, b) => String(b.when || "").localeCompare(String(a.when || "")))[0];
    const employees = emp ? Number(emp.v.amount) : undefined;
    const empYear = emp?.when ? emp.when.slice(1, 5) : "";
    const ind = claimVals(c, "P452").map((x) => x.v.id), hq = claimVals(c, "P159")[0]?.v?.id, ctry = claimVals(c, "P17")[0]?.v?.id;
    const lab = await wdLabels([...ind, hq, ctry]);
    const industry = ind.map((i) => lab[i]).slice(0, 3).join(", ");
    const hqLabel = hq ? [lab[hq], ctry && lab[ctry] !== lab[hq] ? lab[ctry] : ""].filter(Boolean).join(", ") : "";
    const inc = claimVals(c, "P571")[0]?.v?.time?.slice(1, 5);
    const lei = claimVals(c, "P1278")[0]?.v;
    const bits = [domain && `website ${domain}`, hqLabel && `headquarters ${hqLabel}`, industry && `industry ${industry}`, employees !== undefined && `${fmtN(employees)} employees${empYear ? ` (as of ${empYear})` : ""}`, inc && `founded ${inc}`, lei && `LEI ${lei}`].filter(Boolean);
    if (!bits.length) return { direct: true, found: false, reason: `Wikidata item ${e.id} (${label}) carries no website, headquarters, industry or employee statement.`, fields: { company: label } };
    const reason = `${label} (Wikidata ${e.id}${e.descriptions?.en?.value ? `: ${e.descriptions.en.value}` : ""}): ${bits.join("; ")}. Source: Wikidata, wikidata.org/wiki/${e.id}.`;
    return { direct: true, reason, fields: { company: label, domain: domain || undefined, employee_count: employees, industry: industry || undefined, headquarters: hqLabel || undefined }, sources: [`https://www.wikidata.org/wiki/${e.id}`], confidence: 0.85 };
  },
});

// ---------------- Google News RSS ----------------
export const gnews = makeRoute({
  intent: "NEWS_SEARCH",
  params: ["query"],
  persona: "a news desk editor who summarises only what the retrieved headlines state",
  guide: "Write the latest developments in order of importance, name the outlet and date for each, and say when the headlines disagree. State only what the headlines and snippets say and add no claim of your own.",
  fields: [S("answer", "the latest news on the question, as written"), I("result_count"), L("sources"), S("brief", "the answer in one plain sentence of at most 80 characters")],
  skipLlm: ["result_count", "sources"],
  words: 100,
  maxTokens: 450,
  deadline: 8000,
  llmTimeout: 11000,
  async run(input) {
    const text = input.text, kw = keywords(text, 8);
    if (!kw.text) return { facts: [] };
    const recent = /\b(latest|recent|today|this week|breaking|now|currently|just|yesterday|new)\b/i.test(text);
    const u = `https://news.google.com/rss/search?q=${enc(kw.text + (recent ? " when:7d" : ""))}&hl=en-US&gl=US&ceid=US:en`;
    const xml = await cached(`gn:${u}`, 300e3, () => getText(u, { timeout: 10000, retries: 1 }));
    const items = blocks(xml, "item").map((b) => {
      const src = tag(b, "source");
      const title = tag(b, "title").replace(new RegExp(`\\s+-\\s+${src.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`), "");
      return { title, src: src || "Google News", date: new Date(tag(b, "pubDate")).toISOString().slice(0, 10), link: tag(b, "link") };
    }).filter((i) => i.title);
    const seen = new Set(), top = [];
    for (const i of items) { const k = i.title.toLowerCase().slice(0, 60); if (!seen.has(k)) { seen.add(k); top.push(i); } if (top.length >= 8) break; }
    if (!top.length) return { facts: [`Google News returned no headline for "${kw.text}".`], found: false, fields: { result_count: 0, sources: [] } };
    const facts = top.map((i, n) => `[${n + 1}] ${i.date}, ${i.src}: ${i.title}`);
    return { facts: [`Google News headlines for "${kw.text}" (retrieved ${new Date().toISOString().slice(0, 16)}Z), newest first by relevance:`, ...facts], sources: top.map((i) => i.link), fields: { result_count: top.length, sources: top.map((i) => `${i.src}: ${i.link}`) } };
  },
  finish: (out, { reason }) => { if (!out.answer) out.answer = reason; },
});
