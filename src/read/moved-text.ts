/**
 * When code leaves a file in an update, it often went into another one that the same update changed. These places are asked
 * first for a fact that isn't found any more; words that arrived there tell which ones they are.
 */
import { LikenessIndex, wordsOf, wordsOfFact } from "./likeness.ts";
import { currentText, type Reading } from "./reading.ts";

const PLACES_PER_FACT = 2;
/** The share of a fact's words that must be in the lines that were added; rare words count more. */
const LEAST_LIKENESS = 0.2;

/** Fact id → units, the likeliest first. */
export function placesItWentTo(reading: Reading, ids: string[]): Map<string, string[]> {
  const isWanted = new Set(ids);
  // All facts are in it, because only then it shows which words are rare.
  const index = new LikenessIndex([...reading.known.keys()], (id) => wordsOfFact(currentText(reading, id)!));
  const found = new Map<string, { unit: string; score: number }[]>();
  for (const [unit, changes] of reading.unitChanges) {
    const added = changes.flatMap(({ diff }) => diff.split("\n").filter((line) => line.startsWith("+")));
    const words = wordsOf(added.join("\n"));
    for (const { item: id, score } of index.like(words, reading.known.size, LEAST_LIKENESS, "item")) {
      if (isWanted.has(id)) found.set(id, [...(found.get(id) ?? []), { unit, score }]);
    }
  }
  const best = (places: { unit: string; score: number }[]) =>
    places.toSorted((one, two) => two.score - one.score).slice(0, PLACES_PER_FACT);
  return new Map([...found].map(([id, places]) => [id, best(places).map(({ unit }) => unit)]));
}
