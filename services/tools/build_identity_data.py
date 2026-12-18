#!/usr/bin/env python3
"""Build lib/p2/data/identity.json.gz, the static snapshot behind the /company route.

The snapshot holds two public datasets:
  sec  identity facts of every SEC EDGAR filer in the SEC ticker file and every filer Wikidata links to a website:
       legal name, EIN, state of incorporation, SIC industry, business address, former names, tickers
  dom  a web-domain index from Wikidata: official website host -> item, label, CIK and LEI
  stb  monthly railroad employment from the U.S. Surface Transportation Board (49 CFR Part 1246): carrier mark -> month -> employees
       at mid-month in the six job groups 100 to 600 (public domain)

  build_identity_data.py wikidata-cik          Wikidata items with a CIK and a website
  build_identity_data.py wikidata-lei          Wikidata items with an LEI and a website (36 small queries)
  build_identity_data.py sec [--limit N]       SEC submissions headers, 5 requests a second, resumable
  build_identity_data.py stb                   the STB consolidated monthly employment file (one download, about 1.2 MB)
  build_identity_data.py pack                  write lib/p2/data/identity.json.gz from the downloaded parts

SEC refuses a User-Agent without a real contact address, so the contact comes from the environment variable
EVAL_CONTACT_EMAIL and is never written to a file. Working files go to ../identity-build/, outside the deployed app.
SEC EDGAR data is public domain (a work of the United States Government). Wikidata is CC0."""
import argparse
import gzip
import json
import os
import re
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP = HERE.parent
WORK = Path(os.environ.get("IDENTITY_BUILD_DIR", str(APP.parent / "identity-build")))
OUT = APP / "lib" / "p2" / "data" / "identity.json.gz"
PUBLIC_UA = "telegraph-answers-bundle/1.0 (+https://github.com/zkasuran/telegraph-s2-miners)"
WDQS = "https://query.wikidata.org/sparql"
TICKERS = "https://www.sec.gov/files/company_tickers.json"
SUB = "https://data.sec.gov/submissions/CIK{cik:010d}.json"
STB_CSV = "https://www.stb.gov/wp-content/uploads/STB-1246-ALL-CARRIERS.csv"
RATE_GAP = 0.2  # seconds between SEC request starts, 5 a second in total
_gate = threading.Lock()
_last = [0.0]


def sec_ua():
    c = os.environ.get("EVAL_CONTACT_EMAIL", "").strip()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", c):
        sys.exit("EVAL_CONTACT_EMAIL is not set to an email address: SEC refuses a User-Agent without one")
    return f"telegraph-answers-bundle/1.0 (zkasuran {c})"


def host_of(url):
    h = re.sub(r"^[a-z][a-z0-9+.-]*://", "", str(url).strip().lower())
    h = h.split("/")[0].split("?")[0].split("#")[0].split(":")[0].rstrip(".")
    return h[4:] if h.startswith("www.") else h


def sparql(q, tries=4):
    url = WDQS + "?format=json&query=" + urllib.parse.quote(q)
    last = None
    for t in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": PUBLIC_UA, "Accept": "application/sparql-results+json"})
            return json.load(urllib.request.urlopen(req, timeout=120))["results"]["bindings"]
        except Exception as e:
            last = e
            time.sleep(8 * (t + 1))
    raise RuntimeError(f"wikidata query failed: {str(last)[:100]}")


def rows_of(binds, key):
    out = []
    for b in binds:
        q = b["item"]["value"].rsplit("/", 1)[-1]
        out.append([q, b.get("label", {}).get("value", ""), b[key]["value"], b["site"]["value"]])
    return out


def cmd_wikidata_cik(_a):
    WORK.mkdir(parents=True, exist_ok=True)
    q = ('SELECT ?item ?label ?cik ?site WHERE { ?item wdt:P5531 ?cik ; wdt:P856 ?site . '
         '?item rdfs:label ?label . FILTER(LANG(?label) = "en") }')
    rows = rows_of(sparql(q), "cik")
    (WORK / "wd-cik.json").write_text(json.dumps(rows))
    print("wikidata items with a CIK and a website:", len(rows))


