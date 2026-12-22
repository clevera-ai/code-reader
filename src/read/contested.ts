/**
 * A new fact and a known one are about the same thing, and either they can't both be right, or the new one says more. The
 * known one was approved by a person, so it isn't replaced on the word of someone who only compared two texts: the reader
 * looks at it with the code of both in view, and what it says counts.
 */
import { askAgain } from "./look-again.ts";
import { currentText, type Reading, type ToldFact } from "./reading.ts";
import { forEachTogether } from "./together.ts";

export interface Contested {
  /** The known fact. */
  id: string;
  fresh: ToldFact;
  /** Both can be true, but the change brought something the known fact doesn't say. */
  addsToIt: boolean;
}

export interface Outcome {
  /** The known fact isn't where it was. */
  inDoubt: Contested[];
  unanswered: Contested[];
  /** The known fact is right without the news, so the news has to be told on its own. */
  apart: Contested[];
}

export async function askAboutContested(reading: Reading, contested: Contested[]): Promise<Outcome> {
  const byFact = new Map<string, Contested[]>();
  for (const each of contested) byFact.set(each.id, [...(byFact.get(each.id) ?? []), each]);
  const outcome: Outcome = { inDoubt: [], unanswered: [], apart: [] };
  await forEachTogether([...byFact], async ([id, group]) => {
    const before = JSON.stringify(currentText(reading, id));
    const isAnswered = await askAbout(reading, id, group);
    if (reading.doubts.has(id)) outcome.inDoubt.push(...group);
    else if (!isAnswered || !reading.told.has(id)) outcome.unanswered.push(...group);
    else if (JSON.stringify(currentText(reading, id)) === before)
      outcome.apart.push(...group.filter(({ addsToIt }) => addsToIt));
  });
  return outcome;
}

function askAbout(reading: Reading, id: string, group: Contested[]): Promise<boolean> {
  const files = group.flatMap(({ fresh }) => fresh.files);
  // One that wasn't found where it was is looked for where the new one is.
  const home = reading.doubts.has(id) ? undefined : reading.homes.get(id)?.unit;
  const unit = home ?? group[0].fresh.unit;
  // The reader needs the change in view to say that the change did it.
  const changes = files.flatMap((path) => reading.diffs.get(path) ?? []);
  if (changes.length > 0) reading.lookAgain.set(id, [...(reading.lookAgain.get(id) ?? []), ...changes]);
  const questions = group
    .filter(({ addsToIt }) => addsToIt)
    .map(({ fresh }) => ({
      id,
      question: `The same change also brought this: ${JSON.stringify(fresh.fact.statement)} Is it part of what this fact lists, so that the fact is incomplete without it? Then the verdict is "meaning", with it added.`,
    }));
  return askAgain(reading, unit, [id], { files, questions });
}
