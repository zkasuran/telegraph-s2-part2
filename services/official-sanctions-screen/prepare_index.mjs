// node prepare_index.mjs [index.json.gz] [search.json.gz]: writes the prepared copy of the search structures next to the index.
import { writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { readIndex, buildSearch } from "./lib/index.mjs";
import { serialize } from "./lib/prepared.mjs";

const src = process.argv[2] || new URL("./data/index.json.gz", import.meta.url).pathname;
const dst = process.argv[3] || new URL("./data/search.json.gz", import.meta.url).pathname;
const S = buildSearch(readIndex(src));
const json = JSON.stringify(serialize(S));
writeFileSync(dst, gzipSync(json, { level: 9 }));
console.log(`prepared ${dst}: ${(json.length / 1e6).toFixed(1)} MB json`);
