/**
 * One reading, top to bottom. Every step takes the reading as the step before left it and adds what it finds. A step that
 * reaches a limit stops early and leaves the rest marked as open, so a reading always ends with an honest result.
 */
import type { Budget } from "../outbound/pace.ts";
import { findEffects } from "../update/effects.ts";
import { findAppRules } from "./app-rules.ts";
import { placeAreas } from "./areas.ts";
import { checkNewAndChanged } from "./check-facts.ts";
import { lookInNewOthers } from "./first-look.ts";
import { joinNews } from "./join-news.ts";
import { joinRepeats } from "./join-repeats.ts";
import { lookAtTouchedFacts, settleDoubts } from "./look-again.ts";
import { writeLostTasks } from "./lost-tasks.ts";
import { matchNewFacts } from "./match-new.ts";
import { proveNewTexts } from "./prove.ts";
import { readUnits } from "./read-units.ts";
import type { Reading } from "./reading.ts";
import { weighChanges } from "./weigh-changes.ts";

/** Of the money, for everything after the units are read and their facts proven. */
const SHARE_FOR_CHECKING = 0.3;

export async function readCode(reading: Reading, budget: Budget): Promise<void> {
  budget.keepBack(SHARE_FOR_CHECKING);
  // What holds for the whole app, then unit by unit: the tasks, what else matters, and the proof of each.
  await findAppRules(reading);
  await readUnits(reading, budget);
  budget.release();
  reading.limits.startFinishing();

  // What a change elsewhere did to facts whose own code is the same.
  if (reading.hasOldCode) await findEffects(reading);
  await lookAtTouchedFacts(reading);
  // News that several files show in parts, and those that a fact corrected just now tells already.
  await joinNews(reading);
  // Changes that are worth a person's time.
  const weighed = new Set<string>();
  await weighChanges(reading, weighed);

  // No two facts say the same: new ones against known ones, then new ones against each other.
  await matchNewFacts(reading, reading.hasOldCode ? "all" : "known");
  await joinRepeats(reading);
  await proveNewTexts(reading);

  // Known facts whose code was not found. Looking for them may have corrected more of them.
  await settleDoubts(reading);
  await weighChanges(reading, weighed);

  await lookInNewOthers(reading);

  // The second model looks at what is left, and what it asks and proposes is held against the code once more.
  await placeAreas(reading);
  const compared = new Set(reading.told.keys());
  await checkNewAndChanged(reading);
  await writeLostTasks(reading, true);
  await joinRepeats(reading, compared);
  await proveNewTexts(reading);
  await matchNewFacts(reading);
  await settleDoubts(reading);
  await placeAreas(reading);
}
