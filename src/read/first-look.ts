/**
 * The first run that has another repository to look things up in. The facts there are were written without it, and code that
 * didn't change is not read again. So those that share names with the other code are held against it once.
 */
import type { Snapshot } from "../types.ts";
import { isSameToReaders } from "./fact-text.ts";
import { elsewhereOf, namesShared } from "./other-code.ts";
import { promptFrom } from "./prompt.ts";
import { prove } from "./prove.ts";
import { keepKnownText, plainFact, type Reading, tell, type ToldFact } from "./reading.ts";
import { forEachTogether } from "./together.ts";

const WHY = "Another repository of this product says more about this.";

export async function lookInNewOthers(reading: Reading): Promise<void> {
  const others = (reading.snapshot.others ?? []).filter(({ name }) => !(name in reading.otherCommits));
  if (others.length === 0) return;
  const facts = factsToHoldAgainst(reading, { ...reading.snapshot, others });
  let isAnswered = true;
  await forEachTogether([...Map.groupBy(facts, ({ unit }) => unit)], async ([unit, group]) => {
    const question = promptFrom("prove-elsewhere");
    const claims = group.map((told) => ({ told, question }));
    isAnswered = (await prove(reading, unit, claims)) && isAnswered;
  });
  for (const told of facts) {
    const { elsewhere = [] } = told;
    const isSame = isSameToReaders(told.fact, plainFact(reading.known.get(told.id)!));
    // Without a line from there, it is only another way to say what a person approved.
    if (!told.proven || isSame || elsewhere.length === 0) keepKnownText(reading, told);
    told.elsewhere = elsewhereOf(reading.homes.get(told.id), { elsewhere });
  }
  // Else the next run does it.
  if (!isAnswered) return;
  for (const { name, snapshot } of others) reading.otherCommits[name] = snapshot.commit;
}

/** Known facts that this run left as they were. */
function factsToHoldAgainst(reading: Reading, snapshot: Snapshot): ToldFact[] {
  return [...reading.known.keys()].flatMap((id) => {
    const before = reading.told.get(id);
    const place = before ?? reading.homes.get(id);
    if (!place || (before && before.change !== "same") || reading.doubts.has(id)) return [];
    if (reading.units.get(place.unit)?.state !== "read" || reading.lookAgain.has(id)) return [];
    if (namesShared(place.files, snapshot).length === 0) return [];
    const { unit, files, also = [] } = place;
    const fact = plainFact(reading.known.get(id)!);
    tell(reading, {
      id,
      fact,
      change: "meaning",
      why: WHY,
      unit,
      files,
      also,
      elsewhere: [],
      isFromOthers: true,
    });
    return [reading.told.get(id)!];
  });
}
