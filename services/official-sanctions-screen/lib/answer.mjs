// Turns candidates into the answer: verdict first, then the evidence, kept short.
import { matchNames, lookupIds } from "./match.mjs";
import { parseRequest } from "./parse.mjs";
import { tokenize, coreTokens } from "./text.mjs";

const STRONG = 0.9;
const NEAR = 0.85;
const POSSIBLE = 0.72;
const LIST_PRIORITY = { OFAC_SDN: 0, UN: 1, UK: 2, EU: 3, OFAC_CONS: 4, CA: 5 };

function shortProgram(p) {
  return String(p || "")
    .replace(/^The\s+/i, "")
    .replace(/\s*\((?:Sanctions|EU Exit)\)\s*/gi, " ")
    .replace(/\s*Regulations\s+\d{4}\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function displayName(e) {
  if (/[a-z]/i.test(e.n)) return e.n;
  for (const a of e.al || []) if (a[1] !== "o" && /[a-z]/i.test(a[0])) return a[0];
  return e.n;
}

function ymd(s) { return String(s || "").slice(0, 10); }

function typeWord(t) { return { p: "individual", e: "entity", v: "vessel", a: "aircraft" }[t] || "entry"; }

function viaWord(kind, by) {
  if (by === "address") return "wallet address";
  if (by === "imo") return "IMO number";
  if (by === "id") return "identity number";
  return { 0: "primary name", 1: "alias", 2: "weak alias", 3: "original-script name", 4: "former name", 5: "given and family name" }[kind] || "name";
}

function matchObject(S, c) {
  const e = S.entries[c.entry];
  const L = S.lists[e.l];
  const o = { list: L.name, id: e.id, name: displayName(e), type: typeWord(e.t) };
  if (c.by) { o.matched_by = viaWord(0, c.by); o.matched_on = c.ref; }
  else {
    const vd = S.vDisp[c.variant];
    o.matched_name = vd;
    o.matched_by = viaWord(c.kind);
  }
  const progs = (e.pr || []).map(shortProgram).filter(Boolean);
  if (progs.length) o.programs = progs.slice(0, 3);
  o.score = Math.round(c.score * 1000) / 1000;
  if (e.on) o.listed = ymd(e.on);
  if (e.t === "p" && e.dob && e.dob[0]) o.dob = e.dob[0];
  const nat = (e.nat || [])[0] || (e.co || [])[0];
  if (nat && L.code !== "EU") o.country = nat;
  if (e.imo && e.imo[0] && e.t === "v") o.imo = e.imo[0];
  if (c.dob) o.birth_year = c.dob === "match" ? "matches" : "differs";
  if (c.partial) o.note = "partial name: every word given is in the listed name";
  return o;
}

function pubString(L) {
  return `${L.name} (${L.published})`;
}
function pubShort(L) {
  return `${L.name} ${L.published}`;
}

function joinList(a) {
  if (a.length <= 1) return a.join("");
  return a.slice(0, -1).join(", ") + " and " + a[a.length - 1];
}

export function screen(S, input) {
  const t0 = Date.now();
  const req = parseRequest(input, S);
  const entityRaw = req.entity;
  const ctx = { years: req.years, country: req.country, entityLike: req.entityLike };
  let cands = [];
  if (req.address) cands = lookupIds(S, req.address);
  else {
    cands = lookupIds(S, entityRaw);
    if (entityRaw) cands = cands.concat(matchNames(S, entityRaw, ctx));
    // "Vladimir Putin, President of Russia": the first part alone is tried when it is two words or more
    if (req.first) cands = cands.concat(matchNames(S, req.first, { entityLike: ctx.entityLike }));
    // a listed name can carry its own parenthesis ("RUNNING BROOK, LLC (USA)"): the name as given is tried too
    if (req.whole && req.whole !== entityRaw && /[()]/.test(req.whole)) cands = cands.concat(matchNames(S, req.whole, { entityLike: ctx.entityLike }));
  }
  // list scope
  const wanted = req.lists;
  const inScope = (c) => !wanted || wanted.has(S.lists[S.entries[c.entry].l].code);
  const scoped = cands.filter(inScope);
  const outside = cands.filter((c) => !inScope(c));
  const byEntry = (arr) => { const m = new Map(); for (const c of arr) { const cur = m.get(c.entry); if (!cur || c.score > cur.score) m.set(c.entry, c); } return Array.from(m.values()).sort((a, b) => b.score - a.score || (a.kind === 0 ? 0 : 1) - (b.kind === 0 ? 0 : 1) || LIST_PRIORITY[S.lists[S.entries[a.entry].l].code] - LIST_PRIORITY[S.lists[S.entries[b.entry].l].code]); };
  const sc = byEntry(scoped);
  const strong = sc.filter((c) => c.score >= STRONG);
  const near = sc.filter((c) => c.score >= NEAR && c.score < STRONG);
  const possible = sc.filter((c) => c.score >= POSSIBLE && c.score < NEAR);
  const elsewhere = byEntry(outside).filter((c) => c.score >= NEAR);

  const checked = S.lists.filter((L) => !wanted || wanted.has(L.code));
  const query = entityRaw || String(input.name || input.question || "").trim();
  const hits = [...strong, ...near];
  const matched = hits.length > 0;
  const best = hits[0] || sc[0] || null;

  // a common name is never settled by the name alone
  const qCore = coreTokens(tokenize(query));
  const commonName = matched && qCore.length <= 2 && strong.every((c) => S.entries[c.entry].t === "p" && !c.by) && qCore.every((t) => (S.df.get(t) || 0) >= 120);
  const ctxDiffers = hits.some((c) => c.dob === "mismatch") || sc.some((c) => c.dob === "mismatch" && (c.preScore || 0) >= STRONG);
  let label = "CLEAR";
  if (matched) label = strong.some((c) => c.score >= 0.95 && c.kind !== 5 && !commonName) || strong.some((c) => c.by) ? "BLOCK" : "REVIEW";
  else if (possible.length) label = "REVIEW";
  if (matched && ctxDiffers) label = "REVIEW";

  let confidence;
  if (matched) confidence = label === "BLOCK" ? Math.min(0.99, 0.9 + (best.score - 0.9) * 0.9 + (best.dob === "match" ? 0.03 : 0)) : Math.min(0.85, 0.55 + (best.score - 0.85) * 2);
  else if (possible.length) confidence = 0.7;
  else confidence = sc.length && sc[0].score >= 0.62 ? 0.88 : 0.93;
  confidence = Math.round(confidence * 100) / 100;

  const matches = hits.slice(0, 4).map((c) => matchObject(S, c));
  const poss = (matched ? possible.filter((c) => !hits.includes(c) && c.score >= 0.82) : possible).slice(0, matched ? 1 : 2).map((c) => matchObject(S, c));
  const matchedLists = [...new Set(hits.map((c) => S.lists[S.entries[c.entry].l].name))];

  const ACTION = {
    BLOCK: "Action: do not proceed; escalate to compliance and check the official entry before any payment or onboarding.",
    REVIEWHIT: "Action: hold the transaction and verify identity (date of birth, ID or address) against the listed entry before deciding.",
    REVIEW: "Action: no confirmed hit; confirm the exact legal name and identifiers before relying on this result.",
    CLEAR: "Action: no sanctions-list hit on these lists; continue your other checks (a list screen is not a legal clearance).",
  };
  const action = label === "BLOCK" ? ACTION.BLOCK : label === "REVIEW" ? (matched ? ACTION.REVIEWHIT : ACTION.REVIEW) : ACTION.CLEAR;
  const listLine = checked.map(pubString);
  let answer, brief;
  const top = hits[0];
  if (matched) {
    const te = S.entries[top.entry];
    const tl = S.lists[te.l];
    const progs = (te.pr || []).map(shortProgram).filter(Boolean).slice(0, 3);
    const via = top.by ? viaWord(0, top.by) : top.exact || top.score >= 0.995 ? "" : top.via === "translit" ? ` (transliterated, score ${top.score.toFixed(2)})` : ` (close spelling, score ${top.score.toFixed(2)})`;
    const nm = displayName(te);
    const alias = top.by || top.kind === 0 || S.vDisp[top.variant] === nm ? "" : ` via its ${viaWord(top.kind)} "${S.vDisp[top.variant]}"`;
    const head = label === "BLOCK" ? "Listed." : "Possible match, review before acting.";
    const where = joinList(matchedLists);
    const prog = progs.length ? `, programs ${progs.join(", ")}` : "";
    answer = `${head} "${query}" ${top.by ? `is a ${via} listed for` : "matches"} ${nm} (${typeWord(te.t)}, ${tl.name} id ${te.id}${prog})${alias}${top.by ? "" : via}. ` +
      `Matched on ${where}` + (matches.length > 1 ? ` (${hits.length} entr${hits.length === 1 ? "y" : "ies"})` : "") + ". " +
      (commonName ? "This is a common name: confirm with a date of birth or ID. " : "") +
      (ctxDiffers ? "The birth year given differs from the listed one. " : "") +
      `${action} Lists checked: ${checked.map(pubShort).join("; ")}.`;
    brief = `${label === "BLOCK" ? "Match" : "Possible match"}: ${matchedLists.join(", ")}`.slice(0, 80);
  } else {
    const scopeNote = wanted ? `the ${joinList(checked.map((L) => L.name))} list${checked.length > 1 ? "s" : ""} you named` : "any list checked";
    let extra = "";
    if (elsewhere.length) {
      const oe = S.entries[elsewhere[0].entry];
      extra = ` It is listed elsewhere: ${displayName(oe)} on ${S.lists[oe.l].name}.`;
    } else if (possible.length) {
      const pe = S.entries[possible[0].entry];
      extra = possible[0].partial
        ? ` Partial overlap only: ${displayName(pe)} (${S.lists[pe.l].name}) contains every word given plus other names.`
        : ` Closest listed name: ${displayName(pe)} (${S.lists[pe.l].name}, score ${possible[0].score.toFixed(2)}), not a match.`;
    }
    answer = `${label === "REVIEW" ? "No confirmed match, review advised." : "No match."} "${query}" was not found on ${scopeNote}.${extra} ${action} Lists checked: ${checked.map(pubShort).join("; ")}.`;
    brief = wanted ? `No match on ${checked.map((L) => L.name).join(", ")}`.slice(0, 80) : `No match on ${checked.length} lists`;
    if (label === "REVIEW" && possible.length) brief = (possible[0].partial ? "No match, partial name overlap to review" : "No match, near name to review").slice(0, 80);
    if (elsewhere.length) brief = `Not on named lists, listed on ${S.lists[S.entries[elsewhere[0].entry].l].name}`.slice(0, 80);
  }

  if (req.missing && req.missing.length) answer += ` Not among the lists checked: ${joinList(req.missing)}.`;
  const out = {
    answer,
    brief,
    label,
    matched,
    match_score: Math.round((best ? best.score : 0) * 1000) / 1000,
    confidence,
    name: query,
    matches,
  };
  if (poss.length) out.possible_matches = poss;
  out.lists = listLine;
  out.match_count = hits.length;
  if (req.missing && req.missing.length) out.not_checked = req.missing;
  if (elsewhere.length && wanted) out.also_listed = [...new Set(elsewhere.slice(0, 3).map((c) => S.lists[S.entries[c.entry].l].name))];
  out.screened_at = new Date().toISOString().slice(0, 19) + "Z";
  Object.defineProperty(out, "ms", { value: Date.now() - t0, enumerable: false });
  return out;
}
