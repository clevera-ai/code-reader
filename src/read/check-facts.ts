/**
 * A second, stronger model checks new and changed facts, area by area: contradictions, gaps, internal details. It sees
 * facts and never the code; its questions go back to the reader, who has the code. A fact that doesn't pass the safety check
 * could quote code, so it is written in plain words first. What was not checked stays marked, is counted in the receipt, and
 * is checked in the next run.
 */
import { ModelError } from "../outbound/model-error.ts";
import { CHECK, type CheckAnswer } from "./answers.ts";
import { newFactId, tidyFact } from "./fact-text.ts";
import { putInto } from "./join-news.ts";
import { saysAllOf } from "./kept-parts.ts";
import { askAgain } from "./look-again.ts";
import { writeLostTasks } from "./lost-tasks.ts";
import { tellsTasksOf } from "./main-tasks.ts";
import { elsewhereOf } from "./other-code.ts";
import { factLine, fenced, promptFrom, shortNames } from "./prompt.ts";
import { type Claim, prove } from "./prove.ts";
import { MOST_EVIDENCE_FILES } from "./read-unit.ts";
import { currentText, plainFact, type Reading, tell, type ToldFact } from "./reading.ts";
import { makeSafe } from "./safe-words.ts";
import { forEachTogether } from "./together.ts";

const FACTS_AT_ONCE = 150;
const SMALL_AREA = 25;
/** Of the same area, so that a contradiction with what is known shows. */
const MOST_OTHERS = 80;
const ABOUT_A_TASK =
  "This was put together from other facts, without the code. Can it be done like this from start to finish?";

interface Part {
  area: string;
  ids: string[];
}

export async function checkNewAndChanged(reading: Reading): Promise<void> {
  for (const id of reading.unchecked) {
    const known = reading.known.get(id);
    const home = reading.homes.get(id);
    if (known && home && !reading.told.has(id) && !reading.doubts.has(id)) {
      tell(reading, { id, fact: plainFact(known), change: "same", why: "", ...home, checked: false });
    }
  }
  await makeSafe(reading);
  await writeLostTasks(reading);
  await makeSafe(reading);
  const unchecked = [...reading.told.values()].filter(({ checked }) => !checked);
  // One that is held will not leave this run, so there is nothing to check.
  for (const told of unchecked) if (told.held.length > 0) told.checked = true;
  const parts = partsToCheck(unchecked.filter(({ checked }) => !checked));
  let done = 0;
  reading.onProgress("checking", done, parts.length);
  await forEachTogether(parts, async (part) => {
    await checkPart(reading, part);
    reading.onProgress("checking", ++done, parts.length);
  });
}

/** Small areas go together, large ones in parts. */
function partsToCheck(facts: ToldFact[]): Part[] {
  const byArea = new Map<string, string[]>();
  for (const { id, fact } of facts) byArea.set(fact.area, [...(byArea.get(fact.area) ?? []), id]);
  const parts: Part[] = [];
  let small: Part = { area: "", ids: [] };
  for (const [area, ids] of byArea) {
    if (ids.length >= SMALL_AREA || byArea.size === 1) {
      for (let start = 0; start < ids.length; start += FACTS_AT_ONCE) {
        parts.push({ area, ids: ids.slice(start, start + FACTS_AT_ONCE) });
      }
      continue;
    }
    small = { area: small.area === "" ? area : `${small.area}, ${area}`, ids: [...small.ids, ...ids] };
    if (small.ids.length >= FACTS_AT_ONCE - SMALL_AREA) {
      parts.push(small);
      small = { area: "", ids: [] };
    }
  }
  return small.ids.length > 0 ? [...parts, small] : parts;
}

async function checkPart(reading: Reading, part: Part): Promise<void> {
  const names = shortNames(part.ids);
  let answer: CheckAnswer;
  try {
    answer = await reading.checker.ask<CheckAnswer>({
      name: "check",
      rules: promptFrom("checker"),
      ask: promptFrom("check", {
        area: fenced("area", part.area),
        facts: fenced(
          "facts",
          part.ids.map((id) => factLine(names.refOf(id), currentText(reading, id)!)).join("\n"),
        ),
        others: othersText(reading, part),
        news: reading.hasOldCode ? `${promptFrom("check-news")}\n\n` : "",
      }),
      answer: CHECK,
      effort: "medium",
    });
  } catch (error) {
    // Not lost: the facts keep `checked: false`, which the receipt counts and the notes remember.
    if (error instanceof ModelError) return;
    throw error;
  }
  dropNew(reading, answer, names.idOf);
  const tasks = answer.tasks.flatMap((task) => addTask(reading, task, names.idOf) ?? []);
  const unanswered = await passOn(reading, answer, names.idOf);
  // Whoever wrote the tasks saw no code.
  await forEachTogether(tasks, async ({ told, replaced }) => {
    await prove(reading, told.unit, [{ told, question: ABOUT_A_TASK }]);
    if (reading.told.has(told.id) && told.proven) replace(reading, replaced, told);
  });
  for (const id of part.ids) {
    const told = reading.told.get(id);
    if (told?.proven && !unanswered.has(id)) told.checked = true;
  }
}

