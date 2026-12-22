/**
 * A second, stronger model checks new and changed facts, area by area: contradictions, gaps, internal details. It sees
 * facts and never the code; its questions go back to the reader, who has the code. A fact that doesn't pass the safety check
 * could quote code, so it is written in plain words first. What was not checked stays marked, is counted in the receipt, and
 * is checked in the next run.
 */
import { ModelError } from "../outbound/model-error.ts";
import type { Fact } from "../types.ts";
import { CHECK, type CheckAnswer } from "./answers.ts";
import { askAboutNew, type Doubtful } from "./ask-about-new.ts";
import { newFactId, tidyFact } from "./fact-text.ts";
import { askAgain } from "./look-again.ts";
import { factLine, fenced, promptFrom, shortNames } from "./prompt.ts";
import { currentText, plainFact, type Reading, tell, type ToldFact } from "./reading.ts";
import { writeSafely } from "./safe-words.ts";
import { forEachTogether } from "./together.ts";

const FACTS_AT_ONCE = 150;
const SMALL_AREA = 25;
/** Of the same area, so that a contradiction with what is known shows. */
const MOST_OTHERS = 80;
const ABOUT_A_TASK =
  "This was put together from other facts. Can it be done like this from start to finish, is each control named as it is on screen, and is no step missing?";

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
  const unchecked = [...reading.told.values()].filter(({ checked }) => !checked);
  const texts = unchecked.map(({ id, fact }) => ({ id, fact, why: "" }));
  const safe = await writeSafely(reading, texts);
  for (const told of unchecked) {
    const text = safe.get(told.id);
    if (text) told.fact = text.fact;
    // It will not leave this run, so there is nothing to check.
    else told.checked = true;
  }
  const parts = partsToCheck(unchecked.filter(({ id }) => safe.has(id)));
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
  const tasks = answer.tasks.flatMap(({ fact, from }) => addTask(reading, fact, from.map(names.idOf)) ?? []);
  const unanswered = await passOn(reading, answer, names.idOf);
  // Whoever wrote the tasks saw no code.
  await forEachTogether(tasks, async (told) => {
    await askAboutNew(reading, told.unit, [{ told, question: ABOUT_A_TASK }]);
  });
  for (const id of part.ids) {
    const told = reading.told.get(id);
    if (told && !unanswered.has(id)) told.checked = true;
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
    const isNew = ({ told }: Doubtful) => told.change === "new";
    const fresh = ofUnit.filter(isNew);
    const known = ofUnit.filter((each) => !isNew(each));
    if (fresh.length > 0 && !(await askAboutNew(reading, unit, fresh))) {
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

/** Known facts are never dropped on the word of someone who doesn't see the code. */
function dropNew(reading: Reading, answer: CheckAnswer, idOf: (ref: string) => string | undefined): void {
  for (const { ref } of answer.drop) {
    const id = idOf(ref);
    if (id !== undefined && reading.told.get(id)?.change === "new") reading.told.delete(id);
  }
}

/** A task across screens rests on everything the facts it was made from rest on. */
function addTask(reading: Reading, written: Fact, from: (string | undefined)[]): ToldFact | null {
  const sources = from
    .map((id) => (id === undefined ? undefined : reading.told.get(id)))
    .filter((told) => !!told);
  const fact = tidyFact({ ...written, kind: "task" });
  if (!fact || sources.length === 0) return null;
  // In an update, a task made of known facts was there all along.
  if (reading.hasOldCode && !sources.some(({ change }) => change === "new")) return null;
  const [{ unit }] = sources;
  const files = [...new Set(sources.flatMap((told) => told.files))].slice(0, 12);
  const also = [...new Set(sources.map((told) => told.unit))].filter((other) => other !== unit);
  const id = newFactId();
  tell(reading, { id, fact, change: "new", why: "", unit, files, also, checked: true });
  return reading.told.get(id) ?? null;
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
