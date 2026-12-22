/** New facts are held against the code a second time, before they are compared with anything else. */
import type { NotedUnit } from "../types.ts";
import { REVIEW, type ReviewAnswer, type WrittenFact } from "./answers.ts";
import { fenced, promptFrom, sharedFiles, shortNames, unitFiles } from "./prompt.ts";
import type { Reading } from "./reading.ts";

const MOST_ROUNDS = 2;
/** With fewer corrections than this, another round finds next to nothing. */
const MANY_CORRECTIONS = 8;

export async function reviewNewFacts(
  reading: Reading,
  unit: Pick<NotedUnit, "id" | "files">,
  written: WrittenFact[],
  alreadyKnown: string[],
): Promise<WrittenFact[]> {
  let facts = written;
  for (let round = 1; round <= MOST_ROUNDS && facts.length > 0; round++) {
    const answer = await askForReview(reading, unit, facts, alreadyKnown, round);
    facts = [...corrected(facts, answer), ...answer.add];
    if (answer.drop.length + answer.fix.length + answer.add.length < MANY_CORRECTIONS) break;
  }
  return facts;
}

function askForReview(
  reading: Reading,
  unit: Pick<NotedUnit, "id" | "files">,
  facts: WrittenFact[],
  alreadyKnown: string[],
  round: number,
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
    effort: round === 1 ? "high" : "medium",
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
