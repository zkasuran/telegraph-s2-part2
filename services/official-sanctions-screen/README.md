# Official sanctions lists screen

Answers one question for Telegraph's `SANCTIONS_SCREENING_MATCH_GENERAL`: is this person, company, vessel or wallet on a sanctions list? The answer says **Listed**, **Possible match** or **No match** first, then shows the entries, the lists checked and the date each list was published.

Live: https://official-sanctions-screen.vercel.app (Vercel, Sydney region, next to the Telegraph devnode).

```
GET /screen?name=Mahan%20Air
GET /compact?name=Mahan%20Air     the same screen in the Intent's own fields and one sentence
GET /screen?name=Sberbank&question=Is%20Sberbank%20on%20the%20EU%20list%3F
GET /screen?name=0x7FF9cFad3877F21d41Da833E2F775dB0569eE3D9
GET /screen?name=Ivan%20Petrov,%20DOB%201974,%20Cyprus
GET /lists      the lists with their publication dates, sources and licences
GET /health
```

```json
{
  "answer": "Listed. \"Mahan Air\" matches MAHAN AIR (entity, OFAC SDN id 12927, programs NPWMD, IFSR, SDGT). Matched on OFAC SDN, EU consolidated and Canada SEMA (3 entries). Lists checked: OFAC SDN 2026-12-17; ...",
  "brief": "Match: OFAC SDN, EU consolidated, Canada SEMA",
  "label": "BLOCK", "matched": true, "match_score": 1, "confidence": 0.99, "name": "Mahan Air",
  "matches": [{ "list": "OFAC SDN", "id": "12927", "name": "MAHAN AIR", "type": "entity", "matched_by": "primary name", "programs": ["NPWMD", "IFSR", "SDGT"], "score": 1 }],
  "lists": ["OFAC SDN", "OFAC non-SDN", "UN Security Council", "UK Sanctions List", "Canada SEMA", "EU consolidated"],
  "lists_checked": ["OFAC SDN (2026-12-17)", "OFAC non-SDN (2026-11-04)", "UN Security Council (2026-12-18)", "UK Sanctions List (2026-12-17)", "Canada SEMA (2026-12-08)", "EU consolidated (2026-10-23)"]
}
```

`match_score` is the best name-match score. A name that is not listed gets the score of its closest listed name when that is 0.4 or more (0.57 for "John Smith"). Below 0.4 it gets 0.

`/compact` returns the same verdict as `name`, `matched`, `matches` (one line per listed entry: `MAHAN AIR (OFAC SDN; entity; NPWMD, IFSR, SDGT; id 12927)`), `lists`, `match_score` and one sentence in `answer`.

## Lists

Each list is read from its publisher. About 39,500 entries and 111,000 names in total.

| List | Publisher | Read from |
|---|---|---|
| OFAC SDN | US Treasury OFAC | sanctionslistservice.ofac.treas.gov, `SDN.XML` |
| OFAC non-SDN | US Treasury OFAC | same service, `CONSOLIDATED.XML` |
| UN Security Council | UN Security Council | scsanctions.un.org, `consolidated.xml` |
| UK Sanctions List | UK FCDO | sanctionslist.fcdo.gov.uk, `UK-Sanctions-List.xml` |
| Canada SEMA | Global Affairs Canada | international.gc.ca, `sema-lmes.xml` (with its aliases in Latin, Cyrillic and Persian script) |
| EU consolidated | European Commission | the last public file, published 2026-10-23 (the download now needs an EU Login) |

`refresh.py` re-reads the lists every hour (a list that has not changed is not downloaded again), rebuilds the index, runs the tests and deploys only when a list changed. `/lists` always shows what is live.

## How a name is matched

- Names are folded (accents, case, punctuation) and split into words. Legal forms (Ltd, LLC, JSC, GmbH, "Public Joint Stock Company") and particles are set aside.
- Each word is compared with the listed words by spelling distance and by transliteration rules (Mohammed, Muhammad, Mohamed; Qaddafi, Gaddafi; Yuri, Iurii; Wladimir, Vladimir). Rare words weigh more than common ones. Cyrillic and Greek input is transliterated and also compared with the original-script names on the lists.
- A listed person also answers to the first given name plus the family name ("Imad Khamis" for "KHAMIS, Imad Mohammad Deeb"). That counts as a match for review, not a certain one.
- A weak alias that is written exactly on a list (not a bare common word) counts as a match for review. Spelling variants of a weak alias, one-word look-alikes and names that only share some words come back under `possible_matches` and are not counted as a match. A listed entity name with a word or two left out counts as a match for review when the words given are rare ones. Common words that happen to sit inside a listed name ("Maria Garcia" against "GAXIOLA GARCIA, Maria Elena") are shown as a partial overlap.
- A vessel type in front of the name ("M/T Long Xing 627", "MV Adler", "the tanker Akademik Primakov") is set aside. A name given with its IMO number is screened by both: the name and the number. A listed vessel name with a different IMO number comes back as a review that names both numbers.
- One wrong letter in one word of an otherwise listed name counts as a match for review when the words that are right are rare ones ("Peac Hill" for PEACE HILL). A look-alike of a common name ("Ming Chen" for "CHEN, Ting") stays a possible match.
- A name written with other spacing is found: "Hongsop Ri" for the listed "RI, Hong-Sop", "Alassad" for "al-Assad", "Nasr Allah" for "Nasrallah".
- Names in Arabic or Persian script meet the Latin listings through their consonants (Qasem and قاسم, Soleimani and سليماني). The match is a match for review, never a certain one. Names the lists carry in the original script are matched directly, with Arabic and Persian letter forms (ي and ی, ك and ک) folded together.
- Wallet addresses (EVM, Bitcoin, Tron, Solana and the other chains OFAC lists), IMO numbers and ID numbers are matched exactly.
- The request may name lists ("on the OFAC SDN list"). The verdict then covers those lists and `also_listed` says where else the name appears.
- A date of birth or country in the request is used. A different birth year turns a match into a review.

