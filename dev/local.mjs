// For working on the reader: the same reading on a local clone, nothing sent to Clevera.
//   OPENAI_API_KEY=… ANTHROPIC_API_KEY=… node dev/local.mjs <repo> <commit> <out> [<out of the reading before>]
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fromLocal } from "../src/snapshot.mjs";
import { Models } from "../src/model.mjs";
import { Keys } from "../src/clevera.mjs";
import { readCode } from "../src/run.mjs";

const [repo, ref, out, prior] = process.argv.slice(2), at = (x) => execFileSync("git", ["-C", repo, "rev-parse", "--verify", `${x}^{commit}`]).toString().trim();
mkdirSync(out, { recursive: true });
const p = prior ? JSON.parse(readFileSync(`${prior}/result.json`, "utf8")) : null;
const m = new Models({ keys: new Keys({ openai: process.env.OPENAI_API_KEY, anthropic: process.env.ANTHROPIC_API_KEY }), capUsd: Number(process.env.CAP_USD ?? 5), log: (x) => appendFileSync(`${out}/log.ndjson`, `${JSON.stringify(x)}\n`) });
const r = await readCode(m, { commit: at(ref), snap: await fromLocal(repo, at(ref)), was: p ? { snap: await fromLocal(repo, p.result.commit), facts: p.result.facts, notes: p.notes } : null, progress: (s, d, t) => console.log(s, d, t, m.usd.toFixed(3)) });
writeFileSync(`${out}/result.json`, JSON.stringify(r, null, 1));
console.log(JSON.stringify({ facts: r.result.facts.length, changes: Object.fromEntries(Object.entries(r.result.changes).map(([k, v]) => [k, v.length])), ...r.result.receipt }));
