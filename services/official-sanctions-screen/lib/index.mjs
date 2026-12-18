// Loads the sanctions index and builds the search structures in memory.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { tokenize, coreTokens, trigrams, skeleton, GENERIC } from "./text.mjs";

const KIND = { s: 1, w: 2, o: 3, f: 4, p: 1 };
const PARTICLES = new Set("al el abu abd abdul abdel abdal bin ben ibn sayyid sayed seyyed sheikh sheik haji hajji mullah mulla sidi ould ag".split(" "));
const SHORT = 5; // given name and family name only, for a listed person with more given names

export function readIndex(path) {
  const buf = readFileSync(path);
  return JSON.parse(path.endsWith(".gz") ? gunzipSync(buf).toString("utf8") : buf.toString("utf8"));
}

const EXTRA_COUNTRIES = ["usa", "us", "united states", "united states of america", "america", "uk", "united kingdom", "britain", "great britain", "england", "uae", "united arab emirates", "russia", "russian federation", "south korea", "north korea", "korea", "iran", "syria", "china", "hong kong", "taiwan", "vietnam", "laos", "burma", "myanmar", "turkey", "turkiye", "cyprus", "malta", "estonia", "latvia", "lithuania", "germany", "france", "italy", "spain", "netherlands", "switzerland", "singapore", "india", "pakistan", "ukraine", "belarus", "venezuela", "cuba", "nigeria", "kenya", "south africa", "brazil", "mexico", "canada", "australia", "japan", "israel", "lebanon", "iraq", "libya", "yemen", "sudan", "somalia", "afghanistan", "kazakhstan", "uzbekistan", "georgia", "armenia", "azerbaijan", "moldova", "serbia", "bulgaria", "romania", "poland", "czechia", "czech republic", "hungary", "austria", "belgium", "luxembourg", "ireland", "portugal", "greece", "norway", "sweden", "denmark", "finland", "iceland", "thailand", "malaysia", "indonesia", "philippines", "bangladesh", "sri lanka", "nepal", "egypt", "morocco", "algeria", "tunisia", "saudi arabia", "qatar", "kuwait", "bahrain", "oman", "jordan"];
const NATION_WORDS = "russian russia iranian iran syrian syria korean korea north south chinese china belarusian belarus venezuelan venezuela cuban cuba afghan afghanistan iraqi iraq libyan libya yemeni yemen sudanese sudan somali somalia lebanese lebanon ukrainian ukraine myanmar burmese burma turkish turkey emirati uae arab arabia saudi hong kong".split(" ");

export function makeWeight(N, df, countryWords) {
  const lnN = Math.log(N + 1);
  const weightCache = new Map();
  return function weight(t) {
    let w = weightCache.get(t);
    if (w !== undefined) return w;
    const d = df.get(t) || 0;
    w = d === 0 ? 0.92 : Math.max(0.12, Math.log((N + 1) / (d + 0.5)) / lnN);
    if (t.length === 1) w = 0.1;
    if (GENERIC.has(t) || countryWords.has(t)) w = Math.min(w, 0.22);
    if (/(ovich|evich|ievich|ovitch|ovna|evna|ievna|yevich|ovych|ivna|ivich|yevna)$/.test(t) && t.length > 6) w = Math.min(w, 0.25);
    weightCache.set(t, w);
    return w;
  };
}

