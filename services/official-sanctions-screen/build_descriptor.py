#!/usr/bin/env python3
"""Writes the miner descriptor of the sanctions service and prints its SHA-256.

  build_descriptor.py [--base URL] [--out DIR]
The descriptor is what the Telegraph node reads at registration: it is served byte for byte at BASE/d/<slug>.yaml and its hash is registered on chain,
so any edit afterwards means an updateMiner transaction."""
import argparse, hashlib, json
from pathlib import Path
import yaml

HERE = Path(__file__).resolve().parent
SLUG = "official-sanctions-screen"
INTENT = "SANCTIONS_SCREENING_MATCH_GENERAL"
WALLET = "0x8b224783fe5b3c52b7db0cb9b1754f8812b75287"

NAME_DESC = ("The person, company, vessel, aircraft or crypto wallet address to screen, exactly as given, in any script. "
             "A date of birth or country written after it (\"Ivan Petrov, DOB 1974, Cyprus\") is read and used.")
QUESTION_DESC = ("The user's complete request in plain language, copied verbatim. Put the whole text here even when name is filled: "
                 "it is how a named list (\"on the OFAC SDN list\"), a date of birth or a country is picked up.")


def build(base):
    d = {
        "version": "1",
        "kind": "miner",
        "slug": SLUG,
        "protocol": "generic",
        "name": "Official sanctions lists screen (OFAC, UN, UK, Canada, EU)",
        "description": (
            "Screens a person, company, vessel, aircraft or crypto wallet against sanctions lists read from their publishers: the US Treasury OFAC SDN list and OFAC "
            "non-SDN consolidated lists, the UN Security Council Consolidated List, the UK Sanctions List (FCDO), Canada's SEMA and JVCFOA list and the EU consolidated "
            "list (the last public file, published 2026-10-23, because the EU download now needs an EU Login). About 39,500 entries and 100,000 names, re-read every day. "
            "Names are compared word by word after removing accents, punctuation and legal forms, so \"Vladimir Putin\" matches \"PUTIN, Vladimir Vladimirovich\", "
            "\"Bashar Al Asad\" matches \"AL-ASSAD, Bashar\" and a Cyrillic name matches its Latin listing. Aliases, original-script names, spelling variants and a family name "
            "with only the first given name are matched. Weak aliases and look-alike names are returned as possible matches, never as matches. Wallet addresses, IMO numbers "
            "and ID numbers are matched exactly. The request can name lists (\"on the OFAC SDN list\") and the answer then covers those lists. Every answer gives the verdict "
            "first, then the listed entries (list, id, programs, matched name), the lists checked with their publication dates and the best match score. "
            "Name matching is not identity confirmation."
        ),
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
                "path": "/screen",
                "external_path": "/screen",
                "method": "GET",
                "description": (
                    f"{INTENT}. Screens a name or wallet address against the OFAC SDN, OFAC non-SDN, UN, UK, Canada and EU lists and returns whether it matched, "
                    "the matching entries with list, id, programs and the name that matched, the lists checked with their dates and the best match score. "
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
        "output_schema": {
            "type": "object",
            "properties": {
                "answer": {"type": "string", "description": "The verdict first (Listed, Possible match or No match), then the entries and the lists checked with their dates."},
                "brief": {"type": "string", "maxLength": 80},
                "label": {"type": "string", "enum": ["BLOCK", "REVIEW", "CLEAR"]},
                "matched": {"type": "boolean", "description": "Whether the name matched an entry on a sanctions list."},
                "match_score": {"type": "number", "description": "Best name-match score, 0 to 1."},
                "confidence": {"type": "number"},
                "name": {"type": "string", "description": "The name or address screened."},
                "matches": {
                    "type": "array",
                    "description": "Matching entries, best first (at most 5).",
                    "items": {"type": "object", "properties": {"list": {"type": "string"}, "id": {"type": "string"}, "name": {"type": "string"}, "matched_name": {"type": "string"},
                                                               "type": {"type": "string"}, "programs": {"type": "array", "items": {"type": "string"}}, "score": {"type": "number"}}},
                },
                "possible_matches": {"type": "array", "description": "Close names that are not matches, for a person to review."},
                "lists": {"type": "array", "items": {"type": "string"}, "description": "Lists checked, each with its publication date."},
                "match_count": {"type": "integer"},
                "screened_at": {"type": "string"},
            },
            "required": ["answer", "matched", "name", "lists"],
        },
        "intent_mapping": {
            INTENT: {
                "endpoint": "/screen",
                "input": {"name": {"from": "name", "how": "The person, company, vessel or wallet address to screen, exactly as given. Put the user's whole request in question."}},
                "output": {
                    "name": {"path": "name"},
                    "matched": {"path": "matched"},
                    "matches": {"path": "matches", "how": "Copy every item whole, as written."},
                    "lists": {"path": "lists"},
                    "match_score": {"path": "match_score", "unit": "fraction (0-1)"},
                },
            }
        },
        "semantics": {
            "signal_mapping": {"label_field": "label", "reason_field": "answer", "confidence_field": "confidence"},
            "supported_intents": [INTENT],
        },
        "limitations": [{"code": "MAX_PARAM_LENGTH", "message": "name must be at most 300 characters", "param": "name", "property": "length", "value_num": 300, "operator": "lte"}],
    }
    return d


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="https://official-sanctions-screen.vercel.app")
    ap.add_argument("--out", default=str(HERE / "app" / "public" / "d"))
    a = ap.parse_args()
    d = build(a.base.rstrip("/"))
    text = yaml.safe_dump(d, sort_keys=False, allow_unicode=True, width=140)
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    p = out / f"{SLUG}.yaml"
    p.write_text(text)
    sha = hashlib.sha256(text.encode()).hexdigest()
    entry = {"intent": INTENT, "slug": SLUG, "route": "screen", "sha256": sha, "fee_address": WALLET, "min_price_usdc": 10000, "intents": [INTENT]}
    (HERE / "manifest_sanctions.json").write_text(json.dumps([entry], indent=1))
    print(f"{p} {len(text)} bytes sha256 {sha}")


if __name__ == "__main__":
    main()
