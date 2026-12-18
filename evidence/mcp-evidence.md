# MCP evidence

One real request per service through Telegraph MCP (`telegraph_ask_miner`, escrow rail), the way a consumer calls it, with the payment receipt the node returned. Time is UTC.

| Time | Service | Intent | Request | Cost | Receipt hash | Settled in epoch |
|---|---|---|---|---|---|---|
| 2026-12-18 03:27:33 | pubmed-paper-search | ACADEMIC_SEARCH_GENERAL | Find recent peer-reviewed papers on GLP-1 receptor agonists and cardiovascular outcomes. | 0.01 USD | `0x0ac0c03c256fa5dc...` | 215 |
| 2026-12-18 03:27:51 | arxiv-preprint-search | ACADEMIC_SEARCH_GENERAL | Find the top 3 papers on state space models for long sequence modeling. | 0.01 USD | `0x5ed5e58a751ac8ae...` | 215 |
| 2026-12-18 03:28:10 | clinical-trials-research | RESEARCH_QUERY_GENERAL | Which phase 3 trials of tirzepatide in heart failure are currently recruiting and who sponsors them? | 0.01 USD | `0x30adbbb4af2ffb69...` | 215 |
| 2026-12-18 03:28:29 | fda-drug-research | RESEARCH_QUERY_GENERAL | What are the boxed warnings and the most reported adverse events for ciprofloxacin? | 0.01 USD | `0x02de1db47939782d...` | 215 |
| 2026-12-18 03:28:53 | who-health-statistics-research | RESEARCH_QUERY_GENERAL | What was the maternal mortality ratio in Bangladesh in 2020 according to WHO? | 0.01 USD | `0xd8ff9ef5c4e5d75b...` | 215 |
| 2026-12-18 03:29:11 | wikipedia-fact-check | FACT_CHECK_GENERAL | Is it true that Napoleon Bonaparte was unusually short for his time? | 0.01 USD | `0x437af5daccea1202...` | 215 |
| 2026-12-18 03:29:32 | pubmed-fact-check | FACT_CHECK_GENERAL | Is it true that antibiotics are effective against the common cold? | 0.01 USD | `0x7c760bea6b14786a...` | 215 |
| 2026-12-18 03:29:51 | wikipedia-question-answering | QUESTION_ANSWERING_GENERAL | Who proposed the theory of continental drift and in which year did he publish it? | 0.01 USD | `0xa03d25be3c18a0cb...` | 215 |
| 2026-12-18 03:30:06 | european-company-registers | CORPORATE_REGISTRY_LOOKUP_GENERAL | What is the registration number and status of Orkla ASA in Norway? | 0.01 USD | `0x0495870963caa9c5...` | 215 |
| 2026-12-18 03:30:24 | wikidata-company-profile | B2B_IDENTITY_ENRICHMENT_GENERAL | Give me the company profile for adyen.com: headquarters, industry and employees. | 0.01 USD | `0x9a7e3ea65824afd7...` | 215 |
| 2026-12-18 03:30:37 | google-news-headlines | NEWS_SEARCH_GENERAL | What is the latest news on the James Webb Space Telescope? | 0.01 USD | `0xfd86a5b175cb486f...` | 215 |
| 2026-12-18 03:31:06 | code-review-static-scan | CODE_REVIEW_GENERAL | Review this Python function for bugs: (code in the log) | 0.01 USD | `0x6d29ff9b656d2648...` | 215 |
| 2026-12-18 15:59:41 | official-sanctions-screen | SANCTIONS_SCREENING_MATCH_GENERAL | Is the carrier Mahan Air on the OFAC SDN list? Screen it before we pay the freight invoice. | 0.01 USD | `0x0848f60bf72822f8...` | 219 |
| 2026-12-18 16:04:38 | official-sanctions-check | SANCTIONS_SCREENING_MATCH_GENERAL | Is the Russian bank Sberbank on the OFAC SDN list? Screen it before we open the account. | 0.01 USD | `0x2bb1a76c83bf847d...` | 219 |

14 of 14 services answered with a receipt. The full answers, receipts and signal hashes are in [mcp-receipts.json](mcp-receipts.json): each `receipt_hash` is the node's own receipt for the payment (0.01 USD each, 0.14 USD in total).
