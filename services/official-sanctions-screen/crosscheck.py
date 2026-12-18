#!/usr/bin/env python3
"""Asks the same fresh queries to our local service and to the public endpoints of the other sanctions miners (as their descriptors declare them)
and prints where the matched flags disagree. A disagreement is only a lead: it is checked against the official lists by hand.

  crosscheck.py [--local http://127.0.0.1:8799] [--out data/crosscheck.json] [queries.txt]
About 5 calls per query, 0.5 s apart."""
import argparse, json, sys, time, urllib.parse, urllib.request

UA = {"User-Agent": "curl/8.5.0"}

def http(method, url, body=None, timeout=40):
    data = None
    h = dict(UA)
    if body is not None:
        data = json.dumps(body).encode()
        h["content-type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=h, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read().decode("utf-8", "replace"))
    except Exception as e:  # noqa: BLE001
        return {"_error": str(e)[:120]}

def q(s):
    return urllib.parse.quote(s)

MINERS = {
    "a1-preflight": lambda n: http("GET", f"https://telegraph-topaz.vercel.app/sanctions?query={q(n)}&name={q(n)}"),
    "sentinel": lambda n: http("POST", "https://telegraph-sentinel-ql8d.onrender.com/api/v1/miner/sanctions-screening", {"query": n, "name": n}),
    "intent-miner": lambda n: http("POST", "https://fraudrisk.onrender.com/sanctions-screening", {"name": n}),
    "truvian": lambda n: http("GET", f"https://truth.truvian.xyz/sanctions/screen?name={q(n)}"),
    "cachet": lambda n: http("POST", "https://sanctions.ajkadri.dev/screen", {"name": n}),
    "counterproof": lambda n: http("GET", f"https://counterproof-screener.vercel.app/verdict?name={q(n)}"),
}

def flag(r):
    if not isinstance(r, dict) or "_error" in r:
        return "E"
    for k in ("matched", "is_match"):
        if k in r:
            return "T" if r[k] else "F"
    if "on_list" in r:
        return "T" if r["on_list"] else "F"
    return "?"

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--local", default="http://127.0.0.1:8799")
    ap.add_argument("--out", default="data/crosscheck.json")
    ap.add_argument("file", nargs="?", default="data/crosscheck_queries.txt")
    a = ap.parse_args()
    queries = [l.strip() for l in open(a.file, encoding="utf-8") if l.strip() and not l.startswith("#")]
    rows = []
    names = ["ours"] + list(MINERS)
    print("query".ljust(46), " ".join(n[:6].ljust(6) for n in names))
    for qn in queries:
        row = {"q": qn}
        row["ours"] = http("GET", f"{a.local}/screen?name={q(qn)}")
        for k, fn in MINERS.items():
            row[k] = fn(qn)
            time.sleep(0.5)
        rows.append(row)
        fl = {k: flag(row[k]) for k in names}
        votes = [v for k, v in fl.items() if k != "ours" and v in "TF"]
        mark = ""
        if votes and fl["ours"] in "TF":
            maj = "T" if votes.count("T") > votes.count("F") else "F" if votes.count("F") > votes.count("T") else "="
            if maj != "=" and maj != fl["ours"]:
                mark = "  <== differs from the majority"
        print(qn[:44].ljust(46), " ".join(fl[n].ljust(6) for n in names) + mark, flush=True)
    json.dump(rows, open(a.out, "w"), ensure_ascii=False, indent=1)
    print("saved", a.out)

if __name__ == "__main__":
    main()
