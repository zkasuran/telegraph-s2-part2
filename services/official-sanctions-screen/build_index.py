#!/usr/bin/env python3
"""Builds the sanctions index of the miner from the official lists, with nothing typed by hand.

  build_index.py [--raw DIR] [--out FILE] [--download]

Lists (each from its publisher, no account needed):
  OFAC_SDN   US Treasury OFAC Specially Designated Nationals, SDN.XML
  OFAC_CONS  US Treasury OFAC Consolidated (non-SDN) lists, CONSOLIDATED.XML
  UN         UN Security Council Consolidated List, consolidated.xml
  UK         UK Sanctions List (FCDO), UK-Sanctions-List.xml
  CA         Canada autonomous sanctions (SEMA and JVCFOA), sema-lmes.xml
  EU         EU consolidated financial sanctions. The public download now sends everyone to EU Login (checked 2026-12-18),
             so the last anonymous file (published 2026-10-23) is read from a normalized copy made on 2026-11-15, with that date stated.

The output is one gzip JSON file read by the service at start. Entry keys are short on purpose: the file is shipped with the function.
"""
import argparse
import gzip
import hashlib
import json
import os
import re
import subprocess
import sys
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
UA = "Mozilla/5.0 (compatible; sanctions-miner-build)"
SOURCES = {
    "OFAC_SDN": ("ofac_sdn.xml", "https://sanctionslistservice.ofac.treas.gov/api/PublicationPreview/exports/SDN.XML"),
    "OFAC_CONS": ("ofac_cons.xml", "https://sanctionslistservice.ofac.treas.gov/api/PublicationPreview/exports/CONSOLIDATED.XML"),
    "UN": ("un_consolidated.xml", "https://scsanctions.un.org/resources/xml/en/consolidated.xml"),
    "UK": ("uk_sanctions.xml", "https://sanctionslist.fcdo.gov.uk/docs/UK-Sanctions-List.xml"),
    "CA": ("canada_sema.xml", "https://www.international.gc.ca/world-monde/assets/office_docs/international_relations-relations_internationales/sanctions/sema-lmes.xml"),
}
LIST_META = {
    "OFAC_SDN": dict(name="OFAC SDN", full="US Treasury OFAC Specially Designated Nationals (SDN) List", authority="US Treasury OFAC", licence="US federal government work"),
    "OFAC_CONS": dict(name="OFAC non-SDN", full="US Treasury OFAC Consolidated (non-SDN) Sanctions Lists", authority="US Treasury OFAC", licence="US federal government work"),
    "UN": dict(name="UN Security Council", full="United Nations Security Council Consolidated List", authority="UN Security Council", licence="UN public data"),
    "UK": dict(name="UK Sanctions List", full="UK Sanctions List (FCDO)", authority="UK FCDO", licence="Open Government Licence v3.0"),
    "EU": dict(name="EU consolidated", full="EU Consolidated Financial Sanctions List", authority="European Commission", licence="CC BY 4.0"),
    "CA": dict(name="Canada SEMA", full="Canadian autonomous sanctions (SEMA and JVCFOA)", authority="Global Affairs Canada", licence="Open Government Licence - Canada"),
}
EU_SNAPSHOT_SRC = HERE.parent.parent / "miner-fix-2026-11-30" / "build" / "telegraph-s2-sanctionsplus" / "parts" / "worker.js"
EU_SNAPSHOT_CACHE = HERE / "data" / "eu_snapshot_2026-10-23.json"


def download(raw):
    raw.mkdir(parents=True, exist_ok=True)
    for code, (fn, url) in SOURCES.items():
        dst = raw / fn
        r = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(r, timeout=180) as resp, open(dst, "wb") as f:
            f.write(resp.read())
        print(f"downloaded {code}: {dst.stat().st_size} bytes")