/** Takes the questions to the reader. Gives back the facts for which there was no answer. */
async function passOn(
  reading: Reading,
  answer: CheckAnswer,
  idOf: (ref: string) => string | undefined,
): Promise<Set<string>> {
  const asked = answer.ask.flatMap(({ ref, question }) => {
    const told = reading.told.get(idOf(ref) ?? "");
    return told ? [{ told, question }] : [];
  });
  const unanswered = new Set<string>();
  await forEachTogether([...Map.groupBy(asked, ({ told }) => told.unit)], async ([unit, ofUnit]) => {
    const isNew = ({ told }: Claim) => told.change === "new";
    const fresh = ofUnit.filter(isNew);
    const known = ofUnit.filter((each) => !isNew(each));
    if (fresh.length > 0 && !(await prove(reading, unit, fresh))) {
      for (const { told } of fresh) unanswered.add(told.id);
    }
    const ids = [...new Set(known.map(({ told }) => told.id))];
    const questions = known.map(({ told, question }) => ({ id: told.id, question }));
    if (!(await askAgain(reading, unit, ids, { questions, whole: true }))) {
      for (const id of ids) unanswered.add(id);
    }
  });
  return unanswered;
}

/**
 * Known facts are never dropped on the word of someone who doesn't see the code. A main task goes only when the better fact
 * tells it to its end.
 */
function dropNew(reading: Reading, answer: CheckAnswer, idOf: (ref: string) => string | undefined): void {
  for (const { ref, better } of answer.drop) {
    const told = reading.told.get(idOf(ref) ?? "");
    const kept = reading.told.get(idOf(better) ?? "");
    if (told?.change !== "new" || told === kept) continue;
    if (kept) replace(reading, [told], kept);
    else if (told.tasks.length === 0) reading.told.delete(told.id);
  }
}

function replace(reading: Reading, facts: ToldFact[], by: ToldFact): void {
  const others = facts.filter(
    (told) =>
      told !== by &&
      told.change === "new" &&
      reading.told.has(told.id) &&
      tellsTasksOf(reading, by.fact, [told]) &&
      saysAllOf(by.fact, told.fact),
  );
  putInto(reading, by, others);
}

/** A task across screens rests on everything the facts it was made from rest on. */
function addTask(
  reading: Reading,
  { fact: written, from, instead_of }: CheckAnswer["tasks"][number],
  idOf: (ref: string) => string | undefined,
): { told: ToldFact; replaced: ToldFact[] } | null {
  const factsAt = (refs: string[]) =>
    refs.map((ref) => reading.told.get(idOf(ref) ?? "")).filter((told) => told !== undefined);
  const sources = factsAt(from);
  const fact = tidyFact({ ...written, kind: "task" });
  if (!fact || sources.length === 0) return null;
  // In an update, a task made of known facts was there all along.
  if (reading.hasOldCode && !sources.some(({ change }) => change === "new")) return null;
  const [{ unit }] = sources;
  const files = [...new Set(sources.flatMap((told) => told.files))].slice(0, MOST_EVIDENCE_FILES);
  const also = [...new Set(sources.map((told) => told.unit))].filter((other) => other !== unit);
  const id = newFactId();
  const elsewhere = elsewhereOf(...sources);
  tell(reading, { id, fact, change: "new", why: "", unit, files, also, elsewhere, checked: true });
  return { told: reading.told.get(id)!, replaced: factsAt(instead_of) };
}

function othersText(reading: Reading, part: Part): string {
  const shown = new Set(part.ids);
  const areas = new Set(part.ids.map((id) => currentText(reading, id)!.area));
  const others: string[] = [];
  for (const [id, fact] of reading.known) {
    if (others.length >= MOST_OTHERS) break;
    if (!shown.has(id) && !reading.told.has(id) && areas.has(fact.area)) others.push(`- ${fact.statement}`);
  }
  if (others.length === 0) return "";
  return `\nThese are known already and only there for comparison:\n\n${fenced("facts", others.join("\n"))}\n`;
}
