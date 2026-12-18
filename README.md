# Telegraph Season II Part 2: miners, adapters and evaluation material

Miners, adapters and evaluation material made after round one closed (8 December 2026), for Telegraph Season II Part 2 (17 December 2026 to 1 January 2027). One wallet, `0x8b22...5287`, on the Telegraph devnode (Ethereum Sepolia testnet). Solo entry by zkasuran. The first twelve miners were registered and the evaluation rows uploaded on 17 December. The sanctions screen (official-sanctions-screen, registration 6481) was built and registered on 18 December. Of the adapters, 14 were registered from 17 December and 13 on 15 and 16 December. The numbers below were read from the node on 2026-12-18 16:05 UTC. `python3 verify.py` repeats the checks against the node.

| Track | What is here | State on the node |
|---|---|---|
| Miners | 14 services in `services/`, one descriptor each in `descriptors/` | 14 of 14 active, every one approved by the node's validation |
| WASM adapters | 27 adapters, folder per registration in `wasm/` | all 27 canonical and active, rank 1 in their Intent |
| Evaluation pool material | 46 Intents, provenance card each in `eval-pool/cards/` | 6,834 rows held, 6,660 eligible |
| MCP use | one real ask per service through Telegraph MCP, receipt kept | `evidence/` |

## Miners

Fourteen public-data services answer for nine Telegraph Intents. Each route reads named public sources (PubMed, arXiv, ClinicalTrials.gov, openFDA, WHO GHO, Wikipedia, company registers, SEC EDGAR, GLEIF, Wikidata, the Surface Transportation Board, Google News, the official sanctions lists of OFAC, the UN, the UK, Canada and the EU) and answers in the Intent's own fields. Code and run instructions: [services/README.md](services/README.md). The live app is https://telegraph-answers-p2.vercel.app. The first twelve services were written on 15 and 16 December and registered at 00:20 UTC on 17 December. The sanctions screen has its own service in `services/official-sanctions-screen/` (live at https://official-sanctions-screen.vercel.app): it screens a name or wallet against the OFAC SDN and non-SDN, UN, UK, Canada and EU lists, answers with the verdict first and shows the publication date of every list. Its README says how names are matched, how it was tested on fresh inputs and that the wallet also holds the Evaluator adapter for this Intent. The same engine is registered twice, with the full answer on `/screen` (`official-sanctions-screen`) and with the Intent's own fields and one sentence on `/compact` (`official-sanctions-check`). The company route (SEC EDGAR, GLEIF and STB branches, 6371) was rebuilt on 17 and 18 December after the node's validation: it was rejected at 2 of 5, updated twice on the same registration id and approved at 5 of 5 on 18 December at 01:00 UTC.

