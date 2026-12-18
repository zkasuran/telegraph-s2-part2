// Text normalization and name similarity for sanctions screening. No dependencies.

const SPECIAL = { "ß": "ss", "æ": "ae", "œ": "oe", "ø": "o", "đ": "d", "ð": "d", "þ": "th", "ł": "l", "ı": "i", "ə": "e", "ħ": "h", "ŧ": "t", "ŋ": "ng", "ʿ": "", "ʾ": "" };
const SPECIAL_RE = /[ßæœøđðþłıəħŧŋʿʾ]/g;

// Legal forms and company suffixes: removed from the comparison core on both sides.
export const LEGAL = new Set((
  "llc ltd limited inc incorporated corp corporation co company plc lp llp gmbh ag sa sarl sas srl spa nv bv oy ab as asa aps ou oue jsc pjsc ojsc cjsc zao oao ooo pao ao ltda pty pvt pte bhd " +
  "kk kg eg ev ug mbh zoo fze fzco fzc dmcc lda sl sau sac eirl cv bvba nvsa ptd sdn llp lllp pllc pc na nt sc liability"
).split(" "));
// Words that carry no identity ("of", articles, Arabic and Romance particles).
export const STOP = new Set("the of and for de del della di du des la le les el lo los las da das do dos van von der den het een bin ibn ben bint binti ul jr sr".split(" "));
// Words common to many entity names: they count, but little.
export const GENERIC = new Set((
  "bank banking company group holding holdings international intl global trading trade services service shipping ship ships maritime marine oil gas petroleum energy industries industry industrial " +
  "enterprise enterprises investment investments capital finance financial fund funds trust airlines airline air airways aviation logistics transport transportation technology technologies tech systems " +
  "solutions consulting construction engineering import export imports exports general commercial foundation association organization organisation institute university center centre agency ministry " +
  "state national republic federal joint stock public private partners partnership management advisors advisers asset assets securities exchange markets market digital network networks labs lab media " +
  "design studio studios collective translations farms farm foods food pharma pharmaceutical pharmaceuticals medical health hotel hotels travel tours tour"
).split(" "));

// Titles and honorifics before a name: "President Putin", "General Soleimani", "Sheikh Hassan Nasrallah".
export const TITLES = new Set("mr mrs ms miss mx dr prof professor president vice prime minister pm chancellor general gen lt lieutenant col colonel maj major capt captain cmdr commander admiral marshal sir lord lady dame hon honorable honourable excellency h e sheikh sheik shaykh sayyid sayed seyyed imam ayatollah hojatoleslam mullah mulla hajji haji emir amir king prince princess sultan tsar chief senator governor mayor judge justice ambassador".split(" "));
// Leading titles removed, when a name is left.
export function stripTitles(tokens) {
  let i = 0;
  while (i < tokens.length - 1 && TITLES.has(tokens[i])) i++;
  return i ? tokens.slice(i) : tokens;
}

const MULTI_LEGAL = [
  /\bpublic joint[- ]stock company\b/g, /\bclosed joint[- ]stock company\b/g, /\bopen joint[- ]stock company\b/g, /\bjoint[- ]stock company\b/g,
  /\blimited liability company\b/g, /\bpublic limited company\b/g, /\bprivate limited company\b/g, /\blimited liability partnership\b/g, /\blimited partnership\b/g,
  /\bsociete anonyme\b/g, /\bsociedad anonima\b/g, /\bsociedade anonima\b/g, /\bsp z o o\b/g,
];

// Vessel type prefixes: "M/T Long Xing 627", "MV Silver Cloud", "the tanker Akademik Primakov". The listed name is the name without them.
const VESSEL_SEQ = new Set(["m t", "m v", "m s", "s s", "s v", "f v", "t v", "t s", "m y", "m s v", "m f v"]);
const VESSEL_WORDS = new Set("the vessel tanker ship boat cargo freighter bulker yacht tug trawler motor steam mt mv ms ss sv fv tv ts my msv mfv".split(" "));
export function stripVesselPrefix(tokens) {
  let i = 0;
  while (i < tokens.length - 1) {
    if (i + 3 < tokens.length && VESSEL_SEQ.has(tokens.slice(i, i + 3).join(" "))) i += 3;
    else if (i + 2 < tokens.length && VESSEL_SEQ.has(tokens.slice(i, i + 2).join(" "))) i += 2;
    else if (VESSEL_WORDS.has(tokens[i])) i += 1;
    else break;
  }
  return i ? tokens.slice(i) : tokens;
}