def cmd_wikidata_lei(_a):
    WORK.mkdir(parents=True, exist_ok=True)
    total = 0
    for ch in "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ":
        f = WORK / f"wd-lei-{ch}.json"
        if f.exists():
            total += len(json.loads(f.read_text()))
            continue
        q = ('SELECT ?item ?label ?lei ?site WHERE { ?item wdt:P1278 ?lei ; wdt:P856 ?site . '
             f'FILTER(STRSTARTS(?lei, "{ch}")) ?item rdfs:label ?label . FILTER(LANG(?label) = "en") }}')
        rows = rows_of(sparql(q), "lei")
        f.write_text(json.dumps(rows))
        total += len(rows)
        print(f"lei partition {ch}: {len(rows)} rows (running total {total})", flush=True)
        time.sleep(1.5)
    print("wikidata items with an LEI and a website:", total)


def sec_get(url, ua):
    for t in range(6):
        with _gate:
            wait = RATE_GAP - (time.time() - _last[0])
            if wait > 0:
                time.sleep(wait)
            _last[0] = time.time()
        try:
            req = urllib.request.Request(url, headers={"User-Agent": ua, "Accept": "application/json"})
            return urllib.request.urlopen(req, timeout=60).read()
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            if e.code in (403, 429, 503):
                time.sleep(30 * (t + 1))  # SEC asked us to slow down: back off, never hammer
                continue
            raise
        except Exception:
            time.sleep(3 * (t + 1))
    raise RuntimeError("SEC kept refusing: " + url)


def compact(cik, s):
    biz = (s.get("addresses") or {}).get("business") or {}
    ein = s.get("ein") or ""
    return [
        int(cik), s.get("name") or "", "" if ein in ("", "000000000") else ein,
        s.get("stateOfIncorporation") or "", s.get("stateOfIncorporationDescription") or "",
        str(s.get("sic") or ""), s.get("sicDescription") or "",
        biz.get("street1") or "", biz.get("street2") or "", biz.get("city") or "",
        biz.get("stateOrCountry") or "", biz.get("zipCode") or "", biz.get("stateOrCountryDescription") or "",
        [f.get("name") for f in (s.get("formerNames") or []) if f.get("name")][:4],
        list(s.get("tickers") or [])[:4], s.get("entityType") or "",
    ]


def cmd_sec(a):
    ua = sec_ua()
    WORK.mkdir(parents=True, exist_ok=True)
    tk = WORK / "tickers.json"
    if not tk.exists():
        raw = sec_get(TICKERS, ua)
        tk.write_bytes(raw)
    ticks = list(json.loads(tk.read_text()).values())
    ciks = {int(r["cik_str"]) for r in ticks}
    wd = WORK / "wd-cik.json"
    if wd.exists():
        ciks |= {int(r[2]) for r in json.loads(wd.read_text()) if re.fullmatch(r"\d{1,10}", r[2])}
    out = WORK / "sec.jsonl"
    done = set()
    if out.exists():
        for line in out.read_text().splitlines():
            try:
                done.add(json.loads(line)[0])
            except Exception:
                pass
    if a.only:
        ciks = {int(x) for x in a.only.split(",") if x.strip()}
    todo = sorted(c for c in ciks if c not in done)
    if a.limit:
        todo = todo[: a.limit]
    print(f"filers wanted {len(ciks)}, already downloaded {len(done)}, to fetch {len(todo)}", flush=True)
    lock = threading.Lock()
    count = [0, 0]  # fetched, not found

    def one(cik):
        body = sec_get(SUB.format(cik=cik), ua)
        with lock:
            with out.open("a") as fh:
                if body is None:
                    fh.write(json.dumps([cik, None]) + "\n")
                    count[1] += 1
                else:
                    fh.write(json.dumps(compact(cik, json.loads(body)), ensure_ascii=False) + "\n")
                    count[0] += 1
            n = count[0] + count[1]
            if n % 250 == 0:
                print(f"  {n}/{len(todo)} fetched, {count[1]} not found", flush=True)

    with ThreadPoolExecutor(3) as ex:
        list(ex.map(one, todo))
    print(f"sec done: {count[0]} records, {count[1]} not found", flush=True)