def sha256(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def strip_ns(tag):
    return tag.rsplit("}", 1)[-1]


def txt(el, name):
    if el is None:
        return ""
    for c in el:
        if strip_ns(c.tag) == name:
            return (c.text or "").strip()
    return ""


def kids(el, name):
    return [c for c in el if strip_ns(c.tag) == name] if el is not None else []


def sub(el, name):
    for c in el:
        if strip_ns(c.tag) == name:
            return c
    return None


def clean(s):
    return re.sub(r"\s+", " ", (s or "")).strip()


def iso_date(s):
    s = (s or "").strip()
    m = re.match(r"^(\d{1,2})/(\d{1,2})/(\d{4})$", s)
    if m:
        # OFAC prints month first, the UK prints day first: the caller passes the right order
        return s
    return s


def add_alias(al, name, kind):
    name = clean(name)
    if not name:
        return
    for a in al:
        if a[0].lower() == name.lower():
            if kind in ("s", "p") and a[1] in ("w", "f"):
                a[1] = kind
            return
    al.append([name, kind])


# ---------------------------------------------------------------- OFAC (SDN and consolidated share one schema)
CRYPTO_RE = re.compile(r"^Digital Currency Address - (.+)$", re.I)
IMO_RE = re.compile(r"\bIMO\s*:?\s*(\d{7})\b", re.I)


def parse_ofac(path, code):
    out = []
    root = ET.parse(path).getroot()
    pub = ""
    rc = 0
    for c in root:
        if strip_ns(c.tag) == "publshInformation":
            pub = txt(c, "Publish_Date")
            rc = int(txt(c, "Record_Count") or 0)
    m = re.match(r"(\d{2})/(\d{2})/(\d{4})", pub)
    published = f"{m.group(3)}-{m.group(1)}-{m.group(2)}" if m else ""
    for e in root:
        if strip_ns(e.tag) != "sdnEntry":
            continue
        uid = txt(e, "uid")
        first, last = txt(e, "firstName"), txt(e, "lastName")
        typ = {"Individual": "p", "Entity": "e", "Vessel": "v", "Aircraft": "a"}.get(txt(e, "sdnType"), "e")
        primary = clean(f"{last}, {first}") if first and typ == "p" else clean((first + " " + last).strip() if typ != "p" else last)
        al = []
        for a in kids(sub(e, "akaList"), "aka") if sub(e, "akaList") is not None else []:
            af, al_ = txt(a, "firstName"), txt(a, "lastName")
            nm = clean(f"{al_}, {af}") if af and typ == "p" else clean((af + " " + al_).strip() if typ != "p" else al_)
            t = txt(a, "type").lower()
            kind = "w" if txt(a, "category").lower() == "weak" else ("f" if t.startswith("f.k.a") else "s")
            add_alias(al, nm, kind)
        progs = [clean(p.text) for p in kids(sub(e, "programList"), "program")] if sub(e, "programList") is not None else []
        dobs, nat, co, ids, cx, imo = [], [], [], [], [], []
        if sub(e, "dateOfBirthList") is not None:
            for d in kids(sub(e, "dateOfBirthList"), "dateOfBirthItem"):
                v = txt(d, "dateOfBirth")
                if v:
                    dobs.append(v)
        if sub(e, "nationalityList") is not None:
            for n in kids(sub(e, "nationalityList"), "nationality"):
                v = txt(n, "country")
                if v:
                    nat.append(v)
        if sub(e, "citizenshipList") is not None:
            for n in kids(sub(e, "citizenshipList"), "citizenship"):
                v = txt(n, "country")
                if v and v not in nat:
                    nat.append(v)
        if sub(e, "addressList") is not None:
            for a in kids(sub(e, "addressList"), "address"):
                v = txt(a, "country")
                if v and v not in co:
                    co.append(v)
        if sub(e, "idList") is not None:
            for i in kids(sub(e, "idList"), "id"):
                it, num = txt(i, "idType"), txt(i, "idNumber")
                if not num:
                    continue
                m = CRYPTO_RE.match(it)
                if m:
                    cx.append([m.group(1).upper(), num])
                else:
                    ids.append([it, num, txt(i, "idCountry")])
                    if "vessel registration" in it.lower() or "imo" in it.lower():
                        for mm in re.findall(r"\d{7}", num):
                            imo.append(mm)
        rem = clean(txt(e, "remarks"))
        for mm in IMO_RE.findall(rem):
            if mm not in imo:
                imo.append(mm)
        # crypto addresses are also written into the remarks of older records
        for mm in re.finditer(r"Digital Currency Address - ([A-Z0-9]+) ([A-Za-z0-9]{20,})", rem):
            pair = [mm.group(1).upper(), mm.group(2)]
            if pair not in cx:
                cx.append(pair)
        ent = {"L": code, "id": uid, "t": typ, "n": primary, "al": al, "pr": progs}
        if dobs:
            ent["dob"] = dobs
        if nat:
            ent["nat"] = nat
        if co:
            ent["co"] = co
        if ids:
            ent["ids"] = ids[:12]
        if cx:
            ent["cx"] = cx
        if imo:
            ent["imo"] = imo
        if rem:
            ent["rem"] = rem[:240]
        out.append(ent)
    return out, published, rc


# ---------------------------------------------------------------- UN
def parse_un(path):
    out = []
    root = ET.parse(path).getroot()
    gen = (root.attrib.get("dateGenerated") or "")[:10]
    for sect, typ, tag in (("INDIVIDUALS", "p", "INDIVIDUAL"), ("ENTITIES", "e", "ENTITY")):
        s = sub(root, sect)
        if s is None:
            continue
        for e in kids(s, tag):
            parts = [txt(e, k) for k in ("FIRST_NAME", "SECOND_NAME", "THIRD_NAME", "FOURTH_NAME")]
            parts = [p for p in parts if p]
            primary = clean(" ".join(parts))
            al = []
            for a in kids(e, "INDIVIDUAL_ALIAS" if typ == "p" else "ENTITY_ALIAS"):
                nm = txt(a, "ALIAS_NAME")
                if nm:
                    q = txt(a, "QUALITY").lower()
                    add_alias(al, nm, "w" if q.startswith("low") else "s")
            for k in ("NAME_ORIGINAL_SCRIPT",):
                v = txt(e, k)
                if v:
                    add_alias(al, v, "o")
            dobs, nat, co, ids = [], [], [], []
            for d in kids(e, "INDIVIDUAL_DATE_OF_BIRTH"):
                v = txt(d, "DATE") or txt(d, "YEAR") or txt(d, "FROM_YEAR")
                if v:
                    dobs.append(v[:10])
            for n in kids(e, "NATIONALITY"):
                for v in kids(n, "VALUE"):
                    if v.text:
                        nat.append(clean(v.text))
            for a in kids(e, "INDIVIDUAL_ADDRESS" if typ == "p" else "ENTITY_ADDRESS"):
                v = txt(a, "COUNTRY")
                if v and v not in co:
                    co.append(v)
            for d in kids(e, "INDIVIDUAL_DOCUMENT"):
                num = txt(d, "NUMBER")
                if num:
                    ids.append([txt(d, "TYPE_OF_DOCUMENT"), num, txt(d, "ISSUING_COUNTRY")])
            lt = ""
            for l in kids(e, "LIST_TYPE"):
                for v in kids(l, "VALUE"):
                    lt = clean(v.text)
            ent = {"L": "UN", "id": txt(e, "REFERENCE_NUMBER") or txt(e, "DATAID"), "t": typ, "n": primary, "al": al,
                   "pr": [txt(e, "UN_LIST_TYPE")] if txt(e, "UN_LIST_TYPE") else []}
            if txt(e, "LISTED_ON"):
                ent["on"] = txt(e, "LISTED_ON")
            if dobs:
                ent["dob"] = dobs
            if nat:
                ent["nat"] = nat
            if co:
                ent["co"] = co
            if ids:
                ent["ids"] = ids[:8]
            rem = clean(txt(e, "COMMENTS1"))
            if rem:
                ent["rem"] = rem[:240]
            out.append(ent)
    return out, gen, len(out)


# ---------------------------------------------------------------- UK
def parse_uk(path):
    out = []
    gen = ""
    for ev, el in ET.iterparse(path, events=("end",)):
        if el.tag == "DateGenerated":
            m = re.match(r"(\d{2})/(\d{2})/(\d{4})", el.text or "")
            if m:
                gen = f"{m.group(3)}-{m.group(2)}-{m.group(1)}"
        if el.tag != "Designation":
            continue
        kind_ = el.findtext("IndividualEntityShip") or ""
        typ = {"Individual": "p", "Entity": "e", "Ship": "v"}.get(kind_, "e")
        primary, al = "", []
        for nm in el.findall("Names/Name"):
            parts = [clean(nm.findtext(f"Name{i}")) for i in range(1, 7)]
            parts = [p for p in parts if p]
            full = clean(" ".join(parts))
            if typ == "p" and nm.findtext("Name6") and len(parts) > 1:
                full_disp = clean(nm.findtext("Name6") + ", " + " ".join(p for p in parts if p != clean(nm.findtext("Name6"))))
            else:
                full_disp = full
            nt = (nm.findtext("NameType") or "").lower()
            strength = (nm.findtext("AliasStrength") or "").lower()
            if nt == "primary name" and not primary:
                primary = full_disp
            elif nt.startswith("primary name"):
                add_alias(al, full_disp, "s")
            else:
                add_alias(al, full_disp, "w" if strength.startswith("weak") else "s")
        for nl in el.findall("NonLatinNames/NonLatinName"):
            add_alias(al, nl.findtext("NameNonLatinScript"), "o")
        if not primary and al:
            primary = al.pop(0)[0]
        dobs, nat, co, ids, imo = [], [], [], [], []
        for d in el.findall("IndividualDetails/Individual/DOBs/DOB"):
            v = clean(d.text)
            m = re.match(r"^(?:dd|\d{1,2})/(?:mm|\d{1,2})/(\d{4})$", v) or re.match(r"^(\d{4})$", v)
            if m:
                dobs.append(m.group(1) if v.startswith("dd/") or v.startswith("00") or "mm" in v else v)
            elif v:
                dobs.append(v)
        for d in el.findall("IndividualDetails/Individual/Nationalities/Nationality"):
            if clean(d.text):
                nat.append(clean(d.text))
        for a in el.findall("Addresses/Address"):
            c = clean(a.findtext("AddressCountry"))
            if c and c not in co:
                co.append(c)
        seen_ids = set()
        for p in el.findall(".//Passport"):
            num = clean(p.findtext("PassportNumber"))
            if num and num not in seen_ids:
                seen_ids.add(num)
                ids.append(["Passport", num, ""])
        for p in el.findall(".//NationalIdentifier"):
            num = clean(p.findtext("NationalIdentifierNumber"))
            if num and num not in seen_ids:
                seen_ids.add(num)
                ids.append(["National ID", num, ""])
        for x in el.findall("ShipDetails/Ship/IMONumbers/IMONumber"):
            m = re.search(r"\d{7}", x.text or "")
            if m:
                imo.append(m.group(0))
        for x in el.findall("EntityDetails/Entity/IMONumbers/IMONumber"):
            m = re.search(r"\d{7}", x.text or "")
            if m:
                imo.append(m.group(0))
        dd = clean(el.findtext("DateDesignated"))
        m = re.match(r"(\d{2})/(\d{2})/(\d{4})", dd)
        ent = {"L": "UK", "id": el.findtext("UniqueID") or "", "t": typ, "n": primary, "al": al,
               "pr": [clean(el.findtext("RegimeName"))] if el.findtext("RegimeName") else []}
        if m:
            ent["on"] = f"{m.group(3)}-{m.group(2)}-{m.group(1)}"
        if dobs:
            ent["dob"] = dobs
        if nat:
            ent["nat"] = nat
        if co:
            ent["co"] = co
        if ids:
            ent["ids"] = ids[:8]
        if imo:
            ent["imo"] = imo
        if el.findtext("UNReferenceNumber"):
            ent["un"] = el.findtext("UNReferenceNumber")
        el.clear()
        out.append(ent)
    return out, gen, len(out)


# ---------------------------------------------------------------- Canada
CA_LABEL = re.compile(r"\b(?:Belarusian|Belarussian|Russian|Ukrainian|Persian|Farsi|Arabic|Chinese|Korean|Burmese|Hebrew|Georgian|Armenian|Turkish|Latin|Cyrillic)\b[\s\u00a0]*:", re.I)
HAS_LATIN = re.compile(r"[A-Za-z]")
HAS_LETTER = re.compile(r"[^\W\d_]", re.U)


def ca_alias_pieces(text, entity_like):
    """Canada writes the aliases of a listing as one string: several names separated by commas, semicolons, slashes or "or", sometimes
    labelled "Belarusian:" or "Russian:". Returns (alias, kind) pairs: a name of two words or more is a strong alias, a single word is kept
    only for an entity, a name in another script is an original-script name."""
    t = clean((text or "").replace("\u00a0", " "))
    if not t:
        return []
    t = CA_LABEL.sub(";", t)
    parts = [clean(x).strip(" .\"'«»") for x in re.split(r"\s*;\s*|\s*,\s*|\s+or\s+|\s*/\s*", t)]
    parts = [x for x in parts if x and HAS_LETTER.search(x)]
    out = []
    for x in parts:
        variants = [x]
        if "(" in x and ")" in x:
            variants.append(clean(re.sub(r"\([^)]*\)", " ", x)))
        for v in variants:
            v = v.strip(" .\"'«»")
            if not v or not HAS_LETTER.search(v):
                continue
            words = len(v.split())
            if not HAS_LATIN.search(v):
                if len(re.findall(r"[^\W\d_]", v)) >= 4:
                    out.append((v, "o"))
            elif words >= 2:
                out.append((v, "s"))
            elif entity_like and len(v) >= 4:
                out.append((v, "w"))
    return out


def parse_ca(path):
    out = []
    root = ET.parse(path).getroot()
    latest = ""
    for r in root:
        if strip_ns(r.tag) != "record":
            continue
        last = ""
        given = ""
        country = ""
        item = ""
        sched = ""
        on = ""
        dob = ""
        ship = ""
        imo = ""
        alias_text = []
        for c in r:
            tag = strip_ns(c.tag)
            v = clean(c.text)
            if tag.startswith("Aliases"):
                alias_text.append(c.text or "")
                continue
            if tag.startswith("LastName"):
                last = v
            elif tag.startswith("GivenName"):
                given = v
            elif tag.startswith("Entity") and not last:
                last = v
            elif tag.startswith("Country"):
                country = v
            elif tag.startswith("Item"):
                item = v
            elif tag.startswith("Schedule"):
                sched = v
            elif tag.startswith("DateOfListing"):
                on = v
            elif tag.startswith("DateOfBirth"):
                dob = v
            elif tag.startswith("ShipName"):
                ship = v
            elif tag.startswith("ShipIMO") or tag.startswith("IMO"):
                imo = v
        if not (last or ship):
            continue
        typ = "p" if given else ("v" if ship else "e")
        name = ship or (clean(f"{last}, {given}") if given else last)
        ent = {"L": "CA", "id": f"Schedule {sched}, item {item}" if item and sched else item, "t": typ, "n": name, "al": [], "pr": [country.split(" / ")[0]] if country else []}
        if on:
            ent["on"] = on
            latest = max(latest, on)
        if dob and re.match(r"^\d{4}", dob):
            ent["dob"] = [dob]
        if imo:
            ent["imo"] = re.findall(r"\d{7}", imo)
        for at in alias_text:
            for piece, kind in ca_alias_pieces(at, typ == "e"):
                if piece.lower() != name.lower():
                    add_alias(ent["al"], piece, kind)
        out.append(ent)
    return out, latest, len(out)


# ---------------------------------------------------------------- EU (normalized copy of the last anonymous file)
def load_eu_snapshot():
    if EU_SNAPSHOT_CACHE.exists():
        return json.loads(EU_SNAPSHOT_CACHE.read_text())
    node = os.environ.get("NODE_BIN") or "node"
    js = r"""
const fs=require("fs");
const t=fs.readFileSync(process.argv[1],"utf8");
const i=t.indexOf("var initial = ");
const j=t.indexOf("\n",i);
let s=t.slice(i+"var initial = ".length,j).trim().replace(/;$/,"");
const d=new Function("return "+s)();
const eu=d.find(x=>/EU Consolidated/.test(x.source.list));
process.stdout.write(JSON.stringify({source:eu.source,records:eu.data.records,names:eu.data.names}));
"""
    r = subprocess.run([node, "-e", js, str(EU_SNAPSHOT_SRC)], capture_output=True, text=True, timeout=300)
    if r.returncode:
        sys.exit("cannot read the EU snapshot: " + r.stderr[-400:])
    EU_SNAPSHOT_CACHE.write_text(r.stdout)
    return json.loads(r.stdout)


def parse_eu():
    snap = load_eu_snapshot()
    src = snap["source"]
    recs = snap["records"]
    by = {}
    for idx, nm, display, quality in [(n[1], n[0], n[2], n[3]) for n in snap["names"]]:
        by.setdefault(idx, []).append((display, quality))
    out = []
    for idx, r in enumerate(recs):
        _sid, rid, primary, typ, countries, _x = r
        al = []
        for display, q in by.get(idx, []):
            if clean(display).lower() == clean(primary).lower():
                continue
            add_alias(al, display, "w" if q == "weak" else "s")
        ent = {"L": "EU", "id": rid, "t": "p" if typ == "Person" else "e", "n": clean(primary), "al": al, "pr": []}
        if countries:
            ent["nat"] = list(countries)
        out.append(ent)
    published = (src.get("published") or "")[:10]
    return out, published, len(out), src


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--raw", default=str(HERE / "data" / "raw"))
    ap.add_argument("--out", default=str(HERE / "data" / "index.json.gz"))
    ap.add_argument("--download", action="store_true")
    a = ap.parse_args()
    raw = Path(a.raw)
    if a.download:
        download(raw)
    lists = []
    entries = []
    parsers = [
        ("OFAC_SDN", lambda p: parse_ofac(p, "OFAC_SDN")),
        ("OFAC_CONS", lambda p: parse_ofac(p, "OFAC_CONS")),
        ("UN", parse_un),
        ("UK", parse_uk),
        ("CA", parse_ca),
    ]
    for code, fn in parsers:
        p = raw / SOURCES[code][0]
        ents, published, rc = fn(p)[:3]
        meta = dict(LIST_META[code], code=code, published=published, records=len(ents), url=SOURCES[code][1], sha256=sha256(p), fetched=datetime.fromtimestamp(p.stat().st_mtime, timezone.utc).strftime("%Y-%m-%dT%H:%MZ"))
        lists.append(meta)
        entries.extend(ents)
        print(f"{code}: {len(ents)} entries, published {published}")
    ents, published, rc, src = parse_eu()
    lists.append(dict(LIST_META["EU"], code="EU", published=published, records=len(ents), url="https://webgate.ec.europa.eu/fsd/fsf", sha256=src.get("sha256", ""), fetched=(src.get("fetched_at") or "")[:16] + "Z",
                      note="last public file before the EU moved the download behind EU Login"))
    entries.extend(ents)
    print(f"EU: {len(ents)} entries, published {published}")
    order = {m["code"]: i for i, m in enumerate(lists)}
    for e in entries:
        e["l"] = order[e.pop("L")]
    index = {"built_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "lists": lists, "entries": entries}
    blob = json.dumps(index, ensure_ascii=False, separators=(",", ":")).encode()
    with gzip.open(a.out, "wb", compresslevel=9) as f:
        f.write(blob)
    print(f"wrote {a.out}: {len(entries)} entries, {len(blob) / 1e6:.1f} MB json, {os.path.getsize(a.out) / 1e6:.1f} MB gzip")


if __name__ == "__main__":
    main()
