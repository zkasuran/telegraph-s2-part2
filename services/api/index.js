import { pubmed, arxiv, ctgov, openfda, wikifc, pubmedfc, wikiqa } from "../lib/p2/scholar.mjs";
import { registry, gnews } from "../lib/p2/business.mjs";
import { who, review } from "../lib/p2/extra.mjs";
import { identity } from "../lib/p2/identity.mjs";
import { abstain } from "../lib/util.mjs";

export const config = { maxDuration: 40 };

// route -> Telegraph intent
const ROUTES = {
  pubmed,                       // ACADEMIC_SEARCH, PubMed (NCBI)
  arxiv,                        // ACADEMIC_SEARCH, arXiv
  trials: ctgov,                // RESEARCH_QUERY, ClinicalTrials.gov
  fda: openfda,                 // RESEARCH_QUERY, openFDA labels, adverse events and recalls
  "factcheck-wiki": wikifc,     // FACT_CHECK, Wikipedia evidence
  "factcheck-pubmed": pubmedfc, // FACT_CHECK, PubMed evidence
  "qa-wiki": wikiqa,            // QUESTION_ANSWERING, Wikipedia
  registry,                     // CORPORATE_REGISTRY_LOOKUP, Norway, France, Finland, Czechia, GLEIF
  company: identity,            // B2B_IDENTITY_ENRICHMENT, SEC EDGAR snapshot, GLEIF and a Wikidata domain index
  news: gnews,                  // NEWS_SEARCH, Google News RSS
  who,                          // RESEARCH_QUERY, WHO Global Health Observatory
  review,                       // CODE_REVIEW, static scan plus model review
};
const INFO = {
  service: "telegraph-answers-p2",
  routes: Object.keys(ROUTES).map((r) => `/${r}`),
  note: "GET /<route>?question=... or the named parameters. Every route answers HTTP 200 JSON with answer, summary and confidence.",
};

export default async function handler(req, res) {
  const url = new URL(req.url, "https://x.test");
  const route = (url.searchParams.get("route") || url.pathname).replace(/^\/?(api\/)?(index)?/, "").replace(/^\/+|\/+$/g, "");
  url.searchParams.delete("route");
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "x";
  let out;
  try {
    if (!route || route === "health") out = { ...INFO, ok: true };
    else if (!ROUTES[route]) out = abstain(`No route ${route}.`, "unknown_route");
    else {
      const t0 = Date.now();
      out = await ROUTES[route].handle(url, { ip });
      // One log line per request: the question as sent, the caller and what this route answered. Vercel keeps logs about an hour.
      console.log(JSON.stringify({ route, ua: String(req.headers["user-agent"] || "").slice(0, 60), ms: Date.now() - t0, found: out?.found, v: out?.verdict, c: out?.confidence, a: String(out?.reason || out?.answer || "").slice(0, 900), q: url.search.slice(0, 8000) }));
    }
  } catch (e) {
    out = abstain("Internal error while reading the source.", "internal_error", { error: String(e?.message || e).slice(0, 160) });
  }
  if (out && typeof out === "object") {
    if (out.answer && !out.reason) out.reason = out.answer;
    if (!out.verdict) out.verdict = out.found === false ? "not_found" : "found";
  }
  res.statusCode = 200;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(out));
}
