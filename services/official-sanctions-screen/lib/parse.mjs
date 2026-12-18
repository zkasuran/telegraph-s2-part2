// Reads a screening request: the name to screen, a birth year, a country and the lists the caller names.
import { fold, tokenize, LEGAL, GENERIC } from "./text.mjs";

const ADDR_RES = [
  /\b0x[a-fA-F0-9]{40}\b/,
  /\bbc1[a-z0-9]{20,70}\b/,
  /\b[13][a-km-zA-HJ-NP-Z1-9]{25,34}\b/,
  /\bT[1-9A-HJ-NP-Za-km-z]{33}\b/,
  /\br[1-9A-HJ-NP-Za-km-z]{24,34}\b/,
  /\b[48][0-9AB][1-9A-HJ-NP-Za-km-z]{93}\b/,
  /\b(?=[1-9A-HJ-NP-Za-km-z]*\d)(?=[1-9A-HJ-NP-Za-km-z]*[a-z])(?=[1-9A-HJ-NP-Za-km-z]*[A-Z])[1-9A-HJ-NP-Za-km-z]{32,44}\b/,
];
// words that describe the party in a sentence ("the carrier Mahan Air"); "bank" or "exchange" are left out because they are often part of the name
const KINDS = "entity|company|person|individual|carrier|counterparty|supplier|vendor|customer|client|vessel|ship|organi[sz]ation|address|wallet|name|beneficiary|buyer|seller|payee|sender|recipient|shipper|consignee|charterer";
const LISTWORDS = /^(?:the\s+)?(?:ofac|sdn|eu|un|uk|us|hmt|ofsi|fcdo|consolidated|sanctions?|lists?|specially|designated)\b/i;
const NOT_NAME = new Set(["ofac", "sdn", "eu", "un", "uk", "us", "usa", "is", "does", "are", "was", "screen", "check", "verify", "search", "please", "the", "a", "an", "any", "this", "that", "our", "my", "customer", "counterparty", "carrier", "supplier", "vendor", "sanctions", "sanction", "list", "lists", "answer", "return", "report", "give", "say", "tell", "before", "after", "when", "we", "i", "if", "should", "can", "could", "would", "will", "run", "also", "and", "or", "but", "then", "so", "whether", "it", "him", "her", "them", "they", "he", "she"]);
const ABBR = /(?:^|[\s,(])(?:inc|ltd|co|corp|jr|sr|st|mr|mrs|ms|dr|sa|nv|llc|gmbh|plc|no|s\.a|n\.v|l\.l\.c|p\.l\.c|u\.s|u\.k|ag|bv|oy|ab|as|llp|lp|pte|pty|bhd|sdn)$/i;

export function findAddress(text) {
  for (const re of ADDR_RES) { const m = String(text).match(re); if (m) return m[0]; }
  const m = String(text).match(/\bIMO\s*:?\s*(\d{7})\b/i);
  return m ? `IMO ${m[1]}` : "";
}

// The text without its wallet addresses and IMO numbers. What is left may be the name of the party: "Silver Cloud (IMO 9562233)".
export function withoutAddresses(text) {
  let t = String(text);
  for (const re of ADDR_RES) t = t.replace(new RegExp(re.source, "g"), " ");
  t = t.replace(/\bIMO\s*(?:number|no\.?|#)?\s*:?\s*\d{7}\b/gi, " ");
  t = t.replace(/\b(?:wallet|address|imo)\s*(?:number|no\.?|#)?\s*[:=]\s*/gi, " ");
  t = t.replace(/[(\[]\s*[)\]]/g, " ").replace(/\s{2,}/g, " ");
  return t.replace(/^[\s,;:()\[\]-]+|[\s,;:()\[\]-]+$/g, "").trim();
}

// Trims quotes and closing punctuation, keeping the full stop of an abbreviation such as "Inc.".
function stripOuter(s) {
  let t = s.replace(/^[\s"“”'‘’`(\[]+/, "").replace(/[\s"“”'‘’`\]]+$/, "");
  t = t.replace(/[\s,;:!?]+$/, "");
  if (/\.$/.test(t)) { const w = t.slice(0, -1); if (!ABBR.test(w)) t = w; }
  t = t.replace(/[\s"“”'‘’`]+$/, "");
  if (t.endsWith(")") && !t.includes("(")) t = t.slice(0, -1).trim();
  return t.trim();
}

function trimSentence(c) {
  const re = /([.?!])\s+(?=\p{Lu})/gu;
  let m;
  while ((m = re.exec(c))) {
    const before = c.slice(0, m.index);
    if (m[1] === "." && ABBR.test(before)) continue;
    return before;
  }
  return c;
}

export function looksLikeSentence(t) {
  const s = String(t).trim();
  if (/[?]/.test(s)) return true;
  if (/\b(?:sanction(?:s|ed)?|screen(?:ing|ed)?|against|ofac|sdn|appears?|whether|listed|verify|onboard|designated)\b/i.test(s)) return true;
  if (/^(?:please|is|are|does|do|did|can|could|should|we|our|i|my|before|check|run|name\s*:|customer|counterparty)\b/i.test(s) && s.split(/\s+/).length > 2) return true;
  // a long run of capitals is an official entity name, not a sentence
  if (s === s.toUpperCase() && !/[?]/.test(s)) return false;
  return false;
}

function quoted(text) {
  const out = [];
  const re = /(^|[\s(\[,:;])(["“«]|‘|')([^"”»’'\n]{2,110}?)(["”»]|’|')(?=$|[\s)\].,;:?!])/g;
  let m;
  while ((m = re.exec(text))) out.push(m[3].trim());
  return out.filter((q) => !LISTWORDS.test(q) && fold(q).length > 1);
}

const END = String.raw`(?:[.?!;]\s|[.?!;]$|,\s+(?:and|but|or|so)\b|\s+(?:and|but|who|which|that|because|since|before|after|as|so)\b|$)`;

function viaPatterns(text) {
  const K = `(?:(?:${KINDS})\\s+)?(?:named\\s+|called\\s+)?`;
  const pats = [
    // "Customer name: Acme Trading LLC." and "counterparty is Sovcomflot."
    new RegExp(String.raw`\b(?:${KINDS})(?:\s+name)?\s*(?:is|are|=|:)\s+(.{2,100}?)${END}`, "i"),
    // "the following name against sanctions lists: Kim Jong Un"
    /\b(?:following|below|this)\s+(?:name|entity|person|company|party|individual|vessel)s?\b[^:]{0,80}[:：]\s*(.{2,100}?)(?:[.?!;]\s|[.?!;]$|$)/i,
    // "is X on / sanctioned / listed ..."
    new RegExp(String.raw`\b(?:is|are|was|were|does|do|did|has|have)\s+(?:the\s+|an?\s+)?${K}(.{2,100}?)\s+(?:on|in|listed|sanction(?:ed)?|appear(?:s|ing)?|included|flagged|subject|a\s+sanctioned|designated|blocked|found|under|been)\b`, "i"),
    // "whether X is ..." and "if X appears ..."
    new RegExp(String.raw`\b(?:if|whether)\s+(?:the\s+|an?\s+)?${K}(.{2,100}?)\s+(?:is|are|was|were|has|have|appears?|shows?|can|could|would|should|will|may|might|be|on|in|listed|sanction(?:ed)?)\b`, "i"),
    // "screen / check X against ..."
    new RegExp(String.raw`\b(?:screen(?:ing)?|check|verify|vet|search|look\s*up|run|test|scan|query|clear|review)\s+(?:the\s+|an?\s+|this\s+|that\s+)?${K}(.{2,100}?)\s+(?:against|on|in|for|with|vs\.?|versus|to\s+see|before|using|across|through)\b`, "i"),
    // "sanctions check for X" and "screening on X"
    /\b(?:sanctions?\s+)?(?:check|screening|search|status|match|hit|exposure|risk)\s+(?:for|of|on)\s+(.{2,100}?)(?:[.?!;]\s|[.?!;]$|\s+(?:against|on|in|and|using|with)\b|$)/i,
    // actions: "onboard X", "pay X", "do business with X"
    /\b(?:onboard(?:ing)?|pay(?:ing)?|engag(?:e|ing)|hir(?:e|ing)|contract(?:ing)?\s+with|do(?:ing)?\s+business\s+with|deal(?:ing)?\s+with|trad(?:e|ing)\s+with|work(?:ing)?\s+with|ship(?:ping)?\s+to|sell(?:ing)?\s+to|buy(?:ing)?\s+from|transact(?:ing)?\s+with|partner(?:ing)?\s+with)\s+(.{2,100}?)(?:[.?!;]\s|[.?!;]$|,\s|\s+(?:and|but|who|which|that|because|since|before|after|as|so|to|for|from|on|against)\b|$)/i,
    // imperative: "Screen Hezbollah."
    /^(?:please\s+)?(?:screen|check|verify|search|vet|scan)\s+(?:the\s+)?(.{2,100}?)[.?!]*$/i,
  ];
  for (const re of pats) {
    const m = text.match(re);
    if (m) {
      const c = stripOuter(trimSentence(m[1]));
      const f = fold(c);
      if (c && f && !NOT_NAME.has(f) && !LISTWORDS.test(c)) return c;
    }
  }
  return "";
}

function properNounPhrase(text) {
  const re = /(?:\p{Lu}[\p{L}0-9'’.&-]*)(?:(?:\s+(?:of|de|del|da|di|bin|ibn|al|el|van|von|der|the|and|&|y|la|le|du|des|for)\s+|\s+)(?:\p{Lu}[\p{L}0-9'’.&-]*))*/gu;
  let best = "";
  for (const m of text.matchAll(re)) {
    const c = stripOuter(m[0]);
    const f = fold(c).split(" ").filter((w) => !NOT_NAME.has(w));
    if (f.length >= 1 && c.length > best.length && !LISTWORDS.test(c)) best = c;
  }
  return best;
}

// Which lists the caller names. null means every list.
export function requestedLists(text) {
  const f = ` ${fold(text)} `;
  const set = new Set();
  if (/\b(sdn|specially designated)\b/.test(f)) set.add("OFAC_SDN");
  if (/\bnon sdn\b|\bnonsdn\b/.test(f) || /\bofac consolidated\b/.test(f)) set.add("OFAC_CONS");
  if (/\bofac\b|\btreasury\b|\bus sanctions\b|\bunited states sanctions\b|\bus treasury\b/.test(f) && !set.has("OFAC_SDN") && !set.has("OFAC_CONS")) { set.add("OFAC_SDN"); set.add("OFAC_CONS"); }
  if (/\beu\b|\beuropean union\b|\beuropean\b/.test(f)) set.add("EU");
  if (/\bun\b|\bunited nations\b|\bsecurity council\b|\bunsc\b/.test(f)) set.add("UN");
  if (/\buk\b|\bhmt\b|\bofsi\b|\bfcdo\b|\bunited kingdom\b|\bbritish\b|\bhm treasury\b/.test(f)) set.add("UK");
  if (/\bcanad(a|ian)\b|\bsema\b|\bjvcfoa\b/.test(f)) set.add("CA");
  return set.size ? set : null;
}

// Lists the caller names that this service does not carry.
const OTHER_LISTS = [
  [/\b(?:australia|australian|dfat)\b/, "Australian DFAT list"],
  [/\b(?:switzerland|swiss|seco)\b/, "Swiss SECO list"],
  [/\b(?:japan|japanese|meti)\b/, "Japanese METI and MOF lists"],
  [/\bsingapore\b/, "Singapore MAS list"],
  [/\bhong kong\b/, "Hong Kong list"],
  [/\b(?:bis|entity list|consolidated screening list|denied persons|unverified list|military end user)\b/, "US trade lists (BIS Entity List, Consolidated Screening List)"],
  [/\binterpol\b/, "Interpol notices"],
  [/\bworld bank\b/, "World Bank debarment list"],
  [/\b(?:pep|peps|politically exposed)\b/, "politically exposed person lists"],
];
export function otherLists(text) {
  const f = ` ${fold(text)} `;
  return OTHER_LISTS.filter(([re]) => re.test(f)).map(([, n]) => n);
}

export function extractYears(text) {
  const years = new Set();
  const t = String(text);
  const re = /\b(?:dob|d\.o\.b\.?|date\s+of\s+birth|born(?:\s+in|\s+on)?|b\.)\s*[:\-]?\s*([0-9A-Za-z.,/\- ]{4,24})/gi;
  let m;
  while ((m = re.exec(t))) for (const y of m[1].matchAll(/\b(1[89]\d\d|20[0-2]\d)\b/g)) years.add(Number(y[1]));
  for (const y of t.matchAll(/\((?:b\.?\s*)?(1[89]\d\d|20[0-2]\d)\)/g)) years.add(Number(y[1]));
  return years;
}

function stripContext(entity) {
  let e = entity;
  e = e.replace(/[,;(\[]?\s*\b(?:dob|d\.o\.b\.?|date\s+of\s+birth|born(?:\s+in|\s+on)?)\b\s*[:\-]?\s*[0-9A-Za-z.,/\- ]{0,22}/gi, " ");
  e = e.replace(/\(\s*(?:b\.?\s*)?(?:1[89]\d\d|20[0-2]\d)\s*\)/g, " ");
  return stripOuter(e.replace(/\s{2,}/g, " "));
}

// S gives the known country phrases
export function parseRequest(input, S) {
  const name = String(input.name ?? "").trim();
  const question = String(input.question ?? input.query ?? input.prompt ?? "").trim();
  const dobParam = String(input.dob ?? "").trim();
  const countryParam = String(input.country ?? "").trim();
  const text = name || question;
  const both = `${name}\n${question}`.trim();
  const addr = findAddress(name) || (!name ? findAddress(question) : "");
  const sentence = looksLikeSentence(text);
  let entity = "";
  if (addr && (sentence || text.replace(addr, "").replace(/[\s"']/g, "").length < 3)) entity = addr;
  else if (name && !sentence) entity = name;
  else {
    const q = quoted(text);
    entity = (q.length ? q[0] : "") || viaPatterns(text);
    if (!entity && !/[?]/.test(text) && text.split(/\s+/).length <= 8) entity = text;
    if (!entity) entity = properNounPhrase(text) || text.slice(0, 300);
  }
  entity = stripOuter(entity);
  // a name next to the address or IMO number is screened as well ("Silver Cloud (IMO 9562233)", "Is the vessel Long Xing 627, IMO 9562233, sanctioned?")
  let nameRest = "";
  if (addr) {
    const rest = withoutAddresses(sentence ? text : name || text);
    const cand = sentence ? (quoted(rest)[0] || viaPatterns(rest)) : rest;
    const f = fold(cand || "");
    if (cand && /\p{L}{2}/u.test(cand) && f && !NOT_NAME.has(f) && !LISTWORDS.test(cand) && fold(cand) !== fold(addr)) nameRest = stripContext(stripOuter(cand));
  }
  // context hidden inside the name: "Ivan Petrov, DOB 1974, Cyprus"
  const years = new Set([...extractYears(both), ...extractYears(dobParam ? `dob ${dobParam}` : "")]);
  let country = "";
  let core = entity;
  const segs = entity.split(/\s*[,;|()]\s*/).filter(Boolean);
  if (segs.length > 1 && S) {
    const keep = [];
    let removed = false;
    for (let i = 0; i < segs.length; i++) {
      const sf = fold(segs[i].replace(/^(?:country|nationality|citizen(?:ship)?|based in|from|resident of|located in|born in)\s*[:\-]?\s*/i, ""));
      if (i > 0 && S.countryPhrases.has(sf)) { country = sf; removed = true; continue; }
      if (i > 0 && (/^(?:dob|d o b|date of birth|born|b)\b/.test(fold(segs[i])) || (/^\d{4}$/.test(sf) && years.has(Number(sf))))) { removed = true; continue; }
      keep.push(segs[i]);
    }
    if (removed && keep.length) core = keep.join(", ");
  }
  if (!country && S) {
    const cf = fold(countryParam);
    if (cf && S.countryPhrases.has(cf)) country = cf;
    else if (question || sentence) {
      const m = (question || text).match(/\b(?:from|in|based in|nationality|national of|citizen of|resident of|country)\s*[:\-]?\s+([A-Za-z][A-Za-z .'-]{2,30})/i);
      if (m) { const f = fold(m[1]).split(" "); for (let n = Math.min(3, f.length); n >= 1; n--) { const p = f.slice(0, n).join(" "); if (S.countryPhrases.has(p)) { country = p; break; } } }
    }
  }
  const whole = entity;
  core = stripContext(core);
  const lists = requestedLists(both.split(entity).join(" ").split(core).join(" "));
  const toks = tokenize(core);
  const entityLike = toks.some((t) => LEGAL.has(t) || (GENERIC.has(t) && ["bank", "airlines", "airways", "shipping", "holding", "holdings", "trading", "group", "company"].includes(t)));
  const first = segs.length > 1 ? segs[0] : "";
  const missing = otherLists(both.split(entity).join(" ").split(core).join(" "));
  return { entity: core, nameRest, whole, first: first && fold(first).split(" ").length >= 2 && first !== core ? first : "", original: both, years, country, lists, entityLike, address: addr, missing };
}
