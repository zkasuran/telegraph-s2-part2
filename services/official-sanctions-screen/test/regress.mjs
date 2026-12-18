// Quick regression before a deploy: known listed and clean names, then a small fresh-input run. Exit code 1 on any failure.
import { execFileSync } from "node:child_process";
import { readIndex, buildSearch } from "../lib/index.mjs";
import { screen } from "../lib/answer.mjs";

const path = process.argv[2] || new URL("../data/index.json.gz", import.meta.url).pathname;
const S = buildSearch(readIndex(path));
const MUST_MATCH = ["Mahan Air", "Sberbank", "Garantex Europe OU", "Vladimir Putin", "Kim Jong Un", "Rosoboronexport", "Sovcomflot", "Bashar al-Assad", "Hezbollah", "Wagner Group", "Владимир Путин", "TFwjPScaJRCbSWVAywE1S1WgaUgSnyYUbD", "IMO 9562233"];
const MUST_CLEAR = ["Toyota Motor Corporation", "Apple Inc.", "Siemens AG", "Adaeze Okonkwo Farms", "Kestrel Pixel Labs", "Blue Heron Translations", "Coinbase Global, Inc.", "0xd90e2f925DA726b50C4Ed8D0Fb90Ad053324F31b", "0x4200000000000000000000000000000000000006"];
let bad = 0;
for (const n of MUST_MATCH) { const r = screen(S, { name: n }); if (!r.matched) { console.log("FAIL should match:", n, r.brief); bad++; } }
for (const n of MUST_CLEAR) { const r = screen(S, { name: n }); if (r.matched) { console.log("FAIL should be clear:", n, r.brief); bad++; } }
console.log(`known names: ${MUST_MATCH.length + MUST_CLEAR.length - bad} of ${MUST_MATCH.length + MUST_CLEAR.length} right`);
const out = execFileSync(process.execPath, [new URL("./eval_fresh.mjs", import.meta.url).pathname, "--n", "60", "--show", "0", "--seed", "11"], { encoding: "utf8", timeout: 240000, env: { ...process.env, INDEX_PATH: path } });
const m = out.match(/recall on listed names: (\d+)\/(\d+).*clean names kept clear: (\d+)\/(\d+)/);
if (!m) { console.log("no fresh-input result"); process.exit(1); }
const recall = m[1] / m[2], clean = m[3] / m[4];
console.log(`fresh inputs: recall ${(recall * 100).toFixed(2)} percent, clean ${(clean * 100).toFixed(2)} percent`);
if (recall < 0.985 || clean < 0.985) bad++;
process.exit(bad ? 1 : 0);
