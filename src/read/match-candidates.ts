/**
 * Picks what each new fact is compared with: the facts that share many words with it. Words only choose who is asked about; a
 * model decides whether two say the same (`match-new.ts`).
 */
import type { Fact } from "../types.ts";
import { isSameText } from "./fact-text.ts";
import { LikenessIndex, wordsOfFact } from "./likeness.ts";
import type { Reading, ToldFact } from "./reading.ts";

/** Known facts, and facts that left the code earlier: missing one here would give the same thing a second id. */
const KNOWN_PER_FACT = 6;
const NEW_PER_FACT = 6;
/** A known fact that wasn't found yet is held against the new facts most like it, however many others are like those. */
const NEW_PER_LOST_FACT = 3;
/** Many are looked up, because of the new ones only those before the fact itself count. */
export const LOOKED_UP = 80;
export const LEAST_LIKENESS = 0.3;

export interface Other {
  id: string;
  fact: Fact;
}

export interface Question {
  fresh: ToldFact;
  others: Other[];
}

export function candidatesFor(reading: Reading, fresh: ToldFact[], among: "known" | "all"): Question[] {
  const position = new Map(fresh.map(({ id }, index) => [id, index]));
  const others: Other[] = [];
  for (const [id, fact] of reading.known) others.push({ id, fact: reading.told.get(id)?.fact ?? fact });
  // One that this run already brought back counts too, or the next text about it would get a second id.
  for (const [id, fact] of reading.gone) others.push({ id, fact: reading.told.get(id)?.fact ?? fact });
  for (const told of reading.told.values()) if (told.change === "new") others.push(told);
  const index = new LikenessIndex(others, ({ fact }) => wordsOfFact(fact));
  const lost = lostFactsLike(reading, fresh);
  return fresh.map((each, place) => {
    const like = index.like(wordsOfFact(each.fact), LOOKED_UP, LEAST_LIKENESS).map(({ item }) => item);
    const isNew = ({ id }: Other) => reading.told.get(id)?.change === "new";
    // Of two new facts only the later one asks about the earlier one, so a pair is judged once.
    const earlier = differentTexts(
      like.filter((other) => isNew(other) && (position.get(other.id) ?? -1) < place),
    );
    const known = like.filter((other) => !isNew(other)).slice(0, KNOWN_PER_FACT);
    const news = among === "all" ? earlier : earlier.filter(({ fact }) => isSameText(fact, each.fact));
    const chosen = [...known, ...(lost.get(each.id) ?? []), ...news.slice(0, NEW_PER_FACT)];
    return { fresh: each, others: [...new Map(chosen.map((other) => [other.id, other])).values()] };
  });
}

/** The same text found in ten places takes the room of one, so that others are asked about too. */
function differentTexts(others: Other[]): Other[] {
  const seen = new Set<string>();
  return others.filter(({ fact: { statement } }) => !seen.has(statement) && seen.add(statement));
}

/** New fact id → known facts that this reading hasn't found and that are like it. */
function lostFactsLike(reading: Reading, fresh: ToldFact[]): Map<string, Other[]> {
  const index = new LikenessIndex(fresh, ({ fact }) => wordsOfFact(fact));
  const lost = new Map<string, Other[]>();
  for (const [id, fact] of reading.known) {
    const isLost = !reading.told.has(id) && (reading.doubts.has(id) || !reading.homes.has(id));
    if (!isLost) continue;
    for (const { item } of index.like(wordsOfFact(fact), NEW_PER_LOST_FACT, LEAST_LIKENESS)) {
      lost.set(item.id, [...(lost.get(item.id) ?? []), { id, fact }]);
    }
  }
  return lost;
}
