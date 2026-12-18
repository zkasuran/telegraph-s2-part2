// A prepared copy of the search structures: written once at build time, read in a fraction of the time the index takes to build.
// serialize(S) -> plain JSON-able object; revive(obj) -> the same S the matcher uses. test/prepared.test.mjs checks that both give identical answers.
import { makeWeight } from "./index.mjs";
import { trigrams, skeleton } from "./text.mjs";

const FORMAT = 2;

function csr(lists) {
  const off = new Array(lists.length + 1);
  const data = [];
  off[0] = 0;
  for (let i = 0; i < lists.length; i++) { for (const x of lists[i]) data.push(x); off[i + 1] = data.length; }
  return { off, data };
}

export function serialize(S) {
  const tokens = [];
  const tid = new Map();
  const id = (t) => { let v = tid.get(t); if (v === undefined) { v = tokens.length; tid.set(t, v); tokens.push(t); } return v; };
  const V = S.vEntry.length;
  const core = csr(Array.from({ length: V }, (_, v) => S.vCore[v].map(id)));
  const all = csr(Array.from({ length: V }, (_, v) => S.vAll[v].map(id)));
  // display name of each variant: -1 is the primary name, k the alias k of its entry
  const src = new Array(V);
  for (let v = 0; v < V; v++) {
    const e = S.entries[S.vEntry[v]];
    const d = S.vDisp[v];
    if (d === e.n) src[v] = -1;
    else { const k = (e.al || []).findIndex((a) => a[0] === d); if (k < 0) throw new Error(`display of variant ${v} is not a name of its entry`); src[v] = k; }
  }
  const vocab = S.vocab.map(id);
  const post = csr(S.vocab.map((t) => S.postings.get(t)));
  const df = S.vocab.map((t) => S.df.get(t) || 0);
  const mapPairs = (m) => Array.from(m.entries());
  return {
    format: FORMAT, built_at: S.built_at, lists: S.lists, entries: S.entries,
    tokens, vEntry: Array.from(S.vEntry), vKind: Array.from(S.vKind), vSrc: src,
    coreOff: core.off, coreData: core.data, allOff: all.off, allData: all.data,
    vocab, postOff: post.off, postData: post.data, df,
    addr: mapPairs(S.addrMap), imo: mapPairs(S.imoMap), idn: mapPairs(S.idMap),
    dob: S.dobYears.map((s) => (s.size ? Array.from(s) : 0)),
    ctry: S.ctry.map((s) => (s.size ? Array.from(s) : 0)),
    countryWords: Array.from(S.countryWords), countryPhrases: Array.from(S.countryPhrases),
  };
}

export function revive(p) {
  if (p.format !== FORMAT) throw new Error("prepared index format " + p.format);
  const { tokens, entries } = p;
  const V = p.vEntry.length;
  const vCore = new Array(V), vAll = new Array(V);
  for (let v = 0; v < V; v++) {
    const c = new Array(p.coreOff[v + 1] - p.coreOff[v]);
    for (let i = p.coreOff[v], j = 0; i < p.coreOff[v + 1]; i++, j++) c[j] = tokens[p.coreData[i]];
    vCore[v] = c;
    const a = new Array(p.allOff[v + 1] - p.allOff[v]);
    for (let i = p.allOff[v], j = 0; i < p.allOff[v + 1]; i++, j++) a[j] = tokens[p.allData[i]];
    vAll[v] = a;
  }
  const dispOf = (v) => { const s = p.vSrc[v]; const e = entries[p.vEntry[v]]; return s < 0 ? e.n : e.al[s][0]; };
  const dispProxy = new Proxy([], { get: (_, k) => (k === "length" ? V : typeof k === "string" && /^\d+$/.test(k) ? dispOf(Number(k)) : undefined) });
  const vocab = p.vocab.map((i) => tokens[i]);
  const postData = Int32Array.from(p.postData);
  const postings = new Map();
  const df = new Map();
  for (let i = 0; i < vocab.length; i++) { postings.set(vocab[i], postData.subarray(p.postOff[i], p.postOff[i + 1])); df.set(vocab[i], p.df[i]); }
  const tri = new Map();
  const vocabTri = new Array(vocab.length);
  const skelMap = new Map();
  const skelShort = new Map();
  const triLists = new Map();
  for (let i = 0; i < vocab.length; i++) {
    const t = vocab[i];
    if (/^\d+$/.test(t)) continue;
    const g = trigrams(t);
    vocabTri[i] = g.size;
    for (const x of g) { let a = triLists.get(x); if (!a) { a = []; triLists.set(x, a); } a.push(i); }
    if (t.length >= 4) { const s = skeleton(t); let a = skelMap.get(s); if (!a) { a = []; skelMap.set(s, a); } a.push(i); }
    else if (t.length === 3 && /^[a-z]+$/.test(t)) { const s = skeleton(t); let a = skelShort.get(s); if (!a) { a = []; skelShort.set(s, a); } a.push(i); }
  }
  for (const [k, a] of triLists) tri.set(k, a);
  const countryWords = new Set(p.countryWords);
  const weight = makeWeight(entries.length, df, countryWords);
  return {
    lists: p.lists, entries, vEntry: Int32Array.from(p.vEntry), vKind: Uint8Array.from(p.vKind), vCore, vAll, vDisp: dispProxy, postings, df, weight, vocab, tri, vocabTri, skelMap, skelShort,
    addrMap: new Map(p.addr), imoMap: new Map(p.imo), idMap: new Map(p.idn),
    dobYears: p.dob.map((a) => new Set(a || [])), ctry: p.ctry.map((a) => new Set(a || [])), countryWords, countryPhrases: new Set(p.countryPhrases), built_at: p.built_at,
  };
}
