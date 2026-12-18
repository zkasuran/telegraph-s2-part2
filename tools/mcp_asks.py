#!/usr/bin/env python3
"""Ask each new Part 2 miner one real question through Telegraph MCP (telegraph_ask_miner), the way a consumer would.

  mcp_asks.py [slug ...] [--dry]      (no slug: every Part 2 miner without a successful ask yet)

Starts the published MCP package (API key mode: set TELEGRAPH_API_KEY in the environment, the key is never written anywhere), sends newline-delimited JSON-RPC
(initialize, notifications/initialized, tools/call) and appends one line per ask to logs/mcp-asks.jsonl.
A miner that already has a successful ask in the log is skipped, so the timer can fire several times. Cost about 0.01 USD per ask."""
import argparse, json, os, select, subprocess, sys, time
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
LOG = HERE.parent / "evidence" / "mcp-receipts.jsonl"
RUN = ["npx", "-y", "@telegraphprotocol/telegraph-protocol-mcp@2.4.0"]

ASKS = {
    "pubmed-paper-search": ("ACADEMIC_SEARCH_GENERAL", "Find recent peer-reviewed papers on GLP-1 receptor agonists and cardiovascular outcomes."),
    "arxiv-preprint-search": ("ACADEMIC_SEARCH_GENERAL", "Find the top 3 papers on state space models for long sequence modeling."),
    "clinical-trials-research": ("RESEARCH_QUERY_GENERAL", "Which phase 3 trials of tirzepatide in heart failure are currently recruiting, and who sponsors them?"),
    "fda-drug-research": ("RESEARCH_QUERY_GENERAL", "What are the boxed warnings and the most reported adverse events for ciprofloxacin?"),
    "who-health-statistics-research": ("RESEARCH_QUERY_GENERAL", "What was the maternal mortality ratio in Bangladesh in 2020 according to WHO?"),
    "wikipedia-fact-check": ("FACT_CHECK_GENERAL", "Is it true that Napoleon Bonaparte was unusually short for his time?"),
    "pubmed-fact-check": ("FACT_CHECK_GENERAL", "Is it true that antibiotics are effective against the common cold?"),
    "wikipedia-question-answering": ("QUESTION_ANSWERING_GENERAL", "Who proposed the theory of continental drift and in which year did he publish it?"),
    "european-company-registers": ("CORPORATE_REGISTRY_LOOKUP_GENERAL", "What is the registration number and status of Orkla ASA in Norway?"),
    "wikidata-company-profile": ("B2B_IDENTITY_ENRICHMENT_GENERAL", "Give me the company profile for adyen.com: headquarters, industry and employees."),
    "google-news-headlines": ("NEWS_SEARCH_GENERAL", "What is the latest news on the James Webb Space Telescope?"),
    "code-review-static-scan": ("CODE_REVIEW_GENERAL", "Review this Python function for bugs:\n\ndef paginate(items, page, size):\n    start = page * size\n    return items[start:start + size]\n\ndef average(xs):\n    return sum(xs) / len(xs)"),
    "official-sanctions-screen": ("SANCTIONS_SCREENING_MATCH_GENERAL", "Is the carrier Mahan Air on the OFAC SDN list? Screen it before we pay the freight invoice."),
    "official-sanctions-check": ("SANCTIONS_SCREENING_MATCH_GENERAL", "Is the Russian bank Sberbank on the OFAC SDN list? Screen it before we open the account."),
}


class Mcp:
    def __init__(self):
        self.p = subprocess.Popen(RUN, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, bufsize=1)
        self.n = 0
        self.call("initialize", {"protocolVersion": "2024-11-05", "capabilities": {}, "clientInfo": {"name": "p2-asks", "version": "1"}}, 60)
        self.p.stdin.write(json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized"}) + "\n")
        self.p.stdin.flush()

    def call(self, method, params, timeout=150):
        self.n += 1
        mid = self.n
        self.p.stdin.write(json.dumps({"jsonrpc": "2.0", "id": mid, "method": method, "params": params}) + "\n")
        self.p.stdin.flush()
        end = time.time() + timeout
        while time.time() < end:
            r, _, _ = select.select([self.p.stdout], [], [], 2)
            if not r:
                continue
            line = self.p.stdout.readline()
            if not line:
                raise RuntimeError("mcp server closed")
            try:
                msg = json.loads(line)
            except ValueError:
                continue
            if msg.get("id") == mid:
                return msg
        raise TimeoutError(f"{method} timed out")

    def close(self):
        try:
            self.p.stdin.close()
            self.p.terminate()
        except Exception:
            pass


def done():
    out = set()
    if LOG.exists():
        for line in LOG.read_text().splitlines():
            try:
                r = json.loads(line)
            except ValueError:
                continue
            if r.get("ok"):
                out.add(r["slug"])
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry", action="store_true")
    ap.add_argument("only", nargs="*")
    a = ap.parse_args()
    LOG.parent.mkdir(exist_ok=True)
    todo = [s for s in ASKS if (not a.only or s in a.only) and s not in done()]
    print(f"{len(todo)} miners to ask")
    if a.dry or not todo:
        return
    mcp = Mcp()
    try:
        for slug in todo:
            intent, question = ASKS[slug]
            rec = {"at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "slug": slug, "intent": intent}
            try:
                msg = mcp.call("tools/call", {"name": "telegraph_ask_miner", "arguments": {"miner": slug, "question": question, "intent": intent, "payment": "escrow"}}, 170)
                res = msg.get("result", {})
                text = "".join(c.get("text", "") for c in res.get("content", []) if isinstance(c, dict))
                rec.update(ok=not res.get("isError") and "error" not in msg and bool(text), answer=text)
                if msg.get("error"):
                    rec.update(ok=False, error=str(msg["error"])[:300])
            except Exception as e:
                rec.update(ok=False, error=f"{type(e).__name__} {str(e)[:200]}")
            with LOG.open("a") as f:
                f.write(json.dumps(rec, ensure_ascii=False) + "\n")
            print(f"{'ok ' if rec['ok'] else 'FAIL'} {slug:34} {(rec.get('answer') or rec.get('error') or '')[:100]!r}")
            time.sleep(5)
    finally:
        mcp.close()


if __name__ == "__main__":
    main()
