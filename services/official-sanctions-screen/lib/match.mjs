// Name matching against the sanctions index.
import { tokenize, coreTokens, tokSim, trigrams, skeleton, translit, hasNonLatinLetters, fold, legalForms, stripTitles, stripVesselPrefix, osa } from "./text.mjs";
import { isRough, roughCandidates, roughTokens } from "./arabic.mjs";

const FUZZY_CACHE = new Map();

// Vocabulary tokens that can stand for query token q, with their similarity.
function fuzzyTokens(S, q) {
  const hit = FUZZY_CACHE.get(q);
  if (hit) return hit;
  const out = new Map();
  if (isRough(q)) {
    // a word written in Arabic script: every listed word with the same consonants
    for (const sk of roughCandidates(q)) for (const vi of [...(S.skelMap.get(sk) || []), ...(S.skelShort.get(sk) || [])]) out.set(S.vocab[vi], 0.88);
    if (FUZZY_CACHE.size > 20000) FUZZY_CACHE.clear();
    FUZZY_CACHE.set(q, out);
    return out;
  }
  if (S.postings.has(q)) out.set(q, 1);
  if (!/^\d+$/.test(q) && q.length >= 3) {
    const g = trigrams(q);
    const counts = new Map();
    for (const x of g) {
      const p = S.tri.get(x);
      if (!p || p.length > 12000) continue;
      for (const vi of p) counts.set(vi, (counts.get(vi) || 0) + 1);
    }
    const need = Math.max(2, Math.ceil(0.34 * g.size));
    let evals = 0;
    const tryTok = (vi) => {
      const t = S.vocab[vi];
      if (out.has(t)) return;
      const s = tokSim(q, t);
      if (s >= 0.8) out.set(t, s);
    };
    for (const [vi, c] of counts) {
      if (c < need) continue;
      if (++evals > 900) break;
      tryTok(vi);
    }
    if (q.length >= 4) for (const vi of S.skelMap.get(skeleton(q)) || []) { if (++evals > 1400) break; tryTok(vi); }
  }
  if (FUZZY_CACHE.size > 20000) FUZZY_CACHE.clear();
  FUZZY_CACHE.set(q, out);
  return out;
}

const PATRO = /(ovich|evich|ievich|ovitch|ovna|evna|ievna|yevich|ovych|ivna|ivich|yevna)$/;
const tokSimMemo = new Map();
function sim(a, b) {
  if (a === b) return 1;
  const k = a + "|" + b;
  let v = tokSimMemo.get(k);
  if (v === undefined) {
    v = isRough(a) ? (roughCandidates(a).includes(skeleton(b)) ? 0.88 : 0) : tokSim(a, b);
    if (tokSimMemo.size > 200000) tokSimMemo.clear();
    tokSimMemo.set(k, v);
  }
  return v;
}

// Weighted alignment of query tokens against candidate tokens.
const ROUGH_W = new Map();
// How rare the word behind a rough token is: the median weight of the listed words it can stand for.
function roughWeight(S, q) {
  let w = ROUGH_W.get(q);
  if (w === undefined) {
    const ws = Array.from(fuzzyTokens(S, q).keys()).slice(0, 60).map((t) => S.weight(t)).sort((a, b) => a - b);
    w = ws.length ? ws[Math.floor(ws.length / 2)] : 0.5;
    if (ROUGH_W.size > 20000) ROUGH_W.clear();
    ROUGH_W.set(q, w);
  }
  return w;
}