def cmd_stb(_a):
    WORK.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(STB_CSV, headers={"User-Agent": PUBLIC_UA})
    with urllib.request.urlopen(req, timeout=120) as r:
        body = r.read()
    if not body.startswith(b"pk_compilation_line_number") and b"railroad_aar_reporting_mark" not in body[:600]:
        sys.exit("the STB file does not have the expected header: the layout changed")
    (WORK / "stb.csv").write_bytes(body)
    print(f"stb: {len(body) // 1024} KB saved to {WORK / 'stb.csv'}", flush=True)


def pack_stb():
    """stb[mark][YYYY-MM] = [L100, L200, L300, L400, L500, L600]; only months that carry all six lines are kept."""
    import csv
    f = WORK / "stb.csv"
    if not f.exists():
        return {}
    cell = {}
    with f.open(encoding="utf-8", newline="") as fh:
        for r in csv.DictReader(fh):
            m = re.match(r"L([1-6]00)", r.get("sub_measure", ""))
            if not m or not r.get("fact_value", "").strip():
                continue
            key = (r["railroad_aar_reporting_mark"], r["report_period_start_date"][:7], int(m.group(1)) // 100 - 1)
            # a later line of the compilation is a later filing (amended rows carry report_amended_boolean 1): the last one wins
            line = int(r.get("pk_compilation_line_number") or 0)
            if key not in cell or line >= cell[key][0]:
                cell[key] = (line, int(float(r["fact_value"])))
    out = {}
    for (mark, ym, i), (_, v) in cell.items():
        out.setdefault(mark, {}).setdefault(ym, [None] * 6)[i] = v
    return {mk: {ym: row for ym, row in sorted(months.items()) if None not in row} for mk, months in sorted(out.items())}


def cmd_pack(_a):
    sec = {}
    f = WORK / "sec.jsonl"
    for line in f.read_text().splitlines():
        try:
            r = json.loads(line)
        except ValueError:
            continue  # the crawler may be writing the last line right now
        if len(r) > 2 and r[1]:
            sec.setdefault(str(r[0]), r[1:])
    dom = {}

    def add(rows, kind):
        # one entry per (domain, Wikidata item): [qid, label, cik, [lei, ...]]. An item can carry several LEIs, and all of them are kept.
        for q, label, ident, site in rows:
            h = host_of(site)
            if not re.fullmatch(r"[a-z0-9.-]+\.[a-z]{2,}", h):
                continue
            cik = str(int(ident)) if kind == "cik" and re.fullmatch(r"\d{1,10}", ident) else ""
            lei = ident.upper() if kind == "lei" and re.fullmatch(r"[A-Za-z0-9]{20}", ident) else ""
            cur = dom.setdefault(h, [])
            hit = next((e for e in cur if e[0] == q), None)
            if not hit:
                hit = [q, label, "", []]
                cur.append(hit)
            hit[2] = hit[2] or cik
            if lei and lei not in hit[3]:
                hit[3].append(lei)

    wd = WORK / "wd-cik.json"
    if wd.exists():
        add(json.loads(wd.read_text()), "cik")
    for p in sorted(WORK.glob("wd-lei-*.json")):
        add(json.loads(p.read_text()), "lei")
    tk = json.loads((WORK / "tickers.json").read_text()).values() if (WORK / "tickers.json").exists() else []
    data = {"built": time.strftime("%Y-%m-%d", time.gmtime()), "sec": sec, "dom": dom,
            "tick": {r["ticker"].upper(): int(r["cik_str"]) for r in tk}, "stb": pack_stb()}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with gzip.open(OUT, "wt", encoding="utf-8", compresslevel=9) as fh:
        json.dump(data, fh, ensure_ascii=False, separators=(",", ":"))
    n_stb = sum(len(v) for v in data["stb"].values())
    print(f"wrote {OUT} ({OUT.stat().st_size // 1024} KB): {len(sec)} filers, {len(dom)} domains, {len(data['tick'])} tickers, {n_stb} STB carrier-months")


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    for n, fn in (("wikidata-cik", cmd_wikidata_cik), ("wikidata-lei", cmd_wikidata_lei), ("sec", cmd_sec), ("stb", cmd_stb), ("pack", cmd_pack)):
        p = sub.add_parser(n)
        p.set_defaults(fn=fn)
        if n == "sec":
            p.add_argument("--limit", type=int, default=0)
            p.add_argument("--only", default="", help="comma separated CIKs: fetch only these")
    a = ap.parse_args()
    a.fn(a)


if __name__ == "__main__":
    main()
