// Scholarly, clinical and encyclopedic routes. Every route reads one named public source, then either answers directly from the records or lets the model write the paragraph from them.
import { makeRoute, S, N, I, L, E } from "../engine.mjs";
import { keywords, limits, getJson, getText, cached, clip, tag, tags, blocks, decode, cite, fmtN, CT_STOP } from "./kit.mjs";

const enc = encodeURIComponent;
const EUTILS = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils";
const citePm = (names) => { const a = (names || []).filter(Boolean).map((n) => String(n).split(" ")[0]); return !a.length ? "Unknown authors" : a.length > 2 ? `${a[0]} et al.` : a.length === 2 ? `${a[0]} and ${a[1]}` : a[0]; };

// ---------------- PubMed ----------------
async function pubmedIds(term, lim, { reviewsFirst = false } = {}) {
  const dr = lim.from || lim.to ? `&datetype=pdat&mindate=${lim.from || 1900}&maxdate=${lim.to || 2100}` : "";
  const sort = "&sort=relevance";
  const t = reviewsFirst ? `(${term}) AND (systematic review[pt] OR meta-analysis[pt] OR review[pt] OR randomized controlled trial[pt])` : term;
  const u = `${EUTILS}/esearch.fcgi?db=pubmed&term=${enc(t)}&retmode=json&retmax=${lim.n}${sort}${dr}&tool=telegraph-answers`;
  const d = await cached(`pm:${u}`, 900e3, () => getJson(u, { timeout: 10000, retries: 1 }));
  return { ids: d.esearchresult?.idlist || [], total: Number(d.esearchresult?.count || 0) };
}
async function pubmedSummaries(ids) {
  if (!ids.length) return [];
  const u = `${EUTILS}/esummary.fcgi?db=pubmed&id=${ids.join(",")}&retmode=json&tool=telegraph-answers`;
  const d = await cached(`pms:${u}`, 900e3, () => getJson(u, { timeout: 10000, retries: 1 }));
  return ids.map((id) => d.result?.[id]).filter(Boolean).map((r) => ({
    pmid: r.uid, title: String(r.title || "").replace(/\s+/g, " ").replace(/\.$/, ""), authors: (r.authors || []).map((a) => a.name),
    journal: r.fulljournalname || r.source || "", year: String(r.pubdate || "").slice(0, 4), doi: (r.articleids || []).find((a) => a.idtype === "doi")?.value || "",
    types: r.pubtype || [],
  }));
}
async function pubmedAbstracts(ids) {
  if (!ids.length) return [];
  const u = `${EUTILS}/efetch.fcgi?db=pubmed&id=${ids.join(",")}&retmode=xml&tool=telegraph-answers`;
  const xml = await cached(`pma:${u}`, 900e3, () => getText(u, { timeout: 12000, retries: 1 }));
  return blocks(xml, "PubmedArticle").map((b) => ({
    pmid: tag(b, "PMID"), title: tag(b, "ArticleTitle"), journal: tag(b, "Title"), year: tag(b.slice(b.indexOf("<PubDate>")), "Year") || tag(b, "Year"),
    abstract: tags(b, "AbstractText").join(" "), types: tags(b, "PublicationType"),
  }));
}