export function align(S, qTok, vTok) {
  const qw = qTok.map((t) => (isRough(t) ? roughWeight(S, t) : S.weight(t)));
  const vw = vTok.map((t) => S.weight(t));
  const pairs = [];
  for (let i = 0; i < qTok.length; i++) for (let j = 0; j < vTok.length; j++) {
    const s = sim(qTok[i], vTok[j]);
    if (s >= 0.6) pairs.push([i, j, s, s * (qw[i] + vw[j])]);
  }
  pairs.sort((a, b) => b[3] - a[3] || b[2] - a[2]);
  const usedQ = new Array(qTok.length).fill(-1), usedV = new Array(vTok.length).fill(-1);
  const simQ = new Array(qTok.length).fill(0), simV = new Array(vTok.length).fill(0);
  for (const [i, j, s] of pairs) {
    if (usedQ[i] >= 0 || usedV[j] >= 0) continue;
    usedQ[i] = j; usedV[j] = i; simQ[i] = s; simV[j] = s;
  }
  let sq = 0, tq = 0, sv = 0, tv = 0;
  for (let i = 0; i < qTok.length; i++) { sq += qw[i] * simQ[i]; tq += qw[i]; }
  for (let j = 0; j < vTok.length; j++) { sv += vw[j] * simV[j]; tv += vw[j]; }
  const covQ = tq ? sq / tq : 0;
  let covV = tv ? sv / tv : 0;
  // listed words the query lacks: a patronymic does not count, any other word does, by its weight
  let mV = 0, uV = 0;
  for (let j = 0; j < vTok.length; j++) {
    if (simV[j] > 0) mV += vw[j] * simV[j];
    else if (!PATRO.test(vTok[j]) || vTok[j].length <= 6) uV += vw[j];
  }
  const r = mV + uV > 0 ? uV / (mV + uV) : 0;
  const F = covQ * (1 - 0.9 * r);
  let minHigh = 1;
  for (let i = 0; i < qTok.length; i++) if (qw[i] >= 0.3) minHigh = Math.min(minHigh, simQ[i]);
  const allEqual = qTok.length === vTok.length && simQ.every((s) => s === 1);
  // the same name with one letter wrong in one word: every other word is the listed word, the one word differs by a single edit
  let oneTypo = false;
  if (qTok.length >= 2 && qTok.length === vTok.length) {
    let bad = -1, nbad = 0;
    for (let i = 0; i < qTok.length; i++) if (simQ[i] < 0.97) { nbad++; bad = i; }
    if (nbad === 1 && simQ[bad] > 0 && qTok[bad].length >= 4 && !isRough(qTok[bad])) oneTypo = osa(qTok[bad], vTok[usedQ[bad]]) === 1;
  }
  let exactW = 0;
  for (let i = 0; i < qTok.length; i++) if (simQ[i] >= 0.97) exactW += qw[i];
  const extra = vTok.filter((_, j) => simV[j] === 0 && !(PATRO.test(vTok[j]) && vTok[j].length > 6)).length;
  return { F, covQ, covV, minHigh, allEqual, oneTypo, exactW, r, extra, uV, mV, qW: tq, nq: qTok.length, nv: vTok.length, simQ };
}

const LIST_ORDER = { OFAC_SDN: 0, UN: 1, UK: 2, EU: 3, OFAC_CONS: 4, CA: 5 };

// Token repairs: "alassad" for "al assad", "sharifitehrani" for "sharifi tehrani".
function repairVariants(S, toks) {
  const out = [];
  const joined = [];
  let jc = false;
  for (let i = 0; i < toks.length; i++) {
    const a = toks[i], b = toks[i + 1];
    if (b !== undefined && S.postings.has(a + b) && (a.length <= 4 || b.length <= 4 || !S.postings.has(a) || !S.postings.has(b))) { joined.push(a + b); i++; jc = true; }
    else joined.push(a);
  }
  if (jc) out.push(joined);
  let sc = false;
  const split = [];
  for (const t of toks) {
    if (t.length >= 7 && !S.postings.has(t) && /^[a-z]+$/.test(t)) {
      let best = null;
      for (let k = 2; k <= t.length - 3; k++) {
        const x = t.slice(0, k), y = t.slice(k);
        if (k === 2 && x !== "al" && x !== "el") continue;
        if (S.postings.has(x) && S.postings.has(y)) { const sc2 = Math.min(x.length, y.length); if (!best || sc2 > best[2]) best = [x, y, sc2]; }
      }
      if (best) { split.push(best[0], best[1]); sc = true; continue; }
    }
    split.push(t);
  }
  if (sc) out.push(split);
  return out;
}