| Registration | Service | Intent | Node validation | Latest epoch score (rank among miners of the Intent) | Descriptor SHA-256 |
|---|---|---|---|---|---|
| 6363 | [pubmed-paper-search](descriptors/pubmed-paper-search.yaml) | ACADEMIC_SEARCH_GENERAL | approved 3 of 5, active | epoch 219: 0.9949 (rank 2 of 27 scored) | `299dbaf31f9c4139...` |
| 6364 | [arxiv-preprint-search](descriptors/arxiv-preprint-search.yaml) | ACADEMIC_SEARCH_GENERAL | approved 5 of 5, active | epoch 219: 0.9905 (rank 6 of 27 scored) | `1c6dec53939e5331...` |
| 6365 | [clinical-trials-research](descriptors/clinical-trials-research.yaml) | RESEARCH_QUERY_GENERAL | approved 5 of 5, active | epoch 219: 0.9993 (rank 2 of 41 scored) | `14214d9de545c513...` |
| 6366 | [fda-drug-research](descriptors/fda-drug-research.yaml) | RESEARCH_QUERY_GENERAL | approved 4 of 5, active | epoch 219: 0.9994 (rank 1 of 41 scored) | `73ff11fbb183d4be...` |
| 6367 | [wikipedia-fact-check](descriptors/wikipedia-fact-check.yaml) | FACT_CHECK_GENERAL | approved 5 of 5, active | epoch 219: 0.0384 (rank 9 of 16 scored) | `bdbab692a921d922...` |
| 6368 | [pubmed-fact-check](descriptors/pubmed-fact-check.yaml) | FACT_CHECK_GENERAL | approved 5 of 5, active | epoch 219: 0.0259 (rank 14 of 16 scored) | `a8e9ae909a7218ea...` |
| 6369 | [wikipedia-question-answering](descriptors/wikipedia-question-answering.yaml) | QUESTION_ANSWERING_GENERAL | approved 5 of 5, active | epoch 219: 0.9933 (rank 1 of 16 scored) | `85067057f1b2cada...` |
| 6370 | [european-company-registers](descriptors/european-company-registers.yaml) | CORPORATE_REGISTRY_LOOKUP_GENERAL | approved 5 of 5, active | epoch 219: 0.9999 (rank 7 of 27 scored) | `256ec2190e74293c...` |
| 6371 | [wikidata-company-profile](descriptors/wikidata-company-profile.yaml) | B2B_IDENTITY_ENRICHMENT_GENERAL | approved 5 of 5, active | epoch 219: 0.6612 (rank 11 of 13 scored) | `e37384140eb332d9...` |
| 6372 | [google-news-headlines](descriptors/google-news-headlines.yaml) | NEWS_SEARCH_GENERAL | approved 4 of 5, active | epoch 219: 0.3046 (rank 5 of 24 scored) | `34ee26af7421640f...` |
| 6373 | [who-health-statistics-research](descriptors/who-health-statistics-research.yaml) | RESEARCH_QUERY_GENERAL | approved 5 of 5, active | epoch 219: 0.9759 (rank 18 of 41 scored) | `06461101e3fa32ba...` |
| 6374 | [code-review-static-scan](descriptors/code-review-static-scan.yaml) | CODE_REVIEW_GENERAL | approved 4 of 5, active | epoch 219: 1 (rank 3 of 8 scored) | `71294224e9c28a48...` |
| 6481 | [official-sanctions-screen](descriptors/official-sanctions-screen.yaml) | SANCTIONS_SCREENING_MATCH_GENERAL | approved 4 of 5, active | not scored yet | `cc9d9e215742e5bd...` |
| 6482 | [official-sanctions-check](descriptors/official-sanctions-check.yaml) | SANCTIONS_SCREENING_MATCH_GENERAL | approved 5 of 5, active | not scored yet | `34b299ab2f41df22...` |