export const pubmed = makeRoute({
  intent: "ACADEMIC_SEARCH",
  params: ["query"],
  persona: "a biomedical research librarian who answers from PubMed records",
  fields: [S("answer", "the written answer naming the papers found"), L("paper_titles"), L("dois"), I("total_matches"), S("brief", "one plain sentence of at most 80 characters")],
  noLlmFields: true,
  words: 130,
  async run(input) {
    const text = input.text, lim = limits(text), kw = keywords(text);
    if (!kw.text) return { facts: [] };
    let r = await pubmedIds(kw.text, lim);
    if (!r.ids.length && kw.terms.length > 3) r = await pubmedIds(kw.terms.slice(0, 3).join(" "), lim);
    if (!r.ids.length) return { facts: [`PubMed returned no record for "${kw.text}".`], found: false, fields: { total_matches: 0 } };
    const rows = await pubmedSummaries(r.ids);
    const list = rows.map((p, i) => `${i + 1}. "${p.title}" (${citePm(p.authors)}, ${p.year}${p.journal ? `, ${p.journal}` : ""}, PMID ${p.pmid}${p.doi ? `, DOI ${p.doi}` : ""})`).join(" ");
    const filt = [lim.from && `published from ${lim.from}`, lim.to && `to ${lim.to}`].filter(Boolean).join(", ");
    const reason = `PubMed (NCBI) lists ${fmtN(r.total)} records matching "${kw.text}"${filt ? ` (${filt})` : ""}. The top ${rows.length} are: ${list}. Source: PubMed, pubmed.ncbi.nlm.nih.gov.`;
    return { direct: true, reason, fields: { answer: reason, paper_titles: rows.map((p) => p.title), dois: rows.map((p) => p.doi).filter(Boolean), total_matches: r.total, brief: `${fmtN(r.total)} PubMed matches; top: ${rows[0].title}` }, sources: rows.map((p) => `https://pubmed.ncbi.nlm.nih.gov/${p.pmid}/`) };
  },
});

