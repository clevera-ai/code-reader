/**
 * Shows what the reader would read of local clones, without any AI: `node dev/coverage.ts <folder> [<folder> …]`.
 * One line for each clone, with the time and memory it took. Run it with one clone at a time for true memory numbers.
 */
import { basename } from "node:path";
import { readCommit } from "../src/fetch/snapshot.ts";
import { mostUsefulFirst } from "../src/select/order.ts";
import { mapOf } from "../src/select/map.ts";
import { makeUnits } from "../src/select/units.ts";
import type { ReadingPlan, Snapshot, Unit } from "../src/types.ts";
import { localArchive } from "./local-archive.ts";

const EVERYTHING: ReadingPlan = { product: "", shared: [], skip: [], rules: { rules: [], hashes: {} } };

for (const folder of process.argv.slice(2)) {
  const start = performance.now();
  const snapshot = await readCommit(localArchive(folder), "HEAD");
  const units = mostUsefulFirst(makeUnits(snapshot, EVERYTHING, null), snapshot);
  const seconds = (performance.now() - start) / 1000;
  requireEveryFile(snapshot, units);

  const map = mapOf(snapshot);
  const inUnits = units.flatMap((unit) => unit.files.map((path) => snapshot.files.get(path)!.tokens));
  console.log(
    [
      basename(folder).padEnd(12),
      `files ${snapshot.files.size + snapshot.leftOut.length}`,
      `selected ${snapshot.files.size}`,
      `tokens ${inMillions(map.tokens)}`,
      `units ${units.length}`,
      `tokens in units ${inMillions(inUnits.reduce((sum, tokens) => sum + tokens, 0))}`,
      `secrets ${snapshot.secretsHidden}`,
      `${seconds.toFixed(1)} s`,
      `${Math.round(process.resourceUsage().maxRSS / 1024)} MB`,
      map.languages
        .slice(0, 3)
        .map((language) => language.name)
        .join(", "),
    ].join(" | "),
  );
}

function requireEveryFile(snapshot: Snapshot, units: Unit[]): void {
  const inUnits = new Set(units.flatMap((unit) => unit.files));
  const forgotten = [...snapshot.files.keys()].filter((path) => !inUnits.has(path));
  if (forgotten.length > 0)
    throw new Error(`${forgotten.length} files are in no unit, such as ${forgotten[0]}`);
}

function inMillions(tokens: number): string {
  return `${(tokens / 1_000_000).toFixed(2)}M`;
}
