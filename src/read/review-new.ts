/**
 * A second reader goes through a unit with what the first one wrote: is anything missing, or no use to a customer? Whether each
 * fact is exactly right is asked later, one by one (`prove.ts`).
 */
import type { NotedUnit } from "../types.ts";
import { REVIEW, type ReviewAnswer, type WrittenFact } from "./answers.ts";
import { fenced, promptFrom, sharedFiles, shortNames, unitFiles } from "./prompt.ts";
import type { Reading } from "./reading.ts";

export async function reviewNewFacts(
  reading: Reading,
  unit: Pick<NotedUnit, "id" | "files">,
  written: WrittenFact[],
  alreadyKnown: string[],
): Promise<WrittenFact[]> {
  if (written.length === 0) return written;
  const answer = await askForReview(reading, unit, written, alreadyKnown);
  return [...corrected(written, answer), ...answer.add];
}

function askForReview(
  reading: Reading,
  unit: Pick<NotedUnit, "id" | "files">,
  facts: WrittenFact[],
  alreadyKnown: string[],
): Promise<ReviewAnswer> {
  const lines = facts.map((fact, index) => `f${index + 1}: ${JSON.stringify(fact)}`);
  const already =
    alreadyKnown.length === 0
      ? ""
      : `\nThese are known already. Don't add them again:\n\n${fenced("facts", alreadyKnown.join("\n"))}\n`;
  return reading.reader.ask<ReviewAnswer>({
    name: "review",
    rules: promptFrom("reader"),
    shared: sharedFiles(reading),
    code: unitFiles(reading, unit),
    ask: promptFrom("review", { facts: fenced("facts", lines.join("\n")), already }),
    answer: REVIEW,
    effort: "medium",
  });
}

/** The facts with the corrections in them. Names the model made up change nothing. */
export function corrected(facts: WrittenFact[], answer: Omit<ReviewAnswer, "add">): WrittenFact[] {
  const names = shortNames(facts.map((_, index) => String(index)));
  const dropped = new Set(answer.drop.map(({ ref }) => names.idOf(ref)));
  const fixed = new Map(answer.fix.map(({ ref, fact }) => [names.idOf(ref), fact]));
  const kept: WrittenFact[] = [];
  for (const [index, fact] of facts.entries()) {
    const id = String(index);
    if (!dropped.has(id)) kept.push(fixed.get(id) ?? fact);
  }
  return kept;
}
