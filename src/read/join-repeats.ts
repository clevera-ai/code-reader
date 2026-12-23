/**
 * Every screen is read on its own, so an action that ten screens offer, or a rule that holds for ten commands, is written
 * down ten times, and now and then two readers disagree. Here facts that share many words are put side by side: repeats
 * become one fact, and the reader settles a contradiction with the code of all of them in view.
 *
 * Only new facts are joined. Known ones have an id and an approval of their own.
 */
import { REPEATS, type RepeatsAnswer } from "./answers.ts";
import { tidyFact } from "./fact-text.ts";
import { putInto } from "./join-news.ts";
import { LikenessIndex, wordsOfFact } from "./likeness.ts";
import { factLine, fenced, promptFrom } from "./prompt.ts";
import { prove } from "./prove.ts";
import { askSafely } from "./read-units.ts";
import type { Reading, ToldFact } from "./reading.ts";
import { forEachTogether, groupsOf } from "./together.ts";

const LEAST_LIKENESS = 0.3;
const MOST_IN_A_GROUP = 30;
const FACTS_AT_ONCE = 60;

interface Conflict {
  facts: ToldFact[];
  question: string;
}

/** `rounds`: what was joined may repeat something of another group. */
export async function joinRepeats(reading: Reading, rounds: number): Promise<void> {
  // In an update there are few, and `join-news.ts` sees them all at once.
  if (reading.hasOldCode) return;
  const conflicts: Conflict[] = [];
  for (let round = 1; round <= rounds; round++) {
    const isLast = round === rounds;
    const questions = groupsOf(alikeFacts(reading), (group) => group.length, FACTS_AT_ONCE);
    await forEachTogether(questions, async (groups) => {
      const found = await joinGroups(reading, groups);
      if (isLast) conflicts.push(...found);
    });
  }
  await forEachTogether(conflicts, (conflict) => settleConflict(reading, conflict));
}

/** Each fact with those most like it that are in no group yet. */
function alikeFacts(reading: Reading): ToldFact[][] {
  const facts = [...reading.told.values()].filter(({ change }) => change === "new");
  const index = new LikenessIndex(facts, ({ fact }) => wordsOfFact(fact));
  const placed = new Set<ToldFact>();
  const groups: ToldFact[][] = [];
  for (const each of facts) {
    if (placed.has(each)) continue;
    const like = index.like(wordsOfFact(each.fact), facts.length, LEAST_LIKENESS).map(({ item }) => item);
    const group = [each, ...like.filter((other) => other !== each && !placed.has(other))].slice(
      0,
      MOST_IN_A_GROUP,
    );
    if (group.length === 1) continue;
    for (const other of group) placed.add(other);
    groups.push(group);
  }
  return groups;
}

/** Joins what repeats, and gives back what can't all be right. */
async function joinGroups(reading: Reading, groups: ToldFact[][]): Promise<Conflict[]> {
  const conflicts: Conflict[] = [];
  const named = new Map(groups.flat().map((told, index) => [`f${index + 1}`, told]));
  const refs = new Map([...named].map(([ref, told]) => [told, ref]));
  const blocks = groups.map((group, index) => {
    const lines = group.map((told) => factLine(refs.get(told)!, told.fact));
    return [`Group ${index + 1}`, ...lines].join("\n");
  });
  const factsAt = (names: string[]) =>
    [...new Set(names)]
      .map((ref) => named.get(ref))
      .filter((told) => told && reading.told.has(told.id)) as ToldFact[];
  // Without an answer they stay as they are.
  await askSafely(reading, async () => {
    const answer = await reading.reader.ask<RepeatsAnswer>({
      name: "repeats",
      rules: promptFrom("reader"),
      ask: promptFrom("repeats", { groups: fenced("facts", blocks.join("\n\n")) }),
      answer: REPEATS,
      effort: "medium",
    });
    for (const { refs: names, question } of answer.conflicts) {
      const facts = factsAt(names);
      if (facts.length > 1) conflicts.push({ facts, question });
    }
    const inConflict = new Set(conflicts.flatMap(({ facts }) => facts));
    const isFree = (told: ToldFact) => !inConflict.has(told);
    const better = new Map(answer.better.map(({ ref, fact }) => [ref, tidyFact(fact)]));
    for (const [kept, repeats] of Map.groupBy(answer.facts, ({ same_as }) => same_as)) {
      const [first] = factsAt([kept]).filter(isFree);
      const others = factsAt(repeats.map(({ ref }) => ref)).filter((told) => told !== first && isFree(told));
      if (!first || others.length === 0) continue;
      putInto(reading, first, others);
      const text = better.get(kept);
      if (!text) continue;
      first.fact = text;
      first.proven = false;
    }
  });
  return conflicts;
}

/** All of them are asked about together, in the unit of the first, with the files of the others beside it. */
async function settleConflict(reading: Reading, { facts, question }: Conflict): Promise<void> {
  const present = facts.filter(({ id }) => reading.told.has(id));
  if (present.length < 2) return;
  const doubtful = present.map((told) => ({ told, question: `Not all of these can be right. ${question}` }));
  await prove(reading, present[0].unit, doubtful);
}