const CYR = {
  "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ё": "yo", "ж": "zh", "з": "z", "и": "i", "й": "y", "к": "k", "л": "l", "м": "m", "н": "n", "о": "o", "п": "p", "р": "r", "с": "s", "т": "t",
  "у": "u", "ф": "f", "х": "kh", "ц": "ts", "ч": "ch", "ш": "sh", "щ": "shch", "ъ": "", "ы": "y", "ь": "", "э": "e", "ю": "yu", "я": "ya", "є": "ye", "і": "i", "ї": "yi", "ґ": "g", "ў": "u", "ө": "o", "ү": "u", "қ": "k",
  "ғ": "gh", "ҳ": "h", "ҷ": "j", "ә": "a", "ң": "ng", "һ": "h", "ұ": "u", "ө": "o",
};
const GRK = {
  "α": "a", "β": "v", "γ": "g", "δ": "d", "ε": "e", "ζ": "z", "η": "i", "θ": "th", "ι": "i", "κ": "k", "λ": "l", "μ": "m", "ν": "n", "ξ": "x", "ο": "o", "π": "p", "ρ": "r", "σ": "s", "ς": "s", "τ": "t", "υ": "y", "φ": "f", "χ": "ch", "ψ": "ps", "ω": "o",
};

export function hasLatin(s) { return /[a-z]/.test(s); }
export function hasNonLatinLetters(s) { return /[^\u0000-\u024f\s\d\p{P}]/u.test(s); }

// Latin transliteration of Cyrillic and Greek text, used so a query in Cyrillic can meet Latin list names.
export function translit(s) {
  let out = "";
  for (const ch of s.toLowerCase()) out += CYR[ch] ?? GRK[ch] ?? ch;
  return out;
}

