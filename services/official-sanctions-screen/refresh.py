#!/usr/bin/env python3
"""Hourly refresh of the sanctions miner: re-reads the official lists, rebuilds the index, tests it and deploys only when a list changed.

  refresh.py            refresh now
  refresh.py --force    rebuild and deploy even when no list changed
  refresh.py --dry      download, build and test, but do not deploy

Steps: download each list (a failed download keeps the last good file and says so), build data/index.next.json.gz, compare with the deployed build,
stop when nothing changed, run the checks (list sizes, parse tests, known names, fresh-input run), copy the index into app/, deploy to Vercel,
check the live service and put the previous deployment back if the live check fails. The EU list stays the last public file (see build_index.py)."""
import argparse, hashlib, json, os, re, shutil, subprocess, sys, urllib.error, urllib.request
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP = HERE / "app"
RAW = HERE / "data" / "raw"
STATE = HERE / "state"
LIVE = "https://official-sanctions-screen.vercel.app"
NODE = os.environ.get("NODE_BIN") or str(Path.home() / ".nvm/versions/node/v26.15.0/bin/node")
ENV = dict(os.environ, PATH=str(Path(NODE).parent) + os.pathsep + os.environ.get("PATH", ""), NODE_BIN=NODE)
sys.path.insert(0, str(HERE))
import build_index as bi  # noqa: E402


def log(msg):
    print(datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), msg, flush=True)


def run(cmd, cwd=HERE, timeout=900, check=True):
    r = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=timeout, env=ENV)
    if check and r.returncode:
        raise SystemExit(f"failed: {' '.join(map(str, cmd))}\n{(r.stdout + r.stderr)[-1500:]}")
    return r


def get(url, timeout=40):
    return json.load(urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "curl/8.5.0"}), timeout=timeout))


