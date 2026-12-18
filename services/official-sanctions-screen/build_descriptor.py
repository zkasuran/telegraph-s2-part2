#!/usr/bin/env python3
"""Writes the miner descriptors of the sanctions service and prints their SHA-256.

  build_descriptor.py [--base URL] [--out DIR] [--only SLUG]
Two registrations read the same engine. `official-sanctions-screen` answers on /screen with the full answer (verdict sentence, entries as objects, the lists with
their dates beside the plain list names). `official-sanctions-check` answers on /compact with the Intent's own fields and one sentence.
The descriptor is what the Telegraph node reads at registration: it is served byte for byte at BASE/d/<slug>.yaml and its hash is registered on chain,
so any edit afterwards means an updateMiner transaction."""
import argparse, hashlib, json
from pathlib import Path
import yaml

HERE = Path(__file__).resolve().parent
INTENT = "SANCTIONS_SCREENING_MATCH_GENERAL"
WALLET = "0x8b224783fe5b3c52b7db0cb9b1754f8812b75287"

NAME_DESC = ("The person, company, vessel, aircraft or crypto wallet address to screen, exactly as given, in any script. "
             "A date of birth or country written after it (\"Ivan Petrov, DOB 1974, Cyprus\") is read and used.")
QUESTION_DESC = ("The user's complete request in plain language, copied verbatim. Put the whole text here even when name is filled: "
                 "it is how a named list (\"on the OFAC SDN list\"), a date of birth or a country is picked up.")

COMMON = (
    "Screens a person, company, vessel, aircraft or crypto wallet against sanctions lists read from their publishers: the US Treasury OFAC SDN list and OFAC "
    "non-SDN consolidated lists, the UN Security Council Consolidated List, the UK Sanctions List (FCDO), Canada's SEMA and JVCFOA list and the EU consolidated "
    "list (the last public file, published 2026-10-23, because the EU download now needs an EU Login). About 39,500 entries and 111,000 names, re-read every hour. "
    "Names are compared word by word after removing accents, punctuation and legal forms, so \"Vladimir Putin\" matches \"PUTIN, Vladimir Vladimirovich\", "
    "\"Bashar Al Asad\" matches \"AL-ASSAD, Bashar\", \"M/T Long Xing 627\" matches the vessel LONG XING 627 and a Cyrillic or Arabic-script name matches its Latin listing. "
    "Aliases, original-script names, spelling variants and a family name with only the first given name are matched. A weak alias written exactly is a match for review; "
    "look-alike names are returned as possible matches and not as matches. Wallet addresses, IMO numbers and ID numbers are matched exactly. The request can name lists "
    "(\"on the OFAC SDN list\") and the answer then covers those lists. Name matching is not identity confirmation."
)

FULL_TAIL = (" Every answer gives the verdict first, then the listed entries (list, id, programs, matched name), the lists checked (plain names, with their publication "
             "dates in lists_checked) and the best match score.")
COMPACT_TAIL = (" The answer is the Intent's own fields: name, matched, matches (one line per listed entry with list, type, programs and id), lists (the lists checked), "
                "match_score (the best match score) and one sentence.")

VARIANTS = {
    "official-sanctions-screen": {
        "route": "screen",
        "title": "Official sanctions lists screen (OFAC, UN, UK, Canada, EU)",
        "tail": FULL_TAIL,
        "endpoint_tail": "returns whether it matched, the matching entries with list, id, programs and the name that matched, the lists checked with their dates and the best match score.",
    },
    "official-sanctions-check": {
        "route": "compact",
        "title": "Official sanctions lists check (OFAC, UN, UK, Canada, EU), compact answer",
        "tail": COMPACT_TAIL,
        "endpoint_tail": "returns whether it matched, one line per matching entry (list, type, programs, id), the lists checked and the best match score.",
    },
}


