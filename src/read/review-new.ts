/**
 * A second reader goes through a unit with what the first one wrote: is anything missing, or no use to a customer? Whether each
 * fact is exactly right is asked later, one by one (`prove.ts`).
 */
import type { NotedUnit } from "../types.ts";
import { REVIEW, type ReviewAnswer, type WrittenAnswer, type WrittenFact } from "./answers.ts";
import { factLine, fenced, promptFrom, sharedFiles, shortNames, unitFiles } from "./prompt.ts";
import type { Reading } from "./reading.ts";

export async function reviewNewFacts(
  reading: Reading,
  unit: Pick<NotedUnit, "id" | "files">,
  written: WrittenAnswer,
  alreadyKnown: string[],
): Promise<WrittenAnswer> {
  const all = [...written.tasks.map(({ fact }) => fact), ...written.facts];
  if (all.length === 0) return written;
  const answer = await askForReview(reading, unit, all, alreadyKnown);
  const { idOf } = shortNames(all.map((_, index) => String(index)));
  const dropped = new Set(answer.drop.map(({ ref }) => all[Number(idOf(ref) ?? -1)]));
  return {
    tasks: [...written.tasks.filter(({ fact }) => !dropped.has(fact)), ...answer.tasks],
    facts: [...written.facts.filter((fact) => !dropped.has(fact)), ...answer.facts],
  };
}

function askForReview(
  reading: Reading,
  unit: Pick<NotedUnit, "id" | "files">,
  facts: WrittenFact[],
  alreadyKnown: string[],
): Promise<ReviewAnswer> {
  const { refOf } = shortNames(facts.map((_, index) => String(index)));
  const lines = facts.map((fact, index) => factLine(refOf(String(index)), fact));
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