def download_all():
    RAW.mkdir(parents=True, exist_ok=True)
    stale = []
    etag_file = STATE / "etags.json"
    tags = json.loads(etag_file.read_text()) if etag_file.exists() else {}
    for code, (fn, url) in bi.SOURCES.items():
        dst = RAW / fn
        tmp = dst.with_suffix(dst.suffix + ".part")
        try:
            headers = {"User-Agent": bi.UA}
            t = tags.get(code) or {}
            if dst.exists() and t.get("etag"):
                headers["If-None-Match"] = t["etag"]
            if dst.exists() and t.get("last_modified"):
                headers["If-Modified-Since"] = t["last_modified"]
            req = urllib.request.Request(url, headers=headers)
            try:
                resp = urllib.request.urlopen(req, timeout=240)
            except urllib.error.HTTPError as e:
                if e.code == 304:
                    continue  # the publisher says the file has not changed
                raise
            with resp, open(tmp, "wb") as f:
                f.write(resp.read())
            head = tmp.read_bytes()[:200].lstrip()
            if not head.startswith(b"<?xml") or tmp.stat().st_size < 100_000:
                raise RuntimeError("not an XML list")
            tmp.replace(dst)
            tags[code] = {"etag": resp.headers.get("ETag"), "last_modified": resp.headers.get("Last-Modified")}
        except Exception as e:  # noqa: BLE001
            tmp.unlink(missing_ok=True)
            stale.append(code)
            log(f"WARNING {code}: download failed ({str(e)[:90]}), keeping the last good file")
    etag_file.write_text(json.dumps(tags, indent=1))
    return stale


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--dry", action="store_true")
    a = ap.parse_args()
    STATE.mkdir(exist_ok=True)
    prev_meta = json.loads((STATE / "deployed.json").read_text()) if (STATE / "deployed.json").exists() else {}
    stale = download_all()
    nxt = HERE / "data" / "index.next.json.gz"
    out = run([sys.executable, "build_index.py", "--out", str(nxt)]).stdout
    log("built: " + " | ".join(l for l in out.strip().splitlines()[:-1]))
    import gzip
    idx = json.loads(gzip.open(nxt).read())
    meta = {"built_at": idx["built_at"], "lists": {L["code"]: {"published": L["published"], "records": L["records"], "sha256": L["sha256"]} for L in idx["lists"]}, "stale": stale, "entries": len(idx["entries"])}
    changed = [c for c, v in meta["lists"].items() if v["sha256"] != prev_meta.get("lists", {}).get(c, {}).get("sha256")]
    if not changed and not a.force:
        log("no list changed since the deployed build: nothing to do")
        return
    log(f"changed lists: {', '.join(changed) or 'none (forced)'}")
    # size checks against the deployed build
    for c, v in meta["lists"].items():
        old = prev_meta.get("lists", {}).get(c, {}).get("records")
        if old and not (0.85 * old <= v["records"] <= 1.15 * old):
            raise SystemExit(f"{c}: {v['records']} records against {old} before: refusing to deploy")
    if meta["entries"] < 35000:
        raise SystemExit(f"only {meta['entries']} entries: refusing to deploy")
    # put the new index and its prepared copy in the app, test them there, restore the old pair when anything fails
    data = APP / "data"
    backup_dir = STATE / "previous-data"
    backup_dir.mkdir(exist_ok=True)
    for fn in ("index.json.gz", "search.json.gz"):
        if (data / fn).exists():
            shutil.copyfile(data / fn, backup_dir / fn)

    def restore():
        for fn in ("index.json.gz", "search.json.gz"):
            if (backup_dir / fn).exists():
                shutil.copyfile(backup_dir / fn, data / fn)

    try:
        shutil.copyfile(nxt, data / "index.json.gz")
        run([str(Path(NODE)), "prepare_index.mjs"], cwd=APP, timeout=300)
        run([str(Path(NODE)), "--test", *sorted(str(f.relative_to(APP)) for f in (APP / "test").glob("*.test.mjs"))], cwd=APP, timeout=600)
        r = run([str(Path(NODE)), "test/regress.mjs"], cwd=APP, timeout=600, check=False)
        log("regression: " + " | ".join(r.stdout.strip().splitlines()[-2:]))
        if r.returncode:
            raise SystemExit("regression failed, not deploying:\n" + r.stdout[-800:])
    except BaseException:
        restore()
        raise
    if a.dry:
        restore()
        log("dry run: not deployed")
        return
    prev_url = (STATE / "last_deploy_url.txt").read_text().strip() if (STATE / "last_deploy_url.txt").exists() else ""
    d = run(["vercel", "deploy", "--prod", "--yes", "--name", "official-sanctions-screen"], cwd=APP, timeout=600)
    m = re.findall(r"https://official-sanctions-screen-[a-z0-9]+-[a-z0-9-]+\.vercel\.app", d.stdout + d.stderr)
    url = m[-1] if m else ""
    log(f"deployed {url}")
    ok = False
    try:
        h = get(LIVE + "/health")
        t = get(LIVE + "/screen?name=Mahan%20Air")
        c = get(LIVE + "/screen?name=Toyota%20Motor%20Corporation")
        ok = h.get("index_built") == idx["built_at"] and t.get("matched") is True and c.get("matched") is False
    except Exception as e:  # noqa: BLE001
        log(f"live check error: {str(e)[:100]}")
    if not ok:
        log("live check failed: restoring the previous deployment")
        restore()
        if prev_url:
            run(["vercel", "alias", "set", prev_url, "official-sanctions-screen.vercel.app"], cwd=APP, check=False)
        raise SystemExit("deploy rolled back")
    shutil.copyfile(nxt, HERE / "data" / "index.json.gz")
    (STATE / "deployed.json").write_text(json.dumps(meta, indent=1))
    (STATE / "last_deploy_url.txt").write_text(url + "\n")
    log(f"live: index {idx['built_at']}, lists " + ", ".join(f"{c} {v['published']}" for c, v in meta["lists"].items()))


if __name__ == "__main__":
    main()