// ---------------- arXiv ----------------
export const arxiv = makeRoute({
  intent: "ACADEMIC_SEARCH",
  params: ["query"],
  persona: "a physics, mathematics and computer science librarian who answers from arXiv records",
  fields: [S("answer", "the written answer naming the papers found"), L("paper_titles"), L("dois"), I("total_matches"), S("brief", "one plain sentence of at most 80 characters")],
  noLlmFields: true,
  words: 130,
  async run(input) {
    const text = input.text, lim = limits(text), kw = keywords(text);
    const idm = /\b(\d{4}\.\d{4,5})(v\d+)?\b|\barxiv[:\s]+([a-z\-]+(?:\.[A-Z]{2})?\/\d{7})/i.exec(text);
    let url;
    if (idm) url = `https://export.arxiv.org/api/query?id_list=${enc(idm[1] || idm[3])}`;
    else {
      if (!kw.terms.length) return { facts: [] };
      const q = (kw.phrases.map((p) => `all:"${p}"`).concat(kw.terms.slice(0, 6).map((t) => `all:${t}`))).join("+AND+");
      url = `https://export.arxiv.org/api/query?search_query=${q.replace(/ /g, "+")}&start=0&max_results=${lim.n}&sortBy=${lim.recent ? "submittedDate" : "relevance"}&sortOrder=descending`;
    }
    const xml = await cached(`ax:${url}`, 900e3, () => getText(url, { timeout: 12000, retries: 1 }));
    const total = Number(tag(xml, "opensearch:totalResults") || 0);
    let rows = blocks(xml, "entry").map((b) => {
      const id = tag(b, "id").replace(/^https?:\/\/arxiv\.org\/abs\//, "").replace(/v\d+$/, "");
      return { id, title: tag(b, "title"), authors: tags(b, "name"), year: tag(b, "published").slice(0, 4), date: tag(b, "published").slice(0, 10), abstract: tag(b, "summary"), doi: tag(b, "arxiv:doi") || `10.48550/arXiv.${id}`, cat: (/<arxiv:primary_category[^>]*term="([^"]+)"/.exec(b) || [])[1] || "" };
    });
    if (lim.from) rows = rows.filter((r) => Number(r.year) >= lim.from);
    if (lim.to) rows = rows.filter((r) => Number(r.year) <= lim.to);
    if (!rows.length) return { facts: [`arXiv returned no paper for "${kw.text}".`], found: false, fields: { total_matches: 0 } };
    const list = rows.map((p, i) => `${i + 1}. "${p.title}" (${cite(p.authors)}, ${p.date}, arXiv:${p.id}${p.cat ? ` [${p.cat}]` : ""}, DOI ${p.doi})`).join(" ");
    const reason = `arXiv lists ${fmtN(idm ? rows.length : total)} preprints matching "${idm ? idm[1] || idm[3] : kw.text}". The top ${rows.length} are: ${list}. Source: arXiv, arxiv.org. These are preprints that are not all peer reviewed.`;
    return { direct: true, reason, fields: { answer: reason, paper_titles: rows.map((p) => p.title), dois: rows.map((p) => p.doi), total_matches: idm ? rows.length : total, brief: `${fmtN(idm ? rows.length : total)} arXiv matches; top: ${rows[0].title}` }, sources: rows.map((p) => `https://arxiv.org/abs/${p.id}`) };
  },
});

// ---------------- ClinicalTrials.gov ----------------
const CLIN_RX = /\b(trial|trials|study|studies|phase [1-4i]+|drug|therapy|therapies|treatment|patients?|disease|cancer|tumou?r|diabetes|vaccine|clinical|medicine|medication|syndrome|disorder|infection|dose|placebo|recruiting|NCT\d{8}|sponsor|enrol)/i;
async function ctgovSearch(text, lim) {
  const nct = /\bNCT\d{8}\b/i.exec(text)?.[0]?.toUpperCase();
  const f = "NCTId|BriefTitle|OverallStatus|Phase|LeadSponsorName|Condition|StartDate|CompletionDate|EnrollmentCount|InterventionName";
  let u;
  if (nct) u = `https://clinicaltrials.gov/api/v2/studies/${nct}?format=json`;
  else {
    const term = keywords(text, 8, CT_STOP).text;
    const ph = /\bphase\s*(?:([1-4])|(I{1,3}V?|IV))\b/i.exec(text);
    const roman = { I: 1, II: 2, III: 3, IV: 4 };
    const phase = ph ? (ph[1] || roman[ph[2].toUpperCase()]) : "";
    const status = /\brecruiting\b/i.test(text) ? "RECRUITING" : /\bcompleted\b/i.test(text) ? "COMPLETED" : /\bterminated\b/i.test(text) ? "TERMINATED" : /\bnot yet recruiting\b/i.test(text) ? "NOT_YET_RECRUITING" : "";
    u = `https://clinicaltrials.gov/api/v2/studies?query.term=${enc(term + (phase ? ` AND AREA[Phase]PHASE${phase}` : ""))}${status ? `&filter.overallStatus=${status}` : ""}&pageSize=${Math.min(lim.n, 6)}&countTotal=true&format=json&fields=${enc(f)}`;
  }
  const d = await cached(`ct:${u}`, 900e3, () => getJson(u, { timeout: 12000, retries: 1 }));
  const list = nct ? [d] : d.studies || [];
  const rows = list.map((s) => {
    const p = s.protocolSection || {};
    return { nct: p.identificationModule?.nctId, title: p.identificationModule?.briefTitle, status: p.statusModule?.overallStatus, start: p.statusModule?.startDateStruct?.date, end: p.statusModule?.completionDateStruct?.date, phase: (p.designModule?.phases || []).join("/"), n: p.designModule?.enrollmentInfo?.count, sponsor: p.sponsorCollaboratorsModule?.leadSponsor?.name, cond: (p.conditionsModule?.conditions || []).slice(0, 3).join("; "), interv: (p.armsInterventionsModule?.interventions || []).slice(0, 3).map((i) => i.name).join("; ") };
  }).filter((r) => r.nct);
  return { total: nct ? rows.length : d.totalCount ?? rows.length, rows };
}
const ctRow = (r) => `${r.nct}: "${r.title}"; status ${String(r.status || "unknown").toLowerCase().replace(/_/g, " ")}${r.phase ? `; phase ${r.phase.replace(/PHASE/g, "").replace(/_/g, " ").trim()}` : ""}${r.sponsor ? `; sponsor ${r.sponsor}` : ""}${r.cond ? `; conditions ${r.cond}` : ""}${r.interv ? `; interventions ${r.interv}` : ""}${r.start ? `; start ${r.start}` : ""}${r.end ? `; completion ${r.end}` : ""}${r.n ? `; enrollment ${fmtN(r.n)}` : ""}`;

// ---------------- openFDA ----------------
const sec = (arr, n = 520) => clip(decode(String((arr || [])[0] || "")).replace(/\s+/g, " ").replace(/^(?:\d+(?:\.\d+)*\s+)?[A-Z][A-Z &,\-]{3,60}\s+(?=[A-Z][a-z])/, ""), n);
const FDA_SKIP = /^(what|which|does|about|drug|label|warning|warnings|boxed|side|effects?|adverse|recall|recalled|recalls|dose|dosage|interactions?|indications?|FDA|tell|show|find|reports?|common|has|have|any|products?|used|lactic|acidosis)$/i;
async function fdaDrug(text) {
  const kw = keywords(text, 12).terms.filter((t) => t.length > 3);
  const caps = [...text.matchAll(/\b([A-Z][a-z]{3,}(?:[a-z]*)?)\b/g)].map((m) => m[1]);
  const cand = [...new Set([...kw, ...caps])].filter((t) => !FDA_SKIP.test(t)).slice(0, 5);
  for (const c of cand) {
    const cu = `https://api.fda.gov/drug/label.json?search=openfda.generic_name:%22${enc(c)}%22&count=openfda.generic_name.exact&limit=12`;
    let names;
    try { names = (await cached(`fdac:${cu}`, 3600e3, () => getJson(cu, { timeout: 10000, retries: 1 }))).results || []; } catch (e) { if (e.status && e.status !== 404) throw e; continue; }
    if (!names.length) continue;
    const lc = c.toLowerCase();
    const best = names.map((n) => ({ ...n, sc: (/ AND |,|;|\//.test(n.term) ? 0 : 3) + (n.term.toLowerCase().startsWith(lc) ? 2 : 0) + Math.min(n.count, 200) / 400 })).sort((a, b) => b.sc - a.sc)[0];
    const u = `https://api.fda.gov/drug/label.json?search=openfda.generic_name.exact:%22${enc(best.term)}%22&limit=1`;
    const d = await cached(`fda:${u}`, 3600e3, () => getJson(u, { timeout: 12000, retries: 1 }));
    if (d.results?.[0]) return { name: c, generic: best.term, label: d.results[0] };
  }
  return null;
}
async function fdaFacts(text) {
  const facts = [], sources = [];
  const t = text.toLowerCase();
  const hit = await fdaDrug(text);
  if (!hit) return { facts, sources };
  const r = hit.label, o = r.openfda || {};
  const nm = `${(o.generic_name || [hit.name])[0]}${o.brand_name?.length ? ` (${o.brand_name.slice(0, 3).join(", ")})` : ""}`;
  facts.push(`FDA drug label for ${nm}: manufacturer ${(o.manufacturer_name || ["not stated"])[0]}; route ${(o.route || ["not stated"]).join(", ")}; label effective ${r.effective_time ? `${r.effective_time.slice(0, 4)}-${r.effective_time.slice(4, 6)}-${r.effective_time.slice(6, 8)}` : "date not stated"}.`);
  sources.push(`https://api.fda.gov/drug/label.json?search=openfda.generic_name:"${hit.name}"`);
  const want = (rx) => rx.test(t);
  if (want(/indicat|used for|treat|approved for|use of/) || !want(/warn|risk|safe|side|adverse|reaction|dose|dosage|interact|contraindic|recall/)) facts.push(`Indications and usage: ${sec(r.indications_and_usage)}`);
  if (r.boxed_warning && (want(/warn|risk|safe|boxed|black/) || !want(/indicat|dose|dosage|interact|recall/))) facts.push(`Boxed warning: ${sec(r.boxed_warning)}`);
  if (want(/warn|precaution|risk|safe/)) facts.push(`Warnings: ${sec(r.warnings_and_cautions || r.warnings)}`);
  if (want(/side|adverse|reaction/)) facts.push(`Adverse reactions: ${sec(r.adverse_reactions)}`);
  if (want(/dose|dosage|how much|administ/)) facts.push(`Dosage and administration: ${sec(r.dosage_and_administration)}`);
  if (want(/interact/)) facts.push(`Drug interactions: ${sec(r.drug_interactions)}`);
  if (want(/contraindic/)) facts.push(`Contraindications: ${sec(r.contraindications)}`);
  const rx = /(?:reports?|cases?|incidence|rate|frequency)\s+(?:of|for)\s+([a-z][a-z \-]{3,40}?)(?:\s+(?:with|for|in|on|among|and|reported|from|after)\b|[?.,]|$)/i.exec(text) || /how (?:common|often)\s+(?:is|are)\s+([a-z][a-z \-]{3,40}?)(?:\s+(?:with|in|for|on|among|reported|from|after)\b|[?.,]|$)/i.exec(text);
  if (rx) {
    const term = rx[1].trim().toLowerCase().replace(/\s+(?:reports?|cases?|events?|reactions?)$/, "");
    const gn = hit.generic.toLowerCase().split(/\s+/)[0];
    const q1 = `https://api.fda.gov/drug/event.json?search=patient.drug.openfda.generic_name:%22${enc(gn)}%22+AND+patient.reaction.reactionmeddrapt:%22${enc(term)}%22&limit=1`;
    const q2 = `https://api.fda.gov/drug/event.json?search=patient.drug.openfda.generic_name:%22${enc(gn)}%22&limit=1`;
    const [a, b] = await Promise.all([q1, q2].map((u) => cached(`fdan:${u}`, 3600e3, () => getJson(u, { timeout: 12000, retries: 1 })).catch(() => null)));
    if (a?.meta?.results?.total !== undefined && b?.meta?.results?.total) { facts.push(`FAERS holds ${fmtN(a.meta.results.total)} reports that name ${term} among ${fmtN(b.meta.results.total)} reports that name ${gn}. Reports are voluntary and do not measure how often the reaction occurs.`); sources.push(q1); }
  }
  if (want(/side|adverse|reaction|report/)) {
    const u = `https://api.fda.gov/drug/event.json?search=patient.drug.openfda.generic_name:%22${enc(hit.name)}%22&count=patient.reaction.reactionmeddrapt.exact&limit=6`;
    const e = await cached(`fdae:${u}`, 3600e3, () => getJson(u, { timeout: 10000, retries: 1 })).catch(() => null);
    if (e?.results?.length) { facts.push(`FDA adverse event reports (FAERS, voluntary and not proof of cause) most often name: ${e.results.map((x) => `${x.term.toLowerCase()} (${fmtN(x.count)})`).join(", ")}.`); sources.push(u); }
  }
  if (want(/recall|withdrawn|enforcement/)) {
    const u = `https://api.fda.gov/drug/enforcement.json?search=product_description:%22${enc(hit.name)}%22&limit=3&sort=report_date:desc`;
    const e = await cached(`fdar:${u}`, 3600e3, () => getJson(u, { timeout: 10000, retries: 1 })).catch(() => null);
    if (e?.results?.length) { facts.push(`FDA enforcement reports: ${e.results.map((x) => `${x.recall_number} (${x.classification}, ${x.status}, reported ${x.report_date}): ${clip(x.reason_for_recall, 160)} by ${x.recalling_firm}`).join(" | ")}.`); sources.push(u); }
    else facts.push(`The FDA enforcement database holds no recall record whose product description names ${hit.name}.`);
  }
  return { facts, sources };
}

const RQ_FIELDS = [S("answer", "the one-paragraph research answer"), I("source_count"), L("sources"), S("brief", "the answer in one plain sentence of at most 80 characters")];
const rqFinish = (out, { reason }) => { if (!out.answer) out.answer = reason; };

export const ctgov = makeRoute({
  intent: "RESEARCH_QUERY",
  params: ["question"],
  persona: "a clinical research analyst who answers from ClinicalTrials.gov registrations and established medical knowledge",
  guide: "When FACTS list registered studies, name the NCT number, status, phase, sponsor and dates of the ones that answer the question. Registrations describe plans and status, not results, so never state that a drug works because a trial exists. For questions outside clinical research answer from established knowledge in the same style.",
  fields: RQ_FIELDS,
  skipLlm: ["source_count", "sources"],
  words: 120,
  maxTokens: 500,
  deadline: 8000,
  llmTimeout: 11000,
  async run(input) {
    const text = input.text, lim = limits(text);
    if (!CLIN_RX.test(text)) return { facts: [] };
    const { total, rows } = await ctgovSearch(text, lim);
    if (!rows.length) return { facts: [`ClinicalTrials.gov returned no registered study for "${keywords(text, 8, CT_STOP).text}".`] };
    const facts = [`ClinicalTrials.gov lists ${fmtN(total)} registered studies for this search. The top ${rows.length}: ${rows.map(ctRow).join(" || ")}`];
    return { facts, sources: rows.map((r) => `https://clinicaltrials.gov/study/${r.nct}`), fields: { source_count: rows.length, sources: rows.map((r) => `https://clinicaltrials.gov/study/${r.nct}`) } };
  },
  finish: rqFinish,
});

export const openfda = makeRoute({
  intent: "RESEARCH_QUERY",
  params: ["question"],
  persona: "a drug information pharmacist who answers from FDA drug labels, adverse event reports and enforcement records",
  guide: "When FACTS hold an FDA label section, answer from it and say which section it is. Adverse event report counts are voluntary reports and never prove a drug caused the reaction. For questions that are not about a drug answer from established knowledge in the same style.",
  fields: RQ_FIELDS,
  skipLlm: ["source_count", "sources"],
  words: 120,
  maxTokens: 500,
  deadline: 8000,
  llmTimeout: 11000,
  async run(input) {
    const { facts, sources } = await fdaFacts(input.text);
    if (!facts.length) return { facts: [] };
    return { facts, sources, fields: { source_count: sources.length, sources } };
  },
  finish: rqFinish,
});

// ---------------- Wikipedia retrieval (fact checking and question answering) ----------------
async function wikiPages(q, n = 3, chars = 1000) {
  const u = `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${enc(q)}&gsrlimit=${n + 2}&prop=extracts&exintro=1&explaintext=1&exchars=${chars}&exlimit=${n + 2}&format=json&origin=*`;
  const d = await cached(`wp:${u}`, 900e3, () => getJson(u, { timeout: 8000, retries: 1 }));
  const terms = keywords(q, 10).terms.map((t) => t.toLowerCase());
  const pages = Object.values(d.query?.pages || {}).filter((p) => p.extract).sort((a, b) => a.index - b.index);
  const rel = (p) => terms.filter((t) => `${p.title} ${p.extract}`.toLowerCase().includes(t)).length;
  const keep = pages.filter((p, i) => i < 2 || rel(p) >= Math.max(1, Math.ceil(terms.length / 3))).slice(0, n);
  return keep.map((p) => ({ title: p.title, extract: p.extract.replace(/\s+/g, " ").trim(), url: `https://en.wikipedia.org/wiki/${enc(p.title.replace(/ /g, "_"))}` }));
}
const wikiFacts = (pages) => pages.map((p, i) => `Wikipedia [${i + 1}] "${p.title}": ${clip(p.extract, 800)}`);

const VERDICTS = ["True", "Mostly True", "Mixed", "Misleading", "Mostly False", "False", "Unverified"];
const VERDICT_GUIDE = `Choose the verdict from the evidence: True (accurate and complete), Mostly True (accurate with a minor error or missing nuance), Mixed (part true and part false), Misleading (technically accurate but gives a false impression), Mostly False (a small element of truth), False (contradicted by the evidence), Unverified (the evidence does not settle it). The first sentence of the reasoning states the verdict and the main reason. Cite the numbered source or the PMID for each key point.`;
const FC_FIELDS = [S("claim", "the claim that was checked"), E("verdict", VERDICTS, "fact-check verdict"), S("reasoning", "the reasoning behind the verdict"), L("sources", "URLs or names of the sources the answer cites")];
const fcFinish = (out, { reason }) => { if (!out.reasoning) out.reasoning = reason; };

export const wikifc = makeRoute({
  intent: "FACT_CHECK",
  params: ["claim"],
  persona: "a careful fact checker who verifies claims against encyclopedic evidence and established knowledge",
  guide: VERDICT_GUIDE,
  fields: FC_FIELDS,
  skipLlm: ["sources"],
  words: 90,
  maxTokens: 450,
  deadline: 8000,
  llmTimeout: 11000,
  defaults: { claim: (input) => clip(input.text, 400), verdict: "Unverified" },
  async run(input) {
    const kw = keywords(input.text, 10);
    const pages = kw.text ? await wikiPages(kw.text, 3).catch(() => []) : [];
    return { facts: wikiFacts(pages), sources: pages.map((p) => p.url), fields: { sources: pages.map((p) => p.url) } };
  },
  finish: fcFinish,
});

export const pubmedfc = makeRoute({
  intent: "FACT_CHECK",
  params: ["claim"],
  persona: "an evidence-based medicine fact checker who weighs claims against systematic reviews, trials and the medical literature",
  guide: `${VERDICT_GUIDE} Weigh systematic reviews and meta-analyses above single studies, and say when the evidence is limited. For claims that are not about health or biology rely on established knowledge in the same style.`,
  fields: FC_FIELDS,
  skipLlm: ["sources"],
  words: 100,
  maxTokens: 500,
  deadline: 9000,
  llmTimeout: 11000,
  defaults: { claim: (input) => clip(input.text, 400), verdict: "Unverified" },
  async run(input) {
    const kw = keywords(input.text, 8);
    if (!kw.text) return { facts: [] };
    const lim = { n: 4 };
    let r = await pubmedIds(kw.text, lim, { reviewsFirst: true }).catch(() => ({ ids: [] }));
    if (r.ids.length < 2) r = await pubmedIds(kw.text, lim).catch(() => ({ ids: [] }));
    const abs = await pubmedAbstracts(r.ids.slice(0, 4)).catch(() => []);
    const facts = abs.filter((a) => a.abstract).map((a, i) => `PubMed [${i + 1}] PMID ${a.pmid}, ${a.journal} ${a.year} (${a.types.slice(0, 2).join(", ") || "article"}): "${a.title}". ${clip(a.abstract, 750)}`);
    const src = abs.map((a) => `https://pubmed.ncbi.nlm.nih.gov/${a.pmid}/`);
    return { facts, sources: src, fields: { sources: src } };
  },
  finish: fcFinish,
});

export const wikiqa = makeRoute({
  intent: "QUESTION_ANSWERING",
  params: ["question"],
  persona: "a knowledgeable reference librarian who answers questions directly from encyclopedic sources and established knowledge",
  guide: "The first sentence answers the question directly with the key fact, name, date or number. The next sentences give the supporting detail and name the source. When the numbered Wikipedia extracts cover the question, quote their facts exactly.",
  fields: [S("answer"), S("brief", "the answer in one plain sentence of at most 80 characters"), L("sources")],
  skipLlm: ["sources"],
  words: 90,
  maxTokens: 450,
  deadline: 8000,
  llmTimeout: 11000,
  async run(input) {
    const kw = keywords(input.text, 8);
    const pages = kw.text ? await wikiPages(kw.text, 3).catch(() => []) : [];
    return { facts: wikiFacts(pages), sources: pages.map((p) => p.url), fields: { sources: pages.map((p) => p.url) } };
  },
  finish: (out, { reason }) => { if (!out.answer) out.answer = reason; },
});
