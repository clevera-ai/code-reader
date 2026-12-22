/**
 * One reading, top to bottom. Every step takes the reading as the step before left it and adds what it finds. A step that
 * reaches a limit stops early and leaves the rest marked as open, so a reading always ends with an honest result.
 */
import type { Budget } from "../outbound/pace.ts";
import { findEffects } from "../update/effects.ts";
import { placeAreas } from "./areas.ts";
import { checkNewAndChanged } from "./check-facts.ts";
import { joinNews } from "./join-news.ts";
import { lookAtTouchedFacts, settleDoubts } from "./look-again.ts";
import { matchNewFacts } from "./match-new.ts";
import { readUnits } from "./read-units.ts";
import type { Reading } from "./reading.ts";
import { weighChanges } from "./weigh-changes.ts";

/** Of the money, for everything after the reading itself. */
const SHARE_FOR_CHECKING = 0.2;

export async function readCode(reading: Reading, budget: Budget): Promise<void> {
  budget.keepBack(SHARE_FOR_CHECKING);
  await readUnits(reading, budget);
  budget.release();
  reading.limits.startFinishing();

  // What a change elsewhere did to facts whose own code is the same.
  await findEffects(reading);
  await lookAtTouchedFacts(reading);

  // Changes that are worth a person's time.
  await weighChanges(reading);

  // News that several files show in parts.
  await joinNews(reading);

  // New facts that are known ones in other words, then known facts whose code was not found.
  await matchNewFacts(reading);
  await settleDoubts(reading);

  await placeAreas(reading);
  await checkNewAndChanged(reading);
  // The checker's questions may have brought new facts.
  await matchNewFacts(reading);
  await placeAreas(reading);
}
