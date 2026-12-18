// Arabic-script and Persian-script names meet Latin list names through their consonants.
// Short vowels are not written in Arabic script, and Latin spellings differ in them (Qasem, Qasim, Kassem), so a word is reduced to
// the same consonant skeleton text.mjs gives Latin spellings and compared on that. A token that stands for such a word starts with "~"
// and lists the skeletons it can have, separated by "|".

export function hasArabicScript(s) { return /[\u0600-\u06ff]/.test(s); }

const CONS = {
  "ب": ["b", "p"], "پ": ["p"], "ت": ["t"], "ث": ["t"], "چ": ["k"], "ح": ["h"], "خ": ["h"], "د": ["d"], "ذ": ["d", "s"], "ر": ["r"], "ز": ["s"], "ژ": ["s"],
  "س": ["s"], "ش": ["s"], "ص": ["s"], "ض": ["d", "s"], "ط": ["t"], "ظ": ["s"], "غ": ["k"], "ف": ["f", "v"], "ق": ["k"], "ک": ["k"], "گ": ["k"],
  "ل": ["l"], "م": ["m"], "ن": ["n"], "ں": ["n"],
};
const MAX_CANDIDATES = 8;

// The skeletons one Arabic-script word can have, as strings in the space of skeleton() in text.mjs.
function skeletonsOf(word) {
  const letters = Array.from(word);
  let combos = [""];
  const push = (opts) => {
    const next = [];
    for (const c of combos) for (const o of opts) { next.push(c + o); if (next.length >= MAX_CANDIDATES * 3) break; }
    combos = next;
  };
  let first = true;
  for (let i = 0; i < letters.length; i++) {
    const ch = letters[i];
    const last = i === letters.length - 1;
    if (ch === "ا" || ch === "ع" || ch === "ء") { if (first) push(["a"]); first = false; continue; }
    let opts;
    if (CONS[ch]) opts = CONS[ch];
    else if (ch === "ج") opts = first ? ["y", "k"] : ["", "k"];
    else if (ch === "ه" || ch === "ھ" || ch === "ہ") opts = last && !first ? ["", "h"] : ["h"];
    else if (ch === "و") opts = first ? ["v", "a"] : ["", "v"];
    else if (ch === "ی") opts = first ? ["y"] : [""];
    else continue;
    first = false;
    push(opts);
  }
  const out = new Set();
  for (const c of combos) { const s = c.replace(/(.)\1+/g, "$1"); if (s.length >= 2) out.add(s); }
  return Array.from(out).slice(0, MAX_CANDIDATES);
}

// "~sk1|sk2" for an Arabic-script token, or null when it cannot be reduced.
export function roughToken(tok) {
  if (!hasArabicScript(tok) || /[a-z]/.test(tok)) return null;
  let sk = skeletonsOf(tok);
  // the article "al" is written attached to the word
  if (tok.length >= 5 && tok.startsWith("ال")) sk = Array.from(new Set(sk.concat(skeletonsOf(tok.slice(2))))).slice(0, MAX_CANDIDATES + 4);
  return sk.length ? "~" + sk.join("|") : null;
}

export function isRough(t) { return t.charCodeAt(0) === 126; }
export function roughCandidates(t) { return t.slice(1).split("|"); }

// The query tokens with each Arabic-script word turned into a rough token, and how much the consonants say in all (the longest skeleton
// of each word, added up). Returns null when nothing is Arabic.
export function roughTokens(tokens) {
  let any = false;
  let info = 0;
  const out = [];
  for (const t of tokens) {
    const r = roughToken(t);
    if (r) { any = true; out.push(r); info += Math.max(...roughCandidates(r).map((x) => x.length)); } else out.push(t);
  }
  return any ? { tokens: out, info } : null;
}
