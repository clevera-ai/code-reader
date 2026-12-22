/**
 * The queue: every waiting unit is read, the most useful first. It ends early at the time limit, at the spending limit or
 * when the provider is out of reach; what was not read stays "waiting" and is where the next run goes on.
 */
import { ModelError } from "../outbound/model-error.ts";
import { readUnit } from "./read-unit.ts";
import { type Reading, waitingUnits } from "./reading.ts";
import { forEachTogether } from "./together.ts";

/** So many units without an answer, with none in between that got one, mean that the provider is down. */
const FAILURES_IN_A_ROW = 20;

export async function readUnits(reading: Reading): Promise<void> {
  const total = waitingUnits(reading).length;
  // A unit that got no answer is tried once more after all others.
  for (let round = 1; round <= 2; round++) {
    let failures = 0;
    reading.onProgress("reading", total - waitingUnits(reading).length, total);
    await forEachTogether(waitingUnits(reading), async (unit) => {
      if (reading.limits.readingIsOver) return;
      const isRead = await succeeds(reading, () => readUnit(reading, unit));
      failures = isRead ? 0 : failures + 1;
      if (failures >= FAILURES_IN_A_ROW) reading.limits.stopReading("provider");
      reading.onProgress("reading", total - waitingUnits(reading).length, total);
    });
  }
}

/**
 * Does one piece of work that asks the reader. False: it got no answer, and nothing was recorded. A limit that was reached
 * also ends the reading of everything else.
 */
export async function succeeds(reading: Reading, work: () => Promise<void>): Promise<boolean> {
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
