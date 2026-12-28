/**
 * What the first two readers of a unit write is what there is to do. A customer in front of a form with twenty fields wants to know
 * more: what each of them does. Asked for "what else matters", a model picks a few. So here it first lists every single thing a
 * customer can set or gets to see, and says of each which fact tells it. What it calls "new" and then doesn't tell is asked for
 * once more, by name.
 */
import { problemOf } from "../outbound/model-error.ts";
import { otherSideOf } from "../select/other-side.ts";
import type { NotedUnit } from "../types.ts";
import { DETAILS, type DetailsAnswer, type WrittenAnswer, type WrittenFact } from "./answers.ts";
import type { Part } from "./parts.ts";
import { factLine, fenced, promptFrom, sharedFiles, shortNames, unitFiles } from "./prompt.ts";
import { type Reading, SHARED_UNIT } from "./reading.ts";
import { forEachTogether, groupsOf } from "./together.ts";

/** So much code is gone through at a time, with the whole unit in view. With more, the later files get little attention. */
const TOKENS_AT_ONCE = 12_000;
const ROUNDS = 2;

/** `written`: the facts of this unit so far; `known`: the statements of those Clevera has already. */
export async function writeDetails(
  reading: Reading,
  unit: Pick<NotedUnit, "id" | "files">,
  written: WrittenAnswer,
  known: string[],
): Promise<WrittenFact[]> {
  const facts = [...written.tasks.map(({ fact }) => fact), ...written.facts];
  // Files in which nobody found anything for a customer have no settings either.
  if (facts.length + known.length === 0) return [];
  const { refOf } = shortNames(facts.map((_, index) => String(index)));
  const lines = [
    ...facts.map((fact, index) => factLine(refOf(String(index)), fact)),
    ...known.map((statement, index) => `f${facts.length + index + 1}: ${JSON.stringify({ statement })}`),
  ];
  const sizeOf = (path: string) => reading.snapshot.files.get(path)?.tokens ?? 0;
  const groups = unit.id === SHARED_UNIT ? [unit.files] : groupsOf(unit.files, sizeOf, TOKENS_AT_ONCE);
  const found: WrittenFact[] = [];
  await forEachTogether(groups, async (files) => {
    found.push(...(await goThrough(reading, unit, files, lines, groups.length === 1)));
  });
  return found;
}

async function goThrough(
  reading: Reading,
  unit: Part,
  files: string[],
  lines: string[],
  isWhole: boolean,
): Promise<WrittenFact[]> {
  const found: WrittenFact[] = [];
  let open: string[] = [];
  for (let round = 1; round <= ROUNDS; round++) {
    const answer = await answerOrNull(
      ask(reading, unit, files, isWhole, [...lines, ...linesOf(found)], open),
    );
    if (!answer) break;
    found.push(...answer.facts);
    open = answer.things
      .filter(({ told_by, name }) => told_by === "new" && !isToldBy(found, name))
      .map(({ name }) => name);
    if (open.length === 0) break;
  }
  return found;
}

/** This only adds to what is written already, so a question that got no answer doesn't cost the unit its other facts. */
async function answerOrNull(asked: Promise<DetailsAnswer>): Promise<DetailsAnswer | null> {
  try {
    return await asked;
  } catch (error) {
    if (problemOf(error) === "no answer") return null;
    throw error;
  }
}

const linesOf = (facts: WrittenFact[]): string[] =>
  facts.map((fact, index) => factLine(`n${index + 1}`, fact));

const plain = (text: string): string =>
  ` ${text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()} `;

/** Is it named anywhere in one of them? */
function isToldBy(facts: WrittenFact[], name: string): boolean {
  const wanted = plain(name);
  return facts.some(({ statement, labels, values, steps }) =>
    plain(
      [statement, ...labels, ...steps, ...values.flatMap((each) => [each.name, each.value])].join(" "),
    ).includes(wanted),
  );
}

/** A form says what a setting is called, the server what it does, and they are seldom read together. */
function besideText(reading: Reading, unit: Part, files: string[]): string {
  const shown = new Set([...unit.files, ...reading.plan.shared]);
  const places = otherSideOf(files, reading.snapshot, (path) => shown.has(path));
  if (places.length === 0) return "";
  const lines = places.map((place) => fenced("lines", `path: ${place.path}\n${place.lines}`));
  return `${promptFrom("details-beside", { lines: lines.join("\n\n") })}\n\n`;
}

function ask(
  reading: Reading,
  unit: Part,
  files: string[],
  isWhole: boolean,
  lines: string[],
  open: string[],
): Promise<DetailsAnswer> {
  return reading.reader.ask<DetailsAnswer>({
    name: "details",
    rules: promptFrom("reader"),
    shared: sharedFiles(reading),
    code: unitFiles(reading, unit),
    ask: promptFrom("details", {
      facts: fenced("facts", lines.join("\n")),
      files: isWhole
        ? "the files above"
        : `these of the files above\n\n${fenced("files", files.join("\n"))}\n\n`,
      beside: besideText(reading, unit, files),
      open:
        open.length === 0 ? "" : promptFrom("details-open", { things: fenced("things", open.join("\n")) }),
    }),
    answer: DETAILS,
    effort: "high",
  });
}