// Fold to lower case ASCII-like letters and digits separated by single spaces.
export function fold(s) {
  s = String(s ?? "").normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase().replace(SPECIAL_RE, (c) => SPECIAL[c]);
  // Arabic and Persian letters that one language writes with the other's form: kaf, yeh, teh marbuta, tatweel
  if (/[\u0600-\u06ff]/.test(s)) s = s.replace(/[\u064a\u0649\u06d2]/g, "\u06cc").replace(/\u0643/g, "\u06a9").replace(/\u0629/g, "\u0647").replace(/\u0640/g, "");
  s = s.replace(/(\p{L})['’]s\b/gu, "$1");
  s = s.replace(/[’‘`´ʼʻ'ʹ]/g, "");
  s = s.replace(/&/g, " and ");
  s = s.replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return s;
}

// Dotted abbreviations such as "S.A." or "L.L.C." become one token when they spell a legal form.
function mergeLegalInitials(tokens) {
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].length === 1) {
      let j = i;
      let acc = "";
      while (j < tokens.length && tokens[j].length === 1) { acc += tokens[j]; j++; }
      if (j - i >= 2 && LEGAL.has(acc)) { out.push(acc); i = j - 1; continue; }
    }
    out.push(tokens[i]);
  }
  return out;
}

export function tokenize(s) {
  let f = fold(s.replace(/(?<=\b\p{L})\.(?=\p{L}\b)/gu, ". "));
  for (const re of MULTI_LEGAL) f = f.replace(re, " ");
  return mergeLegalInitials(f.split(" ").filter(Boolean));
}

const LEGAL_LONG = Array.from(LEGAL).filter((w) => w.length >= 6).concat(["limited", "company", "corporation", "incorporated", "partnership", "liability"]);
// a legal form, also when it carries a typing error ("limibted", "compnay")
export function legalLike(t) {
  if (LEGAL.has(t)) return true;
  if (t.length < 6 || !/^[a-z]+$/.test(t)) return false;
  for (const w of LEGAL_LONG) if (Math.abs(w.length - t.length) <= 1 && osa(t, w) === 1) return true;
  return false;
}

// Core tokens: legal forms, particles removed. Falls back to all tokens when nothing is left.
export function coreTokens(tokens, fuzzy = false) {
  const isLegal = fuzzy ? legalLike : (t) => LEGAL.has(t);
  const c = tokens.filter((t) => !isLegal(t) && !STOP.has(t) && t !== "al" && t !== "el" && t !== "and");
  if (c.length) return c;
  const d = tokens.filter((t) => !STOP.has(t));
  return d.length ? d : tokens;
}

// Consonant skeleton: tolerant to the usual transliteration variants (Mohammed, Muhammad, Mohamed -> mhmd).
export function skeleton(tok) {
  let s = tok;
  if (/^[a-z]+$/.test(s) === false) return s;
  s = s.replace(/^iu/, "yu").replace(/^ia/, "ya").replace(/^ie/, "ye").replace(/^io/, "yo");
  s = s.replace(/tsch|sch/g, "s").replace(/ph/g, "f").replace(/kh/g, "h").replace(/gh/g, "g").replace(/dh/g, "d").replace(/th/g, "t").replace(/sh/g, "s").replace(/ch/g, "c").replace(/zh/g, "z").replace(/ts/g, "c").replace(/ck/g, "k").replace(/tz/g, "c");
  s = s.replace(/ou/g, "u").replace(/oo/g, "u").replace(/x/g, "ks").replace(/w/g, "v").replace(/[qg]/g, "k").replace(/c/g, "k").replace(/z/g, "s").replace(/j/g, "y");
  const first = s[0] || "";
  const rest = s.slice(1).replace(/[aeiouy]/g, "");
  const head = /[aeiou]/.test(first) ? "a" : first;
  s = (head + rest).replace(/(.)\1+/g, "$1");
  return s;
}

export function jaro(a, b) {
  if (a === b) return 1;
  const la = a.length, lb = b.length;
  if (!la || !lb) return 0;
  const range = Math.max(0, Math.floor(Math.max(la, lb) / 2) - 1);
  const ma = new Array(la).fill(false), mb = new Array(lb).fill(false);
  let m = 0;
  for (let i = 0; i < la; i++) {
    const lo = Math.max(0, i - range), hi = Math.min(lb - 1, i + range);
    for (let j = lo; j <= hi; j++) {
      if (!mb[j] && a[i] === b[j]) { ma[i] = mb[j] = true; m++; break; }
    }
  }
  if (!m) return 0;
  let t = 0, k = 0;
  for (let i = 0; i < la; i++) {
    if (!ma[i]) continue;
    while (!mb[k]) k++;
    if (a[i] !== b[k]) t++;
    k++;
  }
  return (m / la + m / lb + (m - t / 2) / m) / 3;
}

export function jaroWinkler(a, b) {
  const j = jaro(a, b);
  if (j < 0.7) return j;
  let p = 0;
  while (p < 4 && p < a.length && p < b.length && a[p] === b[p]) p++;
  return j + p * 0.1 * (1 - j);
}

// Optimal string alignment distance (a transposition counts as one edit).
export function osa(a, b) {
  const la = a.length, lb = b.length;
  if (!la) return lb;
  if (!lb) return la;
  let p2 = new Array(lb + 1).fill(0), p1 = Array.from({ length: lb + 1 }, (_, j) => j), cur = new Array(lb + 1).fill(0);
  for (let i = 1; i <= la; i++) {
    cur[0] = i;
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(p1[j] + 1, cur[j - 1] + 1, p1[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, p2[j - 2] + 1);
      cur[j] = v;
    }
    [p2, p1, cur] = [p1, cur, p2];
  }
  return p1[lb];
}

const SKEL_CACHE = new Map();
function skel(t) {
  let v = SKEL_CACHE.get(t);
  if (v === undefined) { v = skeleton(t); if (SKEL_CACHE.size < 200000) SKEL_CACHE.set(t, v); }
  return v;
}

// Generic corporate words that mean the same ("airlines" and "air", "holdings" and "holding").
const EQUIV = new Map();
for (const group of [["air", "airline", "airlines", "airways", "airway"], ["holding", "holdings"], ["service", "services"], ["industry", "industries"], ["enterprise", "enterprises"], ["company", "companies"], ["bank", "banks", "banco", "banque", "bankasi"], ["group", "groupe", "grupo", "gruppe"], ["international", "intl", "internacional", "internationale"], ["corporation", "corporacion", "corporate"], ["trading", "trade", "traders"], ["shipping", "ship", "ships", "shipments"], ["technology", "technologies", "tech"], ["system", "systems"], ["petroleum", "petrol"]]) for (const w of group) EQUIV.set(w, group[0]);
export function equivClass(t) { return EQUIV.get(t) || t; }

// Canonical transliteration form: spellings of one name that differ only by the usual transliteration habits become equal.
export function canon(tok) {
  if (!/^[a-z]+$/.test(tok)) return tok;
  let s = tok.replace(/^iu/, "yu").replace(/^ia/, "ya").replace(/^ie/, "ye").replace(/^io/, "yo").replace(/^j(?=[aeiou])/, "y");
  // the same Russian letters in French, German and English spellings: Chtchegolev and Shchegolev, Kerimoff and Kerimov, Tchaikovsky and Chaikovsky
  s = s.replace(/schtsch|shtsh|chtch|shtch|shch/g, "sh").replace(/tsch|tch/g, "ch").replace(/(?<=[oe])ff$/, "v");
  s = s.replace(/ph/g, "f").replace(/kh/g, "h").replace(/gh/g, "g").replace(/dh/g, "d").replace(/ck/g, "k").replace(/q/g, "k").replace(/w/g, "v").replace(/ou/g, "u").replace(/oo/g, "u").replace(/ee/g, "i");
  s = s.replace(/(iy|yy|ij)$/, "i").replace(/ey$/, "ei").replace(/y$/, "i").replace(/ii$/, "i");
  s = s.replace(/x/g, "ks").replace(/(.)\1+/g, "$1");
  return s;
}

// Similarity of a query token a to a listed token b, 0 to 1. 1 only for equal tokens.
export function tokSim(a, b) {
  if (a === b) return 1;
  if (a.length > 2 && EQUIV.has(a) && EQUIV.get(a) === EQUIV.get(b)) return 0.96;
  const la = a.length, lb = b.length;
  if (la === 1) return b[0] === a ? 0.72 : 0; // a query initial against a listed token that starts with it
  if (lb === 1) return 0;
  const mn = Math.min(la, lb), mx = Math.max(la, lb);
  // the Arabic article written attached or apart: alassad / assad
  if (mn >= 3 && mx - mn === 2 && ((a.startsWith("al") && a.slice(2) === b) || (b.startsWith("al") && b.slice(2) === a) || (a.startsWith("el") && a.slice(2) === b) || (b.startsWith("el") && b.slice(2) === a))) return 0.97;
  if (mn <= 3) return 0; // short tokens must be equal
  if (mx - mn > Math.max(3, Math.ceil(mx * 0.4))) return 0;
  let best = 0;
  const d = osa(a, b);
  const lim = mx <= 8 ? 2 : mx <= 11 ? 2 : 3;
  if (d <= lim) {
    const jw = jaroWinkler(a, b);
    const pen = mx <= 5 ? 0.07 : mx === 6 ? 0.04 : mx === 7 ? 0.02 : 0;
    best = Math.max(jw - pen, 1 - d / mx - 0.02);
    // a different first letter is a different name, unless one spelling only lacks the first letter of the other
    if (a[0] !== b[0] && !(mx - mn === 1 && (a.slice(1) === b || b.slice(1) === a))) best = Math.min(best - 0.05, 0.78);
    if (mx <= 5) best = Math.min(best, 0.8);
    if (mx <= 8 && d >= 2) best = Math.min(best, 0.78);
  }
  if (mn >= 3 && canon(a) === canon(b)) best = Math.max(best, 0.95);
  const sa = skel(a), sb = skel(b);
  if (sa.length >= 3 && sb.length >= 3 && sa === sb && mn >= 4 && d <= (mn <= 6 ? 1 : Math.floor(mx * 0.4))) best = Math.max(best, Math.min(mn <= 4 ? 0.86 : 0.92, a[0] === b[0] ? 0.92 : 0.88));
  return Math.min(best, 0.985);
}

const FAMILY = {};
for (const w of "ltd limited llc gmbh sarl srl bv ooo pty pvt pte sdn bhd ug mbh ou oue aps lda sl eirl".split(" ")) FAMILY[w] = "private";
for (const w of "inc incorporated corp corporation pllc lllp".split(" ")) FAMILY[w] = "corp";
for (const w of "plc ag sa nv jsc pjsc ojsc cjsc zao oao pao ao spa asa se oyj".split(" ")) FAMILY[w] = "public";
// the explicit legal forms in a token list, as families (unknown forms get their own name)
export function legalForms(tokens) {
  const out = new Set();
  for (const t of tokens) if (LEGAL.has(t) && t !== "co" && t !== "company" && t !== "kk" && t !== "kg") out.add(FAMILY[t] || t);
  return out;
}

export function trigrams(t) {
  const s = `^${t}$`;
  const out = new Set();
  for (let i = 0; i + 3 <= s.length; i++) out.add(s.slice(i, i + 3));
  return out;
}
