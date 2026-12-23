/**
 * The queue: every waiting unit is read, the most useful first. It ends early at the time limit, at the spending limit or
 * when the provider is out of reach; what was not read stays "waiting" and is where the next run goes on.
 */
import { ModelError } from "../outbound/model-error.ts";
import type { Budget } from "../outbound/pace.ts";
import type { NotedUnit } from "../types.ts";
import { proveNewTexts } from "./prove.ts";
import { readChanges, unitsReadTogether } from "./read-changes.ts";
import { readUnit } from "./read-unit.ts";
import { type Reading, waitingUnits } from "./reading.ts";
import { AT_ONCE, forEachTogether } from "./together.ts";

/** So many units without an answer, with none in between that got one, mean that the provider is down. */
const FAILURES_IN_A_ROW = 20;
/** More than a unit with all its calls costs. */
const MOST_USD_PER_UNIT = 0.12;

export async function readUnits(reading: Reading, budget: Budget): Promise<void> {
  const total = waitingUnits(reading).length;
  // A unit that got no answer is tried once more after all others.
  for (let round = 1; round <= 2; round++) {
    let failures = 0;
    // With little money left, units started together would use it up before any of them is finished.
    const affordable = Math.max(1, Math.floor(budget.left / MOST_USD_PER_UNIT));
    reading.onProgress("reading", total - waitingUnits(reading).length, total);
    await forEachTogether(
      jobsFor(reading),
      async (units) => {
        if (reading.limits.readingIsOver) return;
        const isRead = await askSafely(reading, () => readJob(reading, units));
        failures = isRead ? 0 : failures + 1;
        if (failures >= FAILURES_IN_A_ROW) reading.limits.stopReading("provider");
        reading.onProgress("reading", total - waitingUnits(reading).length, total);
      },
      Math.min(AT_ONCE, affordable),
    );
  }
}

/** Units that were read before are read for what changed in them, several at a time; all others whole, one by one. */
function jobsFor(reading: Reading): NotedUnit[][] {
  const waiting = waitingUnits(reading);
  const isChanged = ({ id }: NotedUnit) => reading.unitChanges.has(id);
  const changed = unitsReadTogether(reading, waiting.filter(isChanged));
  return [...changed, ...waiting.filter((unit) => !isChanged(unit)).map((unit) => [unit])];
}

async function readJob(reading: Reading, units: NotedUnit[]): Promise<void> {
  if (reading.unitChanges.has(units[0].id)) return readChanges(reading, units);
  await readUnit(reading, units[0]);
  // Right away, while the provider still remembers this code. News of an update are joined before they are proven.
  if (!reading.hasOldCode) await proveNewTexts(reading, units[0].id);
}

/**
 * Does one piece of work that asks the reader. When the reader doesn't answer, the run goes on: this gives back false, and
 * nothing was recorded. A limit that was reached also ends the reading of everything else.
 */
export async function askSafely(reading: Reading, work: () => Promise<void>): Promise<boolean> {
  try {
    await work();
    return true;
  } catch (error) {
    if (!(error instanceof ModelError)) throw error;
    if (error.problem === "cap") reading.limits.stopReading("cap");
    if (error.problem === "refused") reading.limits.stopReading("provider");
    return false;
  }
}
