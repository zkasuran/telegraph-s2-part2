// Fresh-input evaluation of the screening miner. The inputs are made here from the official lists (positives, spelling variants)
// and from names that are not on them (negatives). Nothing in it comes from the evaluation pool or from any scorer.
//   node test/eval_fresh.mjs [--seed N] [--n N] [--show N]
import { readIndex, buildSearch } from "../lib/index.mjs";
import { screen } from "../lib/answer.mjs";
import { tokenize, fold, coreTokens } from "../lib/text.mjs";

const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, arr) => (x.startsWith("--") ? [...a, [x.slice(2), arr[i + 1] ?? true]] : a), []));
const N = Number(args.n || 300);
const SHOW = Number(args.show || 6);
let seed = Number(args.seed || 7);
function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
const pick = (a) => a[Math.floor(rnd() * a.length)];
function sample(a, n) { const c = a.slice(); const out = []; while (out.length < n && c.length) out.push(c.splice(Math.floor(rnd() * c.length), 1)[0]); return out; }

const S = buildSearch(readIndex(process.env.INDEX_PATH || new URL("../data/index.json.gz", import.meta.url).pathname));
const E = S.entries;
const exactSet = new Set();
for (let v = 0; v < S.vAll.length; v++) { exactSet.add(S.vAll[v].slice().sort().join(" ")); if (S.vKind[v] === 5) exactSet.add(S.vAll[v].slice().sort().join(" ")); }