// Finds the entries whose names resemble the query. Returns candidates sorted best first.
export function matchNames(S, text, ctx = {}, opts = {}) {
  const raw = String(text ?? "");
  const variants = [];
  const toks = tokenize(raw);
  if (toks.length) variants.push({ tok: toks, via: "name" });
  const bare = stripTitles(toks);
  if (bare.length !== toks.length) variants.push({ tok: bare, via: "name" });
  const hull = stripVesselPrefix(bare);
  if (hull.length !== bare.length) variants.push({ tok: hull, via: "name" });
  if (hasNonLatinLetters(raw)) {
    const tr = tokenize(translit(raw));
    if (tr.length) variants.push({ tok: tr, via: "translit" });
  }
  const arabic = roughTokens(toks);
  if (arabic) {
    variants.push({ tok: arabic.tokens, via: "arabic", info: arabic.info });
    // "Nasr Allah" and "Nasrallah", "Abd al-Rahman" and "Abdulrahman": a word with the article is also tried joined to the word before it
    const merged = [];
    let any = false;
    for (const t of toks) {
      if (merged.length && t.length >= 4 && t.startsWith("ال") && /[\u0600-\u06ff]/.test(merged[merged.length - 1])) { merged[merged.length - 1] += t; any = true; }
      else merged.push(t);
    }
    if (any) { const mr = roughTokens(merged); if (mr) variants.push({ tok: mr.tokens, via: "arabic", info: mr.info }); }
  }
  for (const rv of repairVariants(S, toks)) variants.push({ tok: rv, via: "repair" });
  const best = new Map(); // entry -> candidate
  for (const qv of variants) {
    const qCore = coreTokens(qv.tok, true);
    if (!qCore.length) continue;
    const qForms = legalForms(qv.tok);
    const per = qCore.map((q) => fuzzyTokens(S, q));
    const tally = new Map();
    for (let k = 0; k < qCore.length; k++) {
      const wq = S.weight(qCore[k]);
      for (const [t, s] of per[k]) {
        const p = S.postings.get(t);
        if (!p) continue;
        for (const v of p) tally.set(v, (tally.get(v) || 0) + wq * s);
      }
    }
    const ranked = Array.from(tally.entries()).sort((a, b) => b[1] - a[1]).slice(0, opts.limit || 220);
    for (const [v] of ranked) {
      const e = S.vEntry[v];
      const kind = S.vKind[v];
      const al = align(S, qCore, S.vCore[v]);
      let score = al.F;
      if (qv.via === "translit") score = Math.min(score, 0.96);
      // consonants alone: a match for review when the words carry enough of them, a near name otherwise
      if (qv.via === "arabic") score = Math.min(score, qv.info >= 7 ? 0.88 : 0.84);
      // a repaired spelling that lines up word for word with a listed name is as good as the listed spelling; anything less stays a near name
      if (qv.via === "repair") score = Math.min(score, al.allEqual ? 0.95 : 0.84);
      // a single query word only identifies a listing that is that one word (or a name with only generic extras)
      if (qCore.length === 1 && S.vCore[v].length > 1 && al.nv > 1 && score < 0.99) score = Math.min(score, 0.8);
      const qf = qForms, vf = legalForms(S.vAll[v]);
      if (qf.size && vf.size && ![...qf].some((x) => vf.has(x))) score = Math.min(score - 0.06, 0.88);
      if (al.minHigh < 0.84 && score > 0.84) score = 0.84;
      // one wrong letter in a name that is otherwise the listed name: a near match for review
      // (the words that are right must be rare ones: "Ming Chen" is not a near match of "Ting Chen")
      if (al.oneTypo && al.exactW >= 0.8 && qv.via === "name" && score < 0.86 && score >= 0.6) score = 0.86;
      // an initial in place of a given name identifies nobody: review, never a certain match
      const initialUsed = qCore.some((x) => x.length === 1 && !S.vCore[v].includes(x));
      if (initialUsed && score > 0.88) { score = 0.88; }
      // every word of a two-word or longer query is in a longer listed name: not a match, but a person should look
      let partial = false, shortened = false;
      if (qv.via !== "repair" && qCore.length >= 2 && al.covQ >= 0.95 && al.minHigh >= 0.92 && al.extra >= 1 && al.extra <= 2 && (kind === 0 || kind === 1 || kind === 4) && score < 0.72) {
        score = 0.78 - 0.03 * al.extra; partial = true;
      }
      // a shortened listed name: every word given is in the listed name, the words given are rare ones and the listed name adds only a few more
      if (qv.via !== "repair" && qCore.length >= 2 && al.covQ >= 0.97 && al.minHigh >= 0.95 && al.qW >= 1.3 && al.extra >= 1 && al.extra <= 3 && al.uV <= 2.2 && (kind === 0 || kind === 1 || kind === 4) && score < 0.86) {
        score = 0.86; partial = true; shortened = true;
      }
      const full = tokenize(raw).join(" ") === S.vAll[v].join(" ") || (qv.tok.join(" ") === S.vAll[v].join(" "));
      if (full && kind !== 2 && kind !== 5) score = 1;
      let note = initialUsed ? "initial instead of a given name" : "";
      if (kind === 2) {
        // a weak a.k.a. is still an alias on the list: an exact one that is not a bare common word is a match for review, the rest are only possible matches
        const distinctive = full && (S.vCore[v].length >= 2 || (S.vCore[v][0].length >= 4 && (S.df.get(S.vCore[v][0]) || 0) <= 3));
        score = distinctive && score >= 0.99 ? 0.88 : Math.min(score, 0.84);
        note = "weak alias";
      }
      if (kind === 5) { score = Math.min(score, 0.93); note = "given and family name only"; }
      const cur = best.get(e);
      if (!cur || score > cur.score || (score === cur.score && kind < cur.kind)) {
        best.set(e, { entry: e, score, kind, variant: v, via: qv.via, oneTypo: al.oneTypo, exactW: al.exactW, exact: full || al.allEqual, covQ: al.covQ, covV: al.covV, nq: al.nq, nv: al.nv, note, partial, shortened, extra: al.extra });
      }
    }
  }
  let out = Array.from(best.values());
  // context: birth year and country from the question
  for (const c of out) {
    const e = S.entries[c.entry];
    if (ctx.years && ctx.years.size && S.dobYears[c.entry].size) {
      let ok = false;
      for (const y of ctx.years) if (S.dobYears[c.entry].has(y)) ok = true;
      c.dob = ok ? "match" : "mismatch";
      c.preScore = c.score;
      if (!ok) { c.score = Math.min(c.score, 0.84); c.note = c.note ? c.note + "; birth year differs" : "birth year differs"; }
      else c.score = Math.min(1, c.score + 0.02);
    }
    if (ctx.country && S.ctry[c.entry].size && S.lists[e.l].code !== "EU") {
      c.country = S.ctry[c.entry].has(ctx.country) ? "match" : "mismatch";
      if (c.country === "mismatch") c.score = Math.max(0, c.score - 0.05);
    }
    c.type = e.t;
  }
  if (ctx.entityLike) for (const c of out) if (c.type === "p") c.score = Math.max(0, c.score - 0.08); else if (c.type === "v" || c.type === "a") c.score = Math.max(0, c.score - 0.12);
  out = out.filter((c) => c.score >= (opts.floor ?? 0.62));
  out.sort((a, b) => b.score - a.score || (a.kind === 0 ? 0 : 1) - (b.kind === 0 ? 0 : 1) || LIST_ORDER[S.lists[S.entries[a.entry].l].code] - LIST_ORDER[S.lists[S.entries[b.entry].l].code]);
  return out;
}