## Checked

- `node --test test/*.test.mjs` runs 79 tests: 43 on reading requests, 15 on the answers, 1 on the prepared index, 8 on vessels, IMO numbers and near matches, 7 on Arabic and Persian script and 5 on the two answer shapes.
- `node test/eval_fresh.mjs --n 250 --seed 7` builds its own inputs from the lists and from names that are not on them. Result on 3,410 inputs: 2,914 of 2,916 listed names and variants found (99.93 percent; exact names, aliases, "First Last" order, middle names dropped, one-letter typos, a reordered name with a typo, an alias with a typo, legal form left out, a long entity name with its first or last word left out, Cyrillic names, 190 wallet addresses, 80 IMO numbers) and 493 of 494 clean names kept clear (144 company names that are not listed, 250 common person names, 100 random addresses and IMO numbers; the one flagged name is "Anthony Hernandez", a fair short form of a listed "HERNANDEZ GUERRERO, Anthony").
- `node test/scripts_eval.mjs` puts names back as queries in the script the lists carry them in: 119 of 120 Arabic and Persian (the one left is the single word "محمد"), 116 of 116 Chinese-character names, 93 of 93 Korean, 70 of 70 Hebrew and 120 of 120 Cyrillic reach their own entry.
- `node test/arabic_eval.mjs` takes 500 Arabic-script names of listed entries and removes every Arabic-script name from the index, so only the Latin names are left to find: 277 of the 500 reach their entry through the consonants (the rest are translations such as "Defence Industries System" and long names).
- `node test/feed_battery.mjs feed.jsonl` runs every distinct name that real callers sent to this Intent in the public request feed (77 names in 6 hours) and compares the matched flag with the answer of the miner that served it: the same on 71. On the other 6 that miner answered "not listed" for names that are on the lists ("MV Adler", "M/T Long Xing 627", "Rostec State Corporation", "Сбербанк России", "Igor Chtchegolev" and the Arabic-script "قاسم سليماني").
- `node test/weak_alias.mjs`: of 300 weak a.k.a. names drawn from the lists, 269 (89.7 percent) count as matches for review. The rest are bare common words, nicknames and short abbreviations such as "Kalume" or "OSCAR".
- `node test/attribution.mjs`: for 1,500 random listed entries the answer names the right list and id in all 1,500.
- 39 more fresh queries (listed organisations and people, spelling variants, clean names, wallets, a vessel, Cyrillic names) were put to six other public sanctions miners next to this one. This service agreed with their majority on 31, was tied on 3 and differed on 5. On those five it was right against the lists: an OFAC-listed Tron wallet, a ship on the UK list, the Cyrillic names of Putin and Sberbank and the spelling "Kadirov" for Kadyrov.
- Answer time: 2 to 20 ms of work per request. The prepared index loads in about 0.5 seconds on a cold start on a laptop (1.3 seconds when built from the list files).

## Independence

The wallet that publishes this miner also holds the Evaluator adapter for this family on the devnode (registration 1453) and contributed 160 of the 4,143 eligible evaluation rows of the Intent. This miner was built from the official lists only and tested on inputs made for the purpose. The adapter and the evaluation pool were not read, run against or used to tune it.

## Files

- `lib/` the matcher: `text.mjs` (folding, similarity), `index.mjs` (search structures), `match.mjs` (candidates and scoring), `parse.mjs` (reading a request), `answer.mjs` (the answer).
- `api/index.js` the Vercel function. `data/index.json.gz` is the index built by `build_index.py`, `data/search.json.gz` its prepared copy that the function loads when it starts (`node prepare_index.mjs` writes it, `lib/prepared.mjs` reads it; it is not committed here and the function builds from the index when it is missing), `public/d/` the registered descriptor.
- `test/` the tests, `eval_fresh.mjs`, `regress.mjs` (run before every deploy) and `serve.mjs` (the same handler on a local port).

## Attribution

US Treasury OFAC data: US federal government work. UN Security Council Consolidated List: UN public data. Contains public sector information licensed under the Open Government Licence v3.0 (UK Sanctions List, FCDO). Contains information licensed under the Open Government Licence – Canada. EU: European Union, European Commission, CC BY 4.0, a normalized index of the last public Financial Sanctions file. Name matching is not identity confirmation: check a date of birth or an ID before acting.

Apache-2.0.
