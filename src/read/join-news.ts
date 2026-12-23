/**
 * One change often touches many files, and each of them shows a part of the same news. Here the parts are put together, and
 * what a corrected known fact tells already is dropped, so that people get one fact to approve and not six.
 */
import { JOINED, type JoinedAnswer } from "./answers.ts";
import { tidyFact } from "./fact-text.ts";
import { factLine, fenced, promptFrom } from "./prompt.ts";
import { saysAllOf } from "./kept-parts.ts";
import { MOST_EVIDENCE_FILES } from "./read-unit.ts";
import { askSafely } from "./read-units.ts";
import type { Reading, ToldFact } from "./reading.ts";
import { forEachTogether, groupsOf } from "./together.ts";

const FACTS_AT_ONCE = 80;

export async function joinNews(reading: Reading): Promise<void> {
  if (!reading.hasOldCode) return;
  const told = [...reading.told.values()];
  const news = told.filter(({ change, compared }) => change === "new" && !compared);
  const corrected = told.filter(({ change }) => change === "meaning");
  await forEachTogether(
    groupsOf(news, () => 1, FACTS_AT_ONCE),
    async (group) => {
      const near = correctedNear(group, corrected);
      if (group.length + near.length > 1) await askSafely(reading, () => joinGroup(reading, group, near));
    },
  );
}

/** The corrected facts most likely to be about the same: those from the same units first. */
function correctedNear(group: ToldFact[], corrected: ToldFact[]): ToldFact[] {
  const units = new Set(group.flatMap(({ unit, also }) => [unit, ...also]));
  const isNear = ({ unit }: ToldFact) => units.has(unit);
  return [...corrected.filter(isNear), ...corrected.filter((told) => !isNear(told))].slice(0, FACTS_AT_ONCE);
}

export async function joinGroup(reading: Reading, group: ToldFact[], corrected: ToldFact[]): Promise<void> {
  const named = new Map<string, ToldFact>([
    ...group.map((told, index) => [`f${index + 1}`, told] as const),
    ...corrected.map((told, index) => [`k${index + 1}`, told] as const),
  ]);
  const listOf = (letter: string) =>
    [...named].filter(([ref]) => ref.startsWith(letter)).map(([ref, { fact }]) => factLine(ref, fact));
  const answer = await reading.reader.ask<JoinedAnswer>({
    name: "join",
    rules: promptFrom("reader"),
    ask: promptFrom("join", {
      facts: fenced("facts", listOf("f").join("\n")),
      corrected: fenced("facts", listOf("k").join("\n")),
    }),
    answer: JOINED,
    effort: "medium",
  });
  const newsAt = (ref: string) => (ref.startsWith("f") ? named.get(ref) : undefined);
  for (const { ref, by } of answer.covered) {
    const news = newsAt(ref);
    const known = by.startsWith("k") ? named.get(by) : undefined;
    if (news && known && saysAllOf(known.fact, news.fact)) putInto(reading, known, [news]);
  }
  for (const { refs, fact: written } of answer.join) {
    const parts = [...new Set(refs)].map(newsAt).filter((told) => told !== undefined);
    const present = parts.filter(({ id }) => reading.told.has(id));
    const fact = tidyFact(written);
    if (!fact || present.length < 2 || !present.every((told) => saysAllOf(fact, told.fact))) continue;
    const [first, ...others] = present;
    first.fact = fact;
    putInto(reading, first, others);
  }
}

/** The first fact stays and remembers where the others were found. */
export function putInto(reading: Reading, first: ToldFact, others: ToldFact[]): void {
  const places = new Set([first, ...others].flatMap(({ unit, also }) => [unit, ...also]));
  places.delete(first.unit);
  first.also = [...places];
  first.files = [...new Set([first, ...others].flatMap(({ files }) => files))].slice(0, MOST_EVIDENCE_FILES);
  first.tasks = [...new Set([first, ...others].flatMap(({ tasks }) => tasks))];
  if (first.change === "meaning") first.covers.push(...others.flatMap((told) => [told, ...told.covers]));
  for (const { id } of others) reading.told.delete(id);
}