const latin = (s) => /^[\p{Script=Latin}\d\s,.'’()&/\-]+$/u.test(s);
const lastFirst = (n) => { const m = n.match(/^([^,]+),\s*(.+)$/); return m ? `${m[2]} ${m[1]}` : n; };

function typo(token) {
  if (token.length < 6) return token;
  const i = 1 + Math.floor(rnd() * (token.length - 2));
  const k = Math.floor(rnd() * 4);
  const alpha = "abcdefghijklmnopqrstuvwxyz";
  if (k === 0) return token.slice(0, i) + pick(alpha.split("")) + token.slice(i + 1);
  if (k === 1) return token.slice(0, i) + token.slice(i + 1);
  if (k === 2) return token.slice(0, i) + pick(alpha.split("")) + token.slice(i);
  return token.slice(0, i) + token[i + 1] + token[i] + token.slice(i + 2);
}

const cases = [];
const add = (cat, query, expect, extra = {}) => cases.push({ cat, query, expect, ...extra });

const prim = E.filter((e) => latin(e.n));
for (const e of sample(prim, N)) add("exact primary", e.n, true);
for (const e of sample(E.filter((x) => x.al.some((a) => a[1] === "s" && latin(a[0]))), N)) { const a = pick(e.al.filter((x) => x[1] === "s" && latin(x[0]))); add("strong alias", a[0], true); }
for (const e of sample(prim.filter((x) => x.t === "p" && x.n.includes(",")), N)) add("person First Last", lastFirst(e.n), true);
const asciiUp = (s) => s.normalize("NFD").replace(/\p{M}+/gu, "").toUpperCase().replace(/[^A-Z0-9 ]/g, "");
for (const e of sample(prim.filter((x) => x.t === "p" && x.n.includes(",")), N)) { const [l, f] = e.n.split(/,\s*/); add("person upper no punctuation", asciiUp(`${l} ${f}`), true); }
for (const e of sample(prim.filter((x) => x.t === "p" && /^[^,]+,\s*\S+\s+\S+/.test(x.n)), N)) { const [l, rest] = e.n.split(/,\s*/); const f = rest.split(/\s+/)[0]; add("person middle name dropped", `${f} ${l}`, true, { note: e.n }); }
for (const e of sample(prim.filter((x) => tokenize(x.n).some((t) => t.length >= 6)), N)) {
  const t = tokenize(e.n);
  const idx = t.map((x, i) => [x, i]).filter(([x]) => x.length >= 6);
  const [tok, i] = pick(idx);
  const q = t.slice(); q[i] = typo(tok);
  if (fold(q.join(" ")) !== fold(e.n)) add("one-letter typo", q.join(" "), true, { note: e.n });
}
// a listed entity name with its first or last word left out, kept only when the words left are rare enough to name it
for (const e of sample(prim.filter((x) => x.t === "e" && tokenize(x.n).length >= 4), N * 2)) {
  const t = tokenize(e.n);
  for (const [lab, q] of [["entity first word dropped", t.slice(1)], ["entity last word dropped", t.slice(0, -1)]]) {
    const core = coreTokens(q);
    const w = core.reduce((s, x) => s + S.weight(x), 0);
    const rare = core.filter((x) => S.weight(x) >= 0.5).length;
    if (w >= 1.6 && rare >= 2 && core.length >= 2 && q.length >= 3 && !(cases.filter((c) => c.cat === lab).length >= 120)) add(lab, q.join(" "), true, { note: e.n });
  }
}
// two changes at once
for (const e of sample(prim.filter((x) => x.t === "p" && x.n.includes(",") && tokenize(x.n).some((t) => t.length >= 6)), N)) {
  const [l, f] = e.n.split(/,\s*/);
  const toks = `${f} ${l}`.split(/\s+/);
  const idx = toks.map((x, i) => [x, i]).filter(([x]) => x.replace(/[^\p{L}]/gu, "").length >= 6);
  if (!idx.length) continue;
  const [tok, i] = pick(idx);
  toks[i] = typo(tok.toLowerCase());
  add("person reordered and mistyped", toks.join(" "), true, { note: e.n });
}
for (const e of sample(E.filter((x) => x.al.some((a) => a[1] === "s" && latin(a[0]) && tokenize(a[0]).some((t) => t.length >= 6))), N)) {
  const a = pick(e.al.filter((x) => x[1] === "s" && latin(x[0]) && tokenize(x[0]).some((t) => t.length >= 6)));
  const t = tokenize(a[0]); const idx = t.map((x, i) => [x, i]).filter(([x]) => x.length >= 6); const [tok, i] = pick(idx); t[i] = typo(tok);
  add("alias with a typo", t.join(" "), true, { note: a[0] });
}
for (const e of sample(prim.filter((x) => x.t === "e" && /\s(?:ltd\.?|llc|jsc|co\.?|limited|inc\.?|corp\.?|gmbh|ooo|oao|zao|pjsc|ag)$/i.test(x.n)), N)) {
  const q = e.n.replace(/\s(?:ltd\.?|llc|jsc|co\.?|limited|inc\.?|corp\.?|gmbh|ooo|oao|zao|pjsc|ag)$/i, "").trim();
  if (q.length > 3) add("entity without its legal form", q, true, { note: e.n });
}
for (const e of sample(E.filter((x) => x.al.some((a) => a[1] === "o")), Math.min(N, 200))) { const a = pick(e.al.filter((x) => x[1] === "o")); if (/[\u0400-\u04FF]/.test(a[0])) add("Cyrillic original script", a[0], true); }
const cx = []; for (const e of E) for (const [cur, a] of e.cx || []) cx.push(a);
for (const a of sample(cx, 150)) add("wallet address", a, true);
for (const a of sample(cx.filter((x) => /^0x/i.test(x)), 40)) add("wallet address lower case", a.toLowerCase(), true);
const imos = []; for (const e of E) for (const m of e.imo || []) imos.push(m);
for (const m of sample(imos, 80)) add("IMO number", `IMO ${m}`, true);

// negatives
const COMPANIES = ("Apple Inc.|Microsoft Corporation|Alphabet Inc.|Amazon.com, Inc.|Meta Platforms, Inc.|Tesla, Inc.|NVIDIA Corporation|Toyota Motor Corporation|Siemens AG|Samsung Electronics Co., Ltd.|Nestle S.A.|Unilever PLC|Shell plc|BP p.l.c.|TotalEnergies SE|Exxon Mobil Corporation|Chevron Corporation|HSBC Holdings plc|JPMorgan Chase & Co.|Goldman Sachs Group, Inc.|Bank of America Corporation|Citigroup Inc.|Wells Fargo & Company|Deutsche Bank AG|Barclays PLC|UBS Group AG|BNP Paribas|Santander|ING Groep N.V.|Coinbase Global, Inc.|Circle Internet Financial, LLC|Kraken (Payward, Inc.)|Binance Holdings Ltd|Ondo Finance Inc.|Superstate Inc.|Securitize, Inc.|Wintermute Trading Ltd|Jump Trading LLC|The Bank of New York Mellon|State Street Corporation|Invesco Advisers, Inc.|BlackRock, Inc.|Vanguard Group, Inc.|Fidelity Investments|Charles Schwab Corporation|Visa Inc.|Mastercard Incorporated|PayPal Holdings, Inc.|Stripe, Inc.|Block, Inc.|Walmart Inc.|Costco Wholesale Corporation|Target Corporation|The Home Depot, Inc.|IKEA|Zara|H&M|Adidas AG|Nike, Inc.|Puma SE|Volkswagen AG|BMW AG|Mercedes-Benz Group AG|Ford Motor Company|General Motors Company|Honda Motor Co., Ltd.|Hyundai Motor Company|Tata Motors Limited|Reliance Industries Limited|Infosys Limited|Wipro Limited|Tata Consultancy Services|Alibaba Group Holding Limited|Tencent Holdings Limited|Baidu, Inc.|Sony Group Corporation|Panasonic Holdings Corporation|Nintendo Co., Ltd.|Pfizer Inc.|Johnson & Johnson|Novartis AG|Roche Holding AG|AstraZeneca PLC|Sanofi|Bayer AG|Merck & Co., Inc.|Moderna, Inc.|Lufthansa|Delta Air Lines, Inc.|United Airlines Holdings|Emirates Airline|Qatar Airways|Singapore Airlines|Air France-KLM|Maersk A/S|MSC Mediterranean Shipping Company|CMA CGM|Hapag-Lloyd AG|DHL Group|FedEx Corporation|United Parcel Service|Uber Technologies, Inc.|Airbnb, Inc.|Booking Holdings Inc.|Netflix, Inc.|The Walt Disney Company|Spotify Technology S.A.|Oracle Corporation|SAP SE|Salesforce, Inc.|Adobe Inc.|Intel Corporation|Advanced Micro Devices, Inc.|Qualcomm Incorporated|Cisco Systems, Inc.|IBM|Dell Technologies Inc.|HP Inc.|Lenovo Group Limited|Xiaomi Corporation|Kestrel Pixel Labs|Blue Heron Translations|Adaeze Okonkwo Farms|Northwind Design Collective|Baltic Port Services Oy|Nordic Bulk Owners Oy|Iceland Shipping Agency|Harbor Light Bakery|Green Valley Dental Clinic|Summit Ridge Outfitters|Riverbend Accounting LLC|Maple Street Books|Silverline Courier Services|Orchard Hill Consulting|Pinecrest Veterinary Hospital|Redwood Analytics Ltd|Oakmont Capital Partners|Starlight Cinemas|Bluebird Logistics GmbH|Lighthouse Robotics Inc.|Copperfield Hardware|Willow Creek Brewing Co.|Atlas Freight Forwarding Ltd|Falcon Aerospace Components").split("|");
for (const c of COMPANIES) add("clean company", c, false);
const GIVEN = "James Mary Robert Patricia John Jennifer Michael Linda David Elizabeth William Barbara Richard Susan Joseph Jessica Thomas Sarah Charles Karen Daniel Nancy Matthew Lisa Anthony Margaret Mark Sandra Paul Ashley Steven Emily Andrew Donna Kenneth Michelle Joshua Carol Kevin Amanda Brian Melissa George Deborah Edward Stephanie Ronald Rebecca Timothy Laura Jason Sharon Jeffrey Cynthia Ryan Kathleen Jacob Amy Gary Angela Nicholas Shirley Eric Anna Jonathan Brenda Stephen Pamela Larry Emma Justin Nicole Scott Helen Brandon Samantha Benjamin Katherine Samuel Christine Gregory Debra Alexander Rachel Frank Carolyn Patrick Janet Raymond Maria Jack Catherine Dennis Heather Jerry Diane Wei Li Yan Xin Hui Jun Mei Lei Ming Hiroshi Yuki Takeshi Akira Haruto Sakura Aiko Raj Priya Amit Anjali Vikram Sunita Arjun Deepa Kwame Amara Chidi Ngozi Tendai Sipho Lerato Thabo Luca Giulia Marco Chiara Matteo Sofia Pierre Camille Louis Chloe Hans Greta Lars Ingrid Sven Astrid Olga Natasha Dmitri Svetlana Piotr Katarzyna Mateusz Agnieszka Jorge Carmen Diego Lucia Mateo Valentina".split(" ");
const SUR = "Smith Johnson Williams Brown Jones Garcia Miller Davis Rodriguez Martinez Hernandez Lopez Gonzalez Wilson Anderson Thomas Taylor Moore Jackson Martin Lee Perez Thompson White Harris Sanchez Clark Ramirez Lewis Robinson Walker Young Allen King Wright Scott Torres Nguyen Hill Flores Green Adams Nelson Baker Hall Rivera Campbell Mitchell Carter Roberts Zhang Wang Liu Chen Yang Huang Zhao Wu Zhou Xu Tanaka Suzuki Takahashi Watanabe Ito Yamamoto Nakamura Kobayashi Sato Kato Patel Sharma Singh Kumar Gupta Reddy Iyer Nair Okafor Adeyemi Mensah Dlamini Nkosi Moyo Rossi Russo Ferrari Esposito Bianchi Romano Colombo Ricci Marino Greco Dubois Moreau Laurent Simon Michel Lefebvre Leroy Roux Muller Schmidt Schneider Fischer Weber Meyer Wagner Becker Schulz Hoffmann Kowalski Nowak Wisniewski Wojcik Kowalczyk Kaminski Lewandowski Zielinski Silva Santos Oliveira Souza Costa Pereira Almeida Nunes Carvalho Ribeiro Andersen Jensen Nielsen Hansen Pedersen Larsen Eriksson Johansson Lindqvist".split(" ");
const persons = [];
let guard = 0;
while (persons.length < N && guard++ < 20000) {
  const q = `${pick(GIVEN)} ${pick(SUR)}`;
  if (exactSet.has(tokenize(q).slice().sort().join(" "))) continue; // the name exists on a list: not a negative
  persons.push(q);
}
for (const q of persons) add("clean person (common names)", q, false);
const ethRand = () => "0x" + Array.from({ length: 40 }, () => "0123456789abcdef"[Math.floor(rnd() * 16)]).join("");
for (let i = 0; i < 60; i++) add("random wallet address", ethRand(), false);
for (let i = 0; i < 40; i++) add("random IMO number", `IMO ${1000000 + Math.floor(rnd() * 8999999)}`, false, { skipIfListed: true });

// run
const stats = new Map();
const fails = new Map();
for (const c of cases) {
  const r = screen(S, { name: c.query });
  const ok = c.expect ? r.matched : !r.matched;
  const st = stats.get(c.cat) || { n: 0, ok: 0, review: 0, ms: 0 };
  st.n++; st.ok += ok ? 1 : 0; st.ms += r.ms || 0;
  if (!c.expect && !r.matched && r.label === "REVIEW") st.review++;
  stats.set(c.cat, st);
  if (!ok && !(c.skipIfListed && r.matched)) { const a = fails.get(c.cat) || []; a.push({ q: c.query, note: c.note, got: r.brief, top: r.matches?.[0]?.name || r.possible_matches?.[0]?.name, score: r.match_score }); fails.set(c.cat, a); }
}
console.log(`cases ${cases.length}, entries ${E.length}\n`);
console.log("category".padEnd(34), "n".padStart(5), "right".padStart(7), "rate".padStart(7), "  review-flag  mean ms");
let totP = 0, okP = 0, totN = 0, okN = 0;
for (const [cat, st] of stats) {
  const pos = cases.find((c) => c.cat === cat).expect;
  if (pos) { totP += st.n; okP += st.ok; } else { totN += st.n; okN += st.ok; }
  console.log(cat.padEnd(34), String(st.n).padStart(5), String(st.ok).padStart(7), (st.ok / st.n * 100).toFixed(1).padStart(6) + "%", String(st.review || "").padStart(9), (st.ms / st.n).toFixed(1).padStart(10));
}
console.log(`\nrecall on listed names: ${okP}/${totP} = ${(okP / totP * 100).toFixed(2)}%   clean names kept clear: ${okN}/${totN} = ${(okN / totN * 100).toFixed(2)}%`);
for (const [cat, a] of fails) {
  console.log(`\n-- misses in "${cat}": ${a.length}`);
  for (const f of a.slice(0, SHOW)) console.log("   ", JSON.stringify(f).slice(0, 260));
}
