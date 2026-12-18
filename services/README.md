# telegraph-answers-p2

Public-data answer services for twelve Telegraph intents. Each route reads one named public source and answers in the intent's own fields. Some answers come straight from the records, the others are written by a language model from the records and checked in code.

Live at https://telegraph-answers-p2.vercel.app. `GET /<route>?question=...` or the named parameters. Every route answers HTTP 200 JSON with `answer`, `reason`, `confidence` and the intent's fields.

| Route | Intent | Source |
|---|---|---|
| `/pubmed` | ACADEMIC_SEARCH | PubMed, NCBI E-utilities |
| `/arxiv` | ACADEMIC_SEARCH | arXiv API |
| `/trials` | RESEARCH_QUERY | ClinicalTrials.gov API v2 |
| `/fda` | RESEARCH_QUERY | openFDA drug labels, adverse events and enforcement reports |
| `/who` | RESEARCH_QUERY | WHO Global Health Observatory |
| `/factcheck-wiki` | FACT_CHECK | English Wikipedia introductions |
| `/factcheck-pubmed` | FACT_CHECK | PubMed systematic reviews, meta-analyses and trials |
| `/qa-wiki` | QUESTION_ANSWERING | English Wikipedia introductions |
| `/registry` | CORPORATE_REGISTRY_LOOKUP | Norwegian Brønnøysund register, French SIRENE, Finnish Trade Register, Czech ARES, GLEIF LEI index |
| `/company` | B2B_IDENTITY_ENRICHMENT | SEC EDGAR company records, GLEIF LEI index, Wikidata, Surface Transportation Board monthly railroad employment |
| `/news` | NEWS_SEARCH | Google News RSS |
| `/review` | CODE_REVIEW | static pattern scan feeding a model review |

## What was proven

- Every route was run on fresh questions that no template was written for. The live smoke test (`smoke_p2.py`, one call per route in the way the node calls) passes 12 of 12 with answers in 0.8 to 11 seconds.
- The registry route returns the register's own record: Equinor ASA from Brønnøysund (923609016, active, incorporated 1972-09-18), Nokia Oyj from PRH (0112038-9), ČEZ from ARES (45274649), Michelin from SIRENE (424622884), Apple Inc. and Siemens AG from GLEIF.
- The PubMed and arXiv routes list the records with PMIDs or DOIs and the total match count. The WHO route returned Nigeria's 2019 under-five mortality rate (59.5 per 1,000 live births) and Japan's 2023 life expectancy at birth (83.9 years).
- Each descriptor in `public/d/` is served byte for byte as registered (SHA-256 checked for all twelve).
- The company route returns the registered legal entity for a domain, ticker or name: SEC filers from a snapshot of 9,783 EDGAR records, other companies from GLEIF inside the country the request names, headcount and chief executive from Wikidata. A foreign company that reaches the SEC only through a depositary receipt programme is described from GLEIF and Wikidata, never with the depositary bank's address (Fanuc: Oshino, Japan, 8,675 employees; Adyen: Amsterdam). It scores 174 of the 175 SEC reference rows and 178 of 180 register-extract rows. The 120 sampled carrier-months of the STB file all equal an independent sum.
- The STB branch answers "employees of a Class I railroad in a month, summed across job groups 100 to 600" from the Board's published monthly file (893 carrier-months, January 2015 to November 2026): Union Pacific, March 2017, is 44,201.

## Run it

```
node test/call.mjs <route> "<question>" [name=value ...]
node test/identity_check.mjs company                       # SEC reference rows (EVAL_DIR points at them)
node test/stb_check.mjs company --n 120                    # every sampled carrier-month equals the sum of the STB file (STB_CSV points at it)
python3 tools/build_identity_data.py stb && python3 tools/build_identity_data.py pack   # rebuild the STB part of the snapshot
```

The model routes read `GMI_API_KEY` from the environment. `LLM_MODEL` defaults to `Qwen/Qwen3.8-Flash`. The key is never in the repository.

Apache-2.0.
