/**
 * Every screen is read on its own, so an action that ten screens offer, or a rule that holds for ten commands, is written
 * down ten times, and now and then two readers disagree. Here facts that share many words are put side by side. Repeats
 * become one fact that keeps what each of them said, or stay apart when that doesn't work; and the reader settles a
 * contradiction with the code of all of them in view.
 *
 * Only new facts are joined. Known ones have an id and an approval of their own.
 */
import { REPEATS, type RepeatsAnswer } from "./answers.ts";
import type { Fact } from "../types.ts";
import { tidyFact } from "./fact-text.ts";
import { faultsIn } from "./faults.ts";
import { putInto } from "./join-news.ts";
import { numbersThatDiffer, saysAllOf } from "./kept-parts.ts";
import { LikenessIndex, wordsOfFact } from "./likeness.ts";
import { tellsTasksOf } from "./main-tasks.ts";
import { factLine, fenced, promptFrom } from "./prompt.ts";
import { prove } from "./prove.ts";
import { askSafely } from "./read-units.ts";
import type { Reading, ToldFact } from "./reading.ts";
import { forEachTogether, groupsOf } from "./together.ts";

const LEAST_LIKENESS = 0.3;
const MOST_IN_A_GROUP = 30;
const FACTS_AT_ONCE = 60;
/** As like as this, they are asked about again at the end: their texts have changed since. */
const VERY_LIKE = 0.6;
/** What was joined may repeat something of another group. */
const ROUNDS = 2;

interface Conflict {
  facts: ToldFact[];
  question: string;
}

/** `known`: ids that were compared with each other before; only what came since, or is very like, is asked about. */
export async function joinRepeats(reading: Reading, known = new Set<string>()): Promise<void> {
  // In an update there are few, and `join-news.ts` sees them all at once.
  if (reading.hasOldCode) return;
  const conflicts: Conflict[] = [];
  /** Pairs that were asked about already. */
  const seen = new Set<string>();
  for (let round = 1; round <= ROUNDS; round++) {
    const questions = groupsOf(alikeFacts(reading, seen, known), (group) => group.length, FACTS_AT_ONCE);
    await forEachTogether(questions, async (groups) => {
      conflicts.push(...(await joinGroups(reading, groups)));
    });
  }
  await forEachTogether(conflicts, (conflict) => settleConflict(reading, conflict));
}

interface Pair {
  one: ToldFact;
  other: ToldFact;
  score: number;
}

/** Groups of facts that share many words. The closest pairs come first, so two that nearly say the same are always together. */
function alikeFacts(reading: Reading, seen: Set<string>, known: Set<string>): ToldFact[][] {
  const groupOf = new Map<ToldFact, ToldFact[]>();
  const pairs = pairsAlike(reading).filter(
    ({ one, other, score }) =>
      !seen.has(`${one.id} ${other.id}`) &&
      (score >= VERY_LIKE || !(known.has(one.id) && known.has(other.id))),
  );
  for (const { one, other } of pairs.sort((first, second) => second.score - first.score)) {
    const [mine, others] = [groupOf.get(one) ?? [one], groupOf.get(other) ?? [other]];
    if (mine === others || mine.length + others.length > MOST_IN_A_GROUP) continue;
    const together = [...mine, ...others];
    for (const each of together) groupOf.set(each, together);
  }
  const groups = [...new Set(groupOf.values())];
  for (const group of groups) {
    for (const one of group) for (const other of group) seen.add(`${one.id} ${other.id}`);
  }
  return groups;
}

function pairsAlike(reading: Reading): Pair[] {
  const facts = [...reading.told.values()].filter(({ change }) => change === "new");
  const index = new LikenessIndex(facts, ({ fact }) => wordsOfFact(fact));
  return facts.flatMap((one) =>
    index
      .like(wordsOfFact(one.fact), MOST_IN_A_GROUP, LEAST_LIKENESS)
      .filter(({ item }) => item !== one)
      .map(({ item, score }) => ({ one, other: item, score })),
  );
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
  // Without an answer nothing is known about them, and the next run reads their units again.
  const isAnswered = await askSafely(reading, async () => {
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
      if (!first) continue;
      const own = (refs: typeof repeats) =>
        factsAt(refs.map(({ ref }) => ref)).filter((told) => told !== first && isFree(told));
      const [saysMore, saysNoMore] = [
        own(repeats.filter(losesSomething)),
        own(repeats.filter((each) => !losesSomething(each))),
      ];
      const text = better.get(kept);
      if (saysMore.length > 0 && text && isWhole(reading, text, [first, ...saysMore])) {
        first.fact = { ...text, ...sharedNeeds(first.fact, text, saysMore) };
        putInto(reading, first, saysMore);
      }
      putInto(
        reading,
        first,
        saysNoMore.filter(
          (told) => tellsTasksOf(reading, first.fact, [told]) && saysAllOf(first.fact, told.fact),
        ),
      );
    }
  });
  if (!isAnswered) for (const told of groups.flat()) told.compared = false;
  return conflicts;
}

const losesSomething = ({ lost }: { lost: string }): boolean => lost.trim() !== "";

/**
 * May this text take the place of all these facts? Each of them was proven, so it needs no proof of its own as long as it
 * brings nothing new: no other number, none missing, no fewer steps, no end before theirs. Otherwise all of them stay.
 */
function isWhole(reading: Reading, text: Fact, facts: ToldFact[]): boolean {
  const { made, lost } = numbersThatDiffer(
    text,
    facts.map(({ fact }) => fact),
  );
  return (
    faultsIn(text).length === 0 &&
    made.length === 0 &&
    lost.length === 0 &&
    text.steps.length >= facts[0].fact.steps.length &&
    tellsTasksOf(reading, text, facts)
  );
}

/** Who may and what must be true are proven by lines, so only what one of the facts had can be in the joined one. */
function sharedNeeds(first: Fact, text: Fact, others: ToldFact[]): Pick<Fact, "roles" | "plans" | "needs"> {
  const of = (list: "roles" | "plans" | "needs") => {
    const known = [first, ...others.map(({ fact }) => fact)].flatMap((fact) => fact[list]);
    return text[list].filter((name) => known.includes(name));
  };
  return { roles: of("roles"), plans: of("plans"), needs: of("needs") };
}

/** All of them are asked about together, in the unit of the first, with the files of the others beside it. */
async function settleConflict(reading: Reading, { facts, question }: Conflict): Promise<void> {
  const present = facts.filter(({ id }) => reading.told.has(id));
  if (present.length < 2) return;
  const doubtful = present.map((told) => ({ told, question: `Not all of these can be right. ${question}` }));
  await prove(reading, present[0].unit, doubtful);
}