export function buildSearch(raw) {
  const { lists, entries } = raw;
  const vEntry = [], vKind = [], vCore = [], vAll = [], vDisp = [];
  const df = new Map(); // by entry
  const postings = new Map(); // token -> variant ids (core tokens)
  const addrMap = new Map(), imoMap = new Map(), idMap = new Map();
  const dobYears = new Array(entries.length);
  const ctry = new Array(entries.length);
  const countryWords = new Set(NATION_WORDS);
  const countryPhrases = new Set(EXTRA_COUNTRIES);

  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const seenSet = new Map();
    const entryTokens = new Set();
    const names = [[e.n, 0]];
    for (const a of e.al || []) names.push([a[0], KIND[a[1]] ?? 1]);
    if (e.t === "p") {
      // "KHAMIS, Imad Mohammad Deeb" also answers to "Imad Khamis"
      for (const [disp, kind] of names.slice()) {
        if (kind === 2 || kind === 3) continue;
        const m = disp.match(/^([^,]+),\s*(.+)$/);
        if (m) {
          const given = tokenize(m[2]), fam = tokenize(m[1]);
          if (given.length >= 2 && fam.length >= 1 && fam.length <= 3) {
            const lead = PARTICLES.has(given[0]) && given.length >= 3 ? given.slice(0, 2).join(" ") : given[0];
            names.push([`${lead} ${fam.join(" ")}`, SHORT, disp]);
          }
        } else {
          const all = tokenize(disp);
          if (all.length >= 3 && all.length <= 5 && kind === 0) names.push([`${all[0]} ${all[all.length - 1]}`, SHORT, disp]);
        }
      }
    }
    for (const [disp, kind, origin] of names) {
      const all = tokenize(disp);
      if (!all.length) continue;
      const core = coreTokens(all);
      const key = core.slice().sort().join(" ") + "|" + (kind === 3 ? "o" : "");
      const rank = (k) => (k === 0 || k === 1 || k === 4 ? 3 : k === 5 ? 2 : k === 2 ? 1 : 3);
      if (seenSet.has(key)) {
        const prev = seenSet.get(key);
        if (rank(kind) > rank(vKind[prev])) { vKind[prev] = kind; vDisp[prev] = origin || disp; }
        continue;
      }
      const vid = vEntry.length;
      seenSet.set(key, vid);
      vEntry.push(i); vKind.push(kind); vCore.push(core); vAll.push(all); vDisp.push(origin || disp);
      for (const t of new Set(core)) {
        let p = postings.get(t);
        if (!p) { p = []; postings.set(t, p); }
        p.push(vid);
        entryTokens.add(t);
      }
    }
    for (const t of entryTokens) df.set(t, (df.get(t) || 0) + 1);
    // context data
    const years = new Set();
    for (const d of e.dob || []) for (const m of String(d).matchAll(/\b(1[89]\d\d|20[0-2]\d)\b/g)) years.add(Number(m[1]));
    dobYears[i] = years;
    const c = new Set();
    for (const v of [...(e.nat || []), ...(e.co || [])]) { const f = tokenize(v).join(" "); if (f) { c.add(f); if (!/\d/.test(f) && f.split(" ").length <= 4) countryPhrases.add(f); for (const w of f.split(" ")) if (w.length > 3) countryWords.add(w); } }
    ctry[i] = c;
    for (const [cur, addr] of e.cx || []) {
      const k = /^0x/i.test(addr) ? addr.toLowerCase() : addr;
      let a = addrMap.get(k); if (!a) { a = []; addrMap.set(k, a); } if (!a.includes(i)) a.push(i);
    }
    for (const m of e.imo || []) { let a = imoMap.get(m); if (!a) { a = []; imoMap.set(m, a); } if (!a.includes(i)) a.push(i); }
    for (const id of e.ids || []) {
      const num = String(id[1] || "").replace(/[^A-Za-z0-9]/g, "").toLowerCase();
      if (num.length >= 6 && /\d/.test(num) && !/^(secondary|additional|gender|website)/i.test(id[0])) {
        let a = idMap.get(num); if (!a) { a = []; idMap.set(num, a); } if (!a.includes(i)) a.push(i);
      }
    }
  }

  const weight = makeWeight(entries.length, df, countryWords);

  // vocabulary for fuzzy token lookup
  const vocab = Array.from(postings.keys());
  const tri = new Map();
  const vocabTri = new Array(vocab.length);
  const skelMap = new Map();
  const skelShort = new Map(); // three-letter words, for names written in Arabic script
  for (let i = 0; i < vocab.length; i++) {
    const t = vocab[i];
    if (/^\d+$/.test(t)) continue;
    const g = trigrams(t);
    vocabTri[i] = g.size;
    for (const x of g) { let a = tri.get(x); if (!a) { a = []; tri.set(x, a); } a.push(i); }
    if (t.length >= 4) { const s = skeleton(t); let a = skelMap.get(s); if (!a) { a = []; skelMap.set(s, a); } a.push(i); }
    else if (t.length === 3 && /^[a-z]+$/.test(t)) { const s = skeleton(t); let a = skelShort.get(s); if (!a) { a = []; skelShort.set(s, a); } a.push(i); }
  }

  return { lists, entries, vEntry, vKind, vCore, vAll, vDisp, postings, df, weight, vocab, tri, vocabTri, skelMap, skelShort, addrMap, imoMap, idMap, dobYears, ctry, countryWords, countryPhrases, built_at: raw.built_at };
}
