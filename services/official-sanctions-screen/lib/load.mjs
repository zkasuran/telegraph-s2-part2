// Loads the service's search structures: the prepared copy when it is there and valid, else the index built from scratch.
import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { readIndex, buildSearch } from "./index.mjs";
import { revive } from "./prepared.mjs";

export function loadSearch(dir) {
  const prepared = new URL("search.json.gz", dir).pathname;
  const index = new URL("index.json.gz", dir).pathname;
  if (existsSync(prepared)) {
    try { return { S: revive(JSON.parse(gunzipSync(readFileSync(prepared)).toString("utf8"))), via: "prepared" }; } catch (e) { console.log(JSON.stringify({ warn: "prepared index not used", why: String(e?.message || e).slice(0, 120) })); }
  }
  return { S: buildSearch(readIndex(index)), via: "built" };
}