// Exact lookups for wallet addresses, IMO numbers and identity document numbers.
export function lookupIds(S, text) {
  const hits = [];
  const t = String(text ?? "");
  const seen = new Set();
  const push = (entry, by, ref) => { const k = entry + by; if (!seen.has(k)) { seen.add(k); hits.push({ entry, by, ref, score: 1, kind: 0, exact: true }); } };
  for (const m of t.matchAll(/\b0x[a-fA-F0-9]{40}\b/g)) for (const e of S.addrMap.get(m[0].toLowerCase()) || []) push(e, "address", m[0]);
  for (const m of t.matchAll(/\b(?:bc1[a-z0-9]{20,70}|[13][a-km-zA-HJ-NP-Z1-9]{25,34}|T[1-9A-HJ-NP-Za-km-z]{33}|r[1-9A-HJ-NP-Za-km-z]{24,34}|X[1-9A-HJ-NP-Za-km-z]{33}|[LM][a-km-zA-HJ-NP-Z1-9]{26,33}|[48][0-9AB][1-9A-HJ-NP-Za-km-z]{93}|[1-9A-HJ-NP-Za-km-z]{32,44}|[a-z0-9]{40,64})\b/g)) {
    for (const e of S.addrMap.get(m[0]) || []) push(e, "address", m[0]);
  }
  for (const m of t.matchAll(/\bIMO\s*:?\s*(\d{7})\b/gi)) for (const e of S.imoMap.get(m[1]) || []) push(e, "imo", m[1]);
  const bare = t.trim();
  if (/^\d{7}$/.test(bare)) for (const e of S.imoMap.get(bare) || []) push(e, "imo", bare);
  const flat = bare.replace(/[^A-Za-z0-9]/g, "").toLowerCase();
  if (flat.length >= 7 && flat.length <= 24 && /\d/.test(flat) && /^[A-Za-z0-9 .\-/]+$/.test(bare) && !/^\d{7}$/.test(bare)) {
    for (const e of S.idMap.get(flat) || []) push(e, "id", bare);
  }
  return hits;
}

export { fold };
