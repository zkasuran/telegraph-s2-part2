#!/usr/bin/env python3
"""Checks the claims of this repository against the Telegraph devnode and against the files here. Standard library only; every request has a timeout.

  python3 verify.py            all checks
  python3 verify.py --offline  only the checks that read files in this repository

Exit 0 when every check passes. The node changes over time: adapter ranks and miner scores move, and the check says what it read. What must stay
true are the descriptor hashes, the registrations, the adapter decisions that made them canonical and the evaluation row counts."""
import hashlib
import json
import sys
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
NODE = "https://devnode.telegraphprotocol.com"
WALLET = "0x8b224783fe5b3c52b7db0cb9b1754f8812b75287"
OFFLINE = "--offline" in sys.argv
fails = []


def get(path):
    req = urllib.request.Request(NODE + path, headers={"User-Agent": "curl/8.5.0"})
    return json.load(urllib.request.urlopen(req, timeout=60))


def check(label, ok, detail=""):
    print(("ok   " if ok else "FAIL ") + label + (f"  {detail}" if detail else ""))
    if not ok:
        fails.append(label)


def main():
    manifest = json.loads((ROOT / "descriptors" / "manifest.json").read_text())
    regs = json.loads((ROOT / "evidence" / "registrations.json").read_text())

    # 1. descriptors equal the manifest, byte for byte
    for m in manifest:
        h = hashlib.sha256((ROOT / "descriptors" / f"{m['slug']}.yaml").read_bytes()).hexdigest()
        check(f"descriptor {m['slug']} equals the manifest", h == m["sha256"], h[:16])

    # 2. the services' own copy of each descriptor is the same file
    for m in manifest:
        a = (ROOT / "descriptors" / f"{m['slug']}.yaml").read_bytes()
        own = ROOT / "services" / m["slug"] / "public" / "d" / f"{m['slug']}.yaml"
        shared = sorted((ROOT / "services").glob(f"*/public/d/{m['slug']}.yaml"))  # two registrations can read one service folder
        path = own if own.exists() else (shared[0] if shared else ROOT / "services" / "public" / "d" / f"{m['slug']}.yaml")
        check(f"{path.relative_to(ROOT)} equals descriptors/", a == path.read_bytes())

    # 3. the evaluation cards hold no row text and the node-state file matches its parts
    state = json.loads((ROOT / "eval-pool" / "node-state.json").read_text())
    check("node-state.json row total equals the sum over Intents", sum(sum(v["by_status"].values()) for v in state["intents"].values()) == sum(state["by_status"].values()), str(state["by_status"]))
    cards = list((ROOT / "eval-pool" / "cards").glob("*.card.json"))
    check("one provenance card per Intent", len(cards) == len(state["intents"]), f"{len(cards)} cards")
    for c in cards:
        keys = set(json.loads(c.read_text()))
        check(f"{c.name} holds no row fields", not (keys & {"prompt", "truth", "chosen", "rejected"}))

    # 4. the MCP evidence holds a receipt for each service
    rec = json.loads((ROOT / "evidence" / "mcp-receipts.json").read_text())
    check("every MCP ask carries a receipt hash", all((r["result"].get("receipt") or {}).get("receipt_hash", "").startswith("0x") for r in rec), f"{len(rec)} asks")

    if OFFLINE:
        return
    # 5. the node holds the registrations and the same descriptor hashes
    for r in regs:
        m = get(f"/api/miners/{r['id']}")["miner"]
        if r.get("status") == "active":
            check(f"registration {r['id']} {r['slug']}: node hash equals the manifest and the miner is active", m["yaml_hash"] == r["yaml_hash"] and m["activation_status"] == "active", m["activation_status"])
        else:
            check(f"registration {r['id']} {r['slug']}: node hash equals the manifest (state {m['activation_status']}, recorded as {r.get('status')})", m["yaml_hash"] == r["yaml_hash"], m["activation_status"])
        h = hashlib.sha256(urllib.request.urlopen(urllib.request.Request(m["yaml_url"], headers={"User-Agent": "curl/8.5.0"}), timeout=60).read()).hexdigest()
        check(f"  served descriptor {m['yaml_url'].rsplit('/', 1)[-1]} equals the registered hash", h == m["yaml_hash"])

    # 6. every adapter page is still canonical for its Intent (the node's own record)
    for p in sorted((ROOT / "wasm").glob("*/node-record.json")):
        rid = json.loads(p.read_text())["registration_id"]
        w = get(f"/api/wasm/{rid}")["wasm"]
        check(f"adapter {rid} {w['intent_id']}: active and canonical", w["activation_status"] == "active" and w["stage"] == "canonical", f"rank {(w.get('eval') or {}).get('rank')}, champion {w.get('is_champion')}")

    # 7. the node still holds the evaluation rows (the count may only grow)
    for intent, v in sorted(state["intents"].items()):
        d = get("/api/evalpool/submissions/mine?" + urllib.parse.urlencode({"submitter": WALLET, "intent_id": intent, "limit": 5000}))
        check(f"{intent}: node holds at least {v['rows']} rows for the wallet", len(d["rows"]) >= v["rows"], f"{len(d['rows'])} now")


if __name__ == "__main__":
    main()
    print("\n" + ("all checks passed" if not fails else f"{len(fails)} check(s) failed: {fails[:5]}"))
    sys.exit(1 if fails else 0)