def build(base, slug):
    v = VARIANTS[slug]
    route = v["route"]
    d = {
        "version": "1",
        "kind": "miner",
        "slug": slug,
        "protocol": "generic",
        "name": v["title"],
        "description": COMMON + v["tail"],
        "base_url": base,
        "auth": {"type": "none"},
        "rate_limit_per_sec": 20,
        "cache_ttl_sec": 0,
        "circuit_threshold": 5,
        "circuit_cooldown_seconds": 30,
        "docs": {
            "website": base + "/",
            "repository": "https://github.com/zkasuran/telegraph-s2-part2/tree/main/services/official-sanctions-screen",
        },
        "endpoints": [
            {
                "path": f"/{route}",
                "external_path": f"/{route}",
                "method": "GET",
                "description": (
                    f"{INTENT}. Screens a name or wallet address against the OFAC SDN, OFAC non-SDN, UN, UK, Canada and EU lists and {v['endpoint_tail']} "
                    "Use it for \"Is Sberbank on the OFAC SDN list?\", \"Screen 'Ivan Petrov, DOB 1974, Cyprus' against OFAC and EU\" and \"Is this wallet sanctioned?\"."
                ),
                "intents": [INTENT],
                "params": {
                    "query": {
                        "required": [{"name": "name", "type": "string", "intents": ["*"], "description": NAME_DESC}],
                        "optional": [
                            {"name": "question", "type": "string", "intents": ["*"], "description": QUESTION_DESC},
                            {"name": "dob", "type": "string", "intents": ["*"], "description": "Date of birth or birth year of the person, when given (1974, 1974-05-12)."},
                            {"name": "country", "type": "string", "intents": ["*"], "description": "Country or nationality of the person or company, when given."},
                        ],
                    }
                },
            }
        ],
        "input_schema": {
            "type": "object",
            "properties": {
                "name": {"type": "string", "minLength": 1, "maxLength": 300, "description": NAME_DESC},
                "question": {"type": "string", "description": QUESTION_DESC},
                "dob": {"type": "string", "description": "Date of birth or birth year, when given."},
                "country": {"type": "string", "description": "Country or nationality, when given."},
            },
            "required": ["name"],
        },
    }
    if route == "screen":
        d["output_schema"] = {
            "type": "object",
            "properties": {
                "answer": {"type": "string", "description": "The verdict first (Listed, Possible match or No match), then the entries and what to do."},
                "brief": {"type": "string", "maxLength": 80},
                "label": {"type": "string", "enum": ["BLOCK", "REVIEW", "CLEAR"]},
                "matched": {"type": "boolean", "description": "Whether the name matched an entry on a sanctions list."},
                "match_score": {"type": "number", "description": "Best name-match score, 0 to 1, also for a name that is not listed."},
                "confidence": {"type": "number"},
                "name": {"type": "string", "description": "The name or address screened."},
                "matches": {
                    "type": "array",
                    "description": "Matching entries, best first (at most 4).",
                    "items": {"type": "object", "properties": {"list": {"type": "string"}, "id": {"type": "string"}, "name": {"type": "string"}, "matched_name": {"type": "string"},
                                                               "type": {"type": "string"}, "programs": {"type": "array", "items": {"type": "string"}}, "score": {"type": "number"}}},
                },
                "possible_matches": {"type": "array", "description": "Close names that are not matches, for a person to review."},
                "lists": {"type": "array", "items": {"type": "string"}, "description": "Lists checked, by name (OFAC SDN, UN Security Council and so on)."},
                "lists_checked": {"type": "array", "items": {"type": "string"}, "description": "The same lists, each with its publication date."},
                "match_count": {"type": "integer"},
                "screened_at": {"type": "string"},
            },
            "required": ["answer", "matched", "name", "lists"],
        }
        d["semantics"] = {"signal_mapping": {"label_field": "label", "reason_field": "answer", "confidence_field": "confidence"}, "supported_intents": [INTENT]}
    else:
        d["output_schema"] = {
            "type": "object",
            "properties": {
                "name": {"type": "string", "description": "The name or address screened."},
                "matched": {"type": "boolean", "description": "Whether the name matched an entry on a sanctions list."},
                "matches": {"type": "array", "items": {"type": "string"}, "description": "One line per matching entry: name (list; type; programs; id)."},
                "lists": {"type": "array", "items": {"type": "string"}, "description": "Lists checked, by name."},
                "match_score": {"type": "number", "description": "Best name-match score, 0 to 1."},
                "answer": {"type": "string", "description": "One sentence: Listed, Possible match or No match."},
                "possible_matches": {"type": "array", "items": {"type": "string"}, "description": "Close names that are not matches."},
            },
            "required": ["name", "matched", "matches", "lists", "match_score"],
        }
        d["semantics"] = {"signal_mapping": {"label_field": "matched", "reason_field": "answer"}, "supported_intents": [INTENT]}
    d["limitations"] = [{"code": "MAX_PARAM_LENGTH", "message": "name must be at most 300 characters", "param": "name", "property": "length", "value_num": 300, "operator": "lte"}]
    return d


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="https://official-sanctions-screen.vercel.app")
    ap.add_argument("--out", default=str(HERE / "app" / "public" / "d"))
    ap.add_argument("--only", default="", help="write one slug only")
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    manifest = []
    for slug, v in VARIANTS.items():
        if a.only and slug != a.only:
            continue
        text = yaml.safe_dump(build(a.base.rstrip("/"), slug), sort_keys=False, allow_unicode=True, width=140)
        p = out / f"{slug}.yaml"
        p.write_text(text)
        sha = hashlib.sha256(text.encode()).hexdigest()
        manifest.append({"intent": INTENT, "slug": slug, "route": v["route"], "sha256": sha, "fee_address": WALLET, "min_price_usdc": 10000, "intents": [INTENT]})
        print(f"{p} {len(text)} bytes sha256 {sha}")
    (HERE / "manifest_sanctions.json").write_text(json.dumps(manifest, indent=1))


if __name__ == "__main__":
    main()
