/**
 * A new fact and a known one are about the same thing and can't both be right. The known one was approved by a person, so it
 * isn't replaced on the word of someone who only compared two texts: the reader looks at it with the code of both in view,
 * and what it says counts. The new text is only used when the known fact isn't there any more.
 */
import { askAgain } from "./look-again.ts";
import type { Reading, ToldFact } from "./reading.ts";
import { forEachTogether } from "./together.ts";

export interface Contested {
  /** The known fact. */
  id: string;
  fresh: ToldFact;
}

/** Those whose known fact is in doubt after the look, or that got no answer. */
export interface Outcome {
  inDoubt: Contested[];
  unanswered: Contested[];
}

export async function askAboutContested(reading: Reading, contested: Contested[]): Promise<Outcome> {
  const byFact = new Map<string, Contested[]>();
  for (const each of contested) byFact.set(each.id, [...(byFact.get(each.id) ?? []), each]);
  const outcome: Outcome = { inDoubt: [], unanswered: [] };
  await forEachTogether([...byFact], async ([id, group]) => {
    const files = group.flatMap(({ fresh }) => fresh.files);
    // One that wasn't found where it was is looked for where the new one is.
    const home = reading.doubts.has(id) ? undefined : reading.homes.get(id)?.unit;
    const unit = home ?? group[0].fresh.unit;
    // What the reader hears about the change is what it needs to say that the change did it.
    const changes = files.flatMap((path) => reading.diffs.get(path) ?? []);
    if (changes.length > 0) reading.lookAgain.set(id, [...(reading.lookAgain.get(id) ?? []), ...changes]);
    await askAgain(reading, unit, [id], { files });
    if (reading.told.has(id)) return;
    if (reading.doubts.has(id)) outcome.inDoubt.push(...group);
    else outcome.unanswered.push(...group);
  });
  return outcome;
}