Each descriptor is served byte for byte as registered (`descriptors/manifest.json` holds the SHA-256 of all fourteen and the node's hash equals it). The registration and update transactions are in `evidence/registrations.json`. Scores are the node's own record of epoch 219.

## WASM adapters

27 adapters registered after the round-one form closed (8 December 2026, 08:00 UTC) are canonical and active on the node today, each rank 1 in its Intent. 14 were registered from 17 December. 13 were registered on 15 and 16 December, ahead of the Part 2 window: 11 became canonical before 17 December and 2 on or after it. The page of each adapter and the table show both dates. The node's own decision for each adapter is saved beside its page. Intent definitions: https://devnode.telegraphprotocol.com/engine/v1/intents.

### Registered from 17 December (14)

| Registration | Intent | Node decision | Win rate | Registered | Canonical since |
|---|---|---|---|---|---|
| [1487](wasm/LIVE_PORT_CONGESTION-1487/README.md) | LIVE_PORT_CONGESTION | first_canonical | 100.0% of 23 pairs | 2026-12-17 09:44 | 2026-12-17 13:13 |
| [1486](wasm/MEDIA_FORENSIC_VERIFY-1486/README.md) | MEDIA_FORENSIC_VERIFY | first_canonical | 72.0% of 25 pairs | 2026-12-17 09:44 | 2026-12-17 13:10 |
| [1484](wasm/WAREHOUSE_INVENTORY-1484/README.md) | WAREHOUSE_INVENTORY | first_canonical | 81.0% of 21 pairs | 2026-12-17 09:44 | 2026-12-17 12:39 |
| [1491](wasm/B2B_IDENTITY_ENRICHMENT-1491/README.md) | B2B_IDENTITY_ENRICHMENT | first_canonical | 79.2% of 24 pairs | 2026-12-17 09:50 | 2026-12-17 13:42 |
| [1501](wasm/IP_GEOLOCATION-1501/README.md) | IP_GEOLOCATION | first_canonical | 87.0% of 23 pairs | 2026-12-17 10:09 | 2026-12-17 16:28 |
| [1512](wasm/CODE_REVIEW-1512/README.md) | CODE_REVIEW | first_canonical | 96.6% of 29 pairs | 2026-12-17 10:35 | 2026-12-17 19:37 |
| [1528](wasm/DOCUMENT_AUTHENTICITY-1528/README.md) | DOCUMENT_AUTHENTICITY | first_canonical | 81.5% of 27 pairs | 2026-12-17 17:31 | 2026-12-18 00:56 |
| [1543](wasm/CRYPTO_TRANSFER_VERIFY-1543/README.md) | CRYPTO_TRANSFER_VERIFY | first_canonical | 77.8% of 27 pairs | 2026-12-18 02:28 | 2026-12-18 06:56 |
| [1544](wasm/DATACENTER_TELEMETRY_VERIFY-1544/README.md) | DATACENTER_TELEMETRY_VERIFY | first_canonical | 75.0% of 24 pairs | 2026-12-18 02:28 | 2026-12-18 06:40 |
| [1559](wasm/API_HEALTH_CHECK-1559/README.md) | API_HEALTH_CHECK | won | 95.8% of 24 pairs | 2026-12-18 05:21 | 2026-12-18 13:26 |
| [1552](wasm/CODE_GENERATION-1552/README.md) | CODE_GENERATION | won | 72.7% of 22 pairs | 2026-12-18 05:21 | 2026-12-18 10:03 |
| [1557](wasm/CODE_PATCH_VERIFY-1557/README.md) | CODE_PATCH_VERIFY | first_canonical | 69.2% of 26 pairs | 2026-12-18 05:21 | 2026-12-18 16:00 |
| [1556](wasm/NEWS_HEADLINES-1556/README.md) | NEWS_HEADLINES | won | 89.3% of 28 pairs | 2026-12-18 05:21 | 2026-12-18 15:40 |
| [1554](wasm/TRANSACTION_RISK-1554/README.md) | TRANSACTION_RISK | first_canonical | 100.0% of 23 pairs | 2026-12-18 05:21 | 2026-12-18 10:25 |

### Registered on 15 and 16 December, before the window opened (13)

| Registration | Intent | Node decision | Win rate | Registered | Canonical since |
|---|---|---|---|---|---|
| [1434](wasm/CORPORATE_REGISTRY_LOOKUP-1434/README.md) | CORPORATE_REGISTRY_LOOKUP | first_canonical | 83.3% of 30 pairs | 2026-12-15 22:32 | 2026-12-16 01:34 |
| [1429](wasm/REGRESSION_VERIFY-1429/README.md) | REGRESSION_VERIFY | first_canonical | 95.5% of 22 pairs | 2026-12-15 22:32 | 2026-12-16 00:51 |
| [1431](wasm/SERVER_UPTIME_MONITOR-1431/README.md) | SERVER_UPTIME_MONITOR | first_canonical | 88.5% of 26 pairs | 2026-12-15 22:32 | 2026-12-16 01:09 |
| [1432](wasm/VENDOR_VERIFY-1432/README.md) | VENDOR_VERIFY | won | 83.3% of 30 pairs | 2026-12-15 22:32 | 2026-12-16 01:18 |
| [1442](wasm/INVOICE_LEDGER_RECONCILE-1442/README.md) | INVOICE_LEDGER_RECONCILE | first_canonical | 71.4% of 21 pairs | 2026-12-15 22:38 | 2026-12-16 04:05 |
| [1445](wasm/REGULATORY_FILING_MONITOR-1445/README.md) | REGULATORY_FILING_MONITOR | first_canonical | 96.2% of 26 pairs | 2026-12-15 22:38 | 2026-12-17 06:37 |
| [1439](wasm/VULNERABILITY_TRIAGE-1439/README.md) | VULNERABILITY_TRIAGE | first_canonical | 66.7% of 27 pairs | 2026-12-15 22:38 | 2026-12-16 03:59 |
| [1452](wasm/RESEARCH_SYNTHESIS-1452/README.md) | RESEARCH_SYNTHESIS | first_canonical | 100.0% of 24 pairs | 2026-12-15 22:44 | 2026-12-16 10:34 |
| [1453](wasm/SANCTIONS_SCREENING_MATCH-1453/README.md) | SANCTIONS_SCREENING_MATCH | first_canonical | 75.9% of 29 pairs | 2026-12-15 22:44 | 2026-12-16 07:34 |
| [1470](wasm/SPORTS_SCORE-1470/README.md) | SPORTS_SCORE | first_canonical | 90.0% of 30 pairs | 2026-12-16 00:14 | 2026-12-17 06:36 |
| [1476](wasm/PLAGIARISM_DETECTION-1476/README.md) | PLAGIARISM_DETECTION | first_canonical | 68.0% of 25 pairs | 2026-12-16 05:08 | 2026-12-16 10:27 |
| [1480](wasm/PURCHASE_ORDER_VERIFY-1480/README.md) | PURCHASE_ORDER_VERIFY | first_canonical | 100.0% of 21 pairs | 2026-12-16 05:08 | 2026-12-16 13:10 |
| [1478](wasm/RESEARCH_QUERY-1478/README.md) | RESEARCH_QUERY | first_canonical | 83.3% of 30 pairs | 2026-12-16 05:08 | 2026-12-16 13:15 |

## Evaluation pool material

Rows were uploaded between 2026-12-17 00:35 and 2026-12-17 00:39 UTC, signed with the registration wallet only. The node holds 6,834 rows for this wallet: 6,660 eligible, 169 in quarantine under the pool's rate limit and 5 rejected. The node classes 5,867 of the rows as attested: 40 Intents are built from named public sources, with a truth written from the source. The other 6 Intents are constructed scenarios whose truth was computed by running code (the cards say so). The node classes their 967 rows as unverified. Each Intent has a provenance card (what the rows are, how the truth is derived, the sources and their licences, the seed). The rows and their generators are protected evaluation material: they are not published here and go to reviewers through the private review path. The node's count per Intent and the hash of the sorted row hashes are in `eval-pool/node-state.json`, so a reviewer can match a delivered file to what the node holds.

| Intent | Rows on the node | Eligible | Node provenance class | Grounding | Provenance card |
|---|---|---|---|---|---|
| AIR_QUALITY_INDEX_GENERAL | 20 | 20 | attested 20 | public | [card](eval-pool/cards/AIR_QUALITY_INDEX_GENERAL.card.json) |
| CODE_REVIEW_GENERAL | 168 | 168 | unverified 168 | constructed | [card](eval-pool/cards/CODE_REVIEW_GENERAL.card.json) |
| CONTRACT_OBLIGATION_AUDIT_GENERAL | 180 | 180 | unverified 180 | constructed | [card](eval-pool/cards/CONTRACT_OBLIGATION_AUDIT_GENERAL.card.json) |
| CROSS_CHAIN_STATE_VERIFY_GENERAL | 156 | 156 | attested 156 | public | [card](eval-pool/cards/CROSS_CHAIN_STATE_VERIFY_GENERAL.card.json) |
| CRYPTO_TRANSFER_VERIFY_GENERAL | 80 | 80 | attested 80 | public | [card](eval-pool/cards/CRYPTO_TRANSFER_VERIFY_GENERAL.card.json) |
| CRYPTO_YIELD_RATE_GENERAL | 170 | 170 | attested 170 | public | [card](eval-pool/cards/CRYPTO_YIELD_RATE_GENERAL.card.json) |
| DELIVERY_WINDOW_VERIFY_GENERAL | 160 | 107 | attested 160 | public | [card](eval-pool/cards/DELIVERY_WINDOW_VERIFY_GENERAL.card.json) |
| DNS_RECORD_LOOKUP_GENERAL | 185 | 184 | attested 185 | public | [card](eval-pool/cards/DNS_RECORD_LOOKUP_GENERAL.card.json) |
| EMAIL_SECURITY_GENERAL | 166 | 166 | attested 166 | public | [card](eval-pool/cards/EMAIL_SECURITY_GENERAL.card.json) |
| EVENT_OUTCOME_RESOLUTION_GENERAL | 154 | 154 | attested 154 | public | [card](eval-pool/cards/EVENT_OUTCOME_RESOLUTION_GENERAL.card.json) |
| FACT_CHECK_GENERAL | 170 | 170 | attested 170 | public | [card](eval-pool/cards/FACT_CHECK_GENERAL.card.json) |
| GAME_RESULT_GENERAL | 45 | 45 | attested 45 | public | [card](eval-pool/cards/GAME_RESULT_GENERAL.card.json) |
| GAS_PRICE_GENERAL | 160 | 160 | attested 160 | public | [card](eval-pool/cards/GAS_PRICE_GENERAL.card.json) |
| GRID_POWER_PRICE_GENERAL | 167 | 167 | attested 167 | public | [card](eval-pool/cards/GRID_POWER_PRICE_GENERAL.card.json) |
| INVOICE_LEDGER_RECONCILE_GENERAL | 131 | 131 | unverified 131 | constructed | [card](eval-pool/cards/INVOICE_LEDGER_RECONCILE_GENERAL.card.json) |
| IP_GEOLOCATION_GENERAL | 165 | 165 | attested 165 | public | [card](eval-pool/cards/IP_GEOLOCATION_GENERAL.card.json) |
| LIQUIDITY_DEPTH_VERIFY_GENERAL | 168 | 168 | attested 168 | public | [card](eval-pool/cards/LIQUIDITY_DEPTH_VERIFY_GENERAL.card.json) |
| LIVE_PORT_CONGESTION_GENERAL | 160 | 117 | attested 160 | public | [card](eval-pool/cards/LIVE_PORT_CONGESTION_GENERAL.card.json) |
| LIVE_SHELF_PRICE_GENERAL | 160 | 160 | attested 160 | public | [card](eval-pool/cards/LIVE_SHELF_PRICE_GENERAL.card.json) |
| LOAN_INTEREST_RATE_QUOTE_GENERAL | 55 | 55 | attested 55 | public | [card](eval-pool/cards/LOAN_INTEREST_RATE_QUOTE_GENERAL.card.json) |
| MACRO_ECONOMIC_INDICATOR_GENERAL | 175 | 175 | attested 175 | public | [card](eval-pool/cards/MACRO_ECONOMIC_INDICATOR_GENERAL.card.json) |
| NEWS_HEADLINES_GENERAL | 156 | 108 | attested 156 | public | [card](eval-pool/cards/NEWS_HEADLINES_GENERAL.card.json) |
| NEWS_SEARCH_GENERAL | 145 | 145 | attested 145 | public | [card](eval-pool/cards/NEWS_SEARCH_GENERAL.card.json) |
| QUESTION_ANSWERING_GENERAL | 170 | 166 | attested 170 | public | [card](eval-pool/cards/QUESTION_ANSWERING_GENERAL.card.json) |
| REGULATORY_FILING_MONITOR_GENERAL | 170 | 170 | attested 170 | public | [card](eval-pool/cards/REGULATORY_FILING_MONITOR_GENERAL.card.json) |
| RESEARCH_QUERY_GENERAL | 161 | 161 | attested 161 | public | [card](eval-pool/cards/RESEARCH_QUERY_GENERAL.card.json) |
| SANCTIONS_SCREENING_MATCH_GENERAL | 160 | 160 | attested 160 | public | [card](eval-pool/cards/SANCTIONS_SCREENING_MATCH_GENERAL.card.json) |
| SECURITY_REVIEW_GENERAL | 60 | 60 | attested 60 | public | [card](eval-pool/cards/SECURITY_REVIEW_GENERAL.card.json) |
| SENTIMENT_ANALYSIS_GENERAL | 59 | 59 | attested 59 | public | [card](eval-pool/cards/SENTIMENT_ANALYSIS_GENERAL.card.json) |
| SERVER_UPTIME_MONITOR_GENERAL | 160 | 160 | unverified 160 | constructed | [card](eval-pool/cards/SERVER_UPTIME_MONITOR_GENERAL.card.json) |
| SHIPMENT_DELAY_RISK_GENERAL | 160 | 135 | attested 160 | public | [card](eval-pool/cards/SHIPMENT_DELAY_RISK_GENERAL.card.json) |
| SKU_IN_STOCK_GENERAL | 156 | 156 | attested 156 | public | [card](eval-pool/cards/SKU_IN_STOCK_GENERAL.card.json) |
| SPORTS_SCORE_GENERAL | 160 | 160 | attested 160 | public | [card](eval-pool/cards/SPORTS_SCORE_GENERAL.card.json) |
| STORM_ALERT_GENERAL | 170 | 170 | attested 170 | public | [card](eval-pool/cards/STORM_ALERT_GENERAL.card.json) |
| TASK_EXECUTION_QUALITY_GENERAL | 160 | 160 | unverified 160 | constructed | [card](eval-pool/cards/TASK_EXECUTION_QUALITY_GENERAL.card.json) |
| TOKEN_HOLDER_COUNT_GENERAL | 160 | 160 | attested 160 | public | [card](eval-pool/cards/TOKEN_HOLDER_COUNT_GENERAL.card.json) |
| TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | 198 | 198 | attested 198 | public | [card](eval-pool/cards/TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL.card.json) |
| TVL_LOOKUP_GENERAL | 170 | 170 | attested 170 | public | [card](eval-pool/cards/TVL_LOOKUP_GENERAL.card.json) |
| URL_SAFE_GENERAL | 166 | 166 | attested 166 | public | [card](eval-pool/cards/URL_SAFE_GENERAL.card.json) |
| VALIDATOR_PERFORMANCE_VERIFY_GENERAL | 183 | 183 | attested 183 | public | [card](eval-pool/cards/VALIDATOR_PERFORMANCE_VERIFY_GENERAL.card.json) |
| VULNERABILITY_TRIAGE_GENERAL | 160 | 160 | attested 160 | public | [card](eval-pool/cards/VULNERABILITY_TRIAGE_GENERAL.card.json) |
| WALLET_BALANCE_CHECK_GENERAL | 165 | 165 | attested 165 | public | [card](eval-pool/cards/WALLET_BALANCE_CHECK_GENERAL.card.json) |
| WASH_TRADING_DETECTION_GENERAL | 168 | 168 | unverified 168 | constructed | [card](eval-pool/cards/WASH_TRADING_DETECTION_GENERAL.card.json) |
| WEATHER_FORECAST_GENERAL | 180 | 180 | attested 180 | public | [card](eval-pool/cards/WEATHER_FORECAST_GENERAL.card.json) |
| WEATHER_FORECAST_VERIFY_GENERAL | 164 | 164 | attested 164 | public | [card](eval-pool/cards/WEATHER_FORECAST_VERIFY_GENERAL.card.json) |
| WEB_SEARCH_GENERAL | 78 | 78 | attested 78 | public | [card](eval-pool/cards/WEB_SEARCH_GENERAL.card.json) |

## MCP use

Each service has a real request answered through Telegraph MCP with the receipt kept: [evidence/mcp-evidence.md](evidence/mcp-evidence.md). Client: `tools/mcp_asks.py`, JSON-RPC over stdio to `@telegraphprotocol/telegraph-protocol-mcp` 2.4.0 (API-key mode, escrow rail). Network: the Telegraph devnode, Ethereum Sepolia testnet. Each ask cost 0.01 USD and settles in the next epoch.

## Reproduce

- Services: `cd services && node test/call.mjs <route> "<question>"` (Node 20 or later; the model routes read `GMI_API_KEY` from the environment).
- Descriptors: `sha256sum descriptors/*.yaml` equals `descriptors/manifest.json`. `curl -s https://devnode.telegraphprotocol.com/api/miners/<registration id>` shows the same hash.
- Adapters: `curl -s https://devnode.telegraphprotocol.com/api/wasm/<registration id>`.
- Everything above: `python3 verify.py` (Python 3.8 or later, standard library only; `--offline` checks only the files).
- Pool counts: `curl -s 'https://devnode.telegraphprotocol.com/api/evalpool/submissions/mine?submitter=0x8b224783fe5b3c52b7db0cb9b1754f8812b75287&intent_id=<INTENT>_GENERAL&limit=5000'`.

Apache-2.0.
