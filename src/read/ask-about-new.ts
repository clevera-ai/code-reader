/**
 * Questions about new facts go to the reader, who has the code. Nobody approved these facts yet, so it corrects them freely.
 * Known facts are judged by `look-again.ts` instead, which changes them only for a reason.
 */
import { ruleFilesFor } from "./access-rules.ts";
import { CORRECTIONS, type CorrectionsAnswer } from "./answers.ts";
import { tidyFact } from "./fact-text.ts";
import { inPartsThatFit, partsOf, withFiles } from "./parts.ts";
import { factLine, fenced, promptFrom, sharedFiles, shortNames, unitFiles } from "./prompt.ts";
import { askSafely } from "./read-units.ts";
import type { Reading, ToldFact } from "./reading.ts";

export interface Doubtful {
  told: ToldFact;
  question: string;
}

/**
 * All of one unit. In view are its files, those the facts rest on, and those behind the rules they are about. False: no answer.
 */
export function askAboutNew(reading: Reading, unitId: string, doubtful: Doubtful[]): Promise<boolean> {
  const unit = reading.units.get(unitId);
  if (!unit) return Promise.resolve(true);
  const behindRules = doubtful.flatMap(({ told, question }) =>
    ruleFilesFor(reading, `${told.fact.statement} ${question}`),
  );
  const own = doubtful.flatMap(({ told }) => told.files);
  const view = withFiles(reading, unit, [...own, ...behindRules]);
  return askSafely(reading, () =>
    inPartsThatFit(reading, async () => {
      // What the facts rest on comes first, so the first part is the one that can tell.
      const [part] = partsOf(reading, view);
      apply(reading, doubtful, await ask(reading, part, doubtful));
    }),
  );
}

function ask(reading: Reading, unit: Parameters<typeof unitFiles>[1], doubtful: Doubtful[]) {
  const { refOf } = namesOf(doubtful);
  const facts = new Map(doubtful.map(({ told }) => [told.id, told.fact]));
  return reading.reader.ask<CorrectionsAnswer>({
    name: "questions",
    rules: promptFrom("reader"),
    shared: sharedFiles(reading),
    code: unitFiles(reading, unit),
    ask: promptFrom("questions", {
      facts: fenced("facts", [...facts].map(([id, fact]) => factLine(refOf(id), fact)).join("\n")),
      questions: fenced(
        "questions",
        doubtful.map(({ told, question }) => `${refOf(told.id)}: ${question}`).join("\n"),
      ),
    }),
    answer: CORRECTIONS,
    effort: "high",
  });
}

function apply(reading: Reading, doubtful: Doubtful[], answer: CorrectionsAnswer): void {
  const { idOf } = namesOf(doubtful);
  for (const { ref } of answer.drop) reading.told.delete(idOf(ref) ?? "");
  for (const { ref, fact: written } of answer.fix) {
    const told = reading.told.get(idOf(ref) ?? "");
    const fact = tidyFact(written);
    // Its area was chosen among those of all facts; the reader of one unit doesn't know them.
    if (told && fact) told.fact = { ...fact, area: told.fact.area };
  }
}

const namesOf = (doubtful: Doubtful[]) => shortNames([...new Set(doubtful.map(({ told }) => told.id))]);
