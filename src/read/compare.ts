/**
 * Holds known facts against the code as it is now. For each the model says: same, only worded differently, changed in
 * meaning, or not there; and, when asked, what is new. This is how a fact keeps its id over years: the model is always
 * shown what is known, so it judges it instead of writing it again.
 */
import type { NotedUnit } from "../types.ts";
import {
  type Verdict,
  VERDICTS,
  type VerdictsAnswer,
  type WrittenAnswer,
  type WrittenFact,
  WRITTEN,
} from "./answers.ts";
import { isChangedLine } from "../update/diffs.ts";
import { factLine, fenced, promptFrom, sharedFiles, shortNames, unitFiles } from "./prompt.ts";
import { currentText, type Reading } from "./reading.ts";

export interface Look {
  unit: Pick<NotedUnit, "id" | "files">;
  /** Facts to compare with this code. */
  ids: string[];
  /** Also write what no fact says yet. */
  wantNew: boolean;
  /** Diffs that may touch these facts. With them, a fact only counts as changed when one of their lines changed it. */
  changes?: string[];
  /** What the checker wants to know. */
  questions?: { id: string; question: string }[];
}

export interface Judged {
  verdict: Verdict;
  why: string;
  now: WrittenFact | null;
  /** The line of the change that did it. */
  changedLine?: string;
}

export interface Compared {
  /** A fact the model gave no usable verdict for is not in here, and nothing is concluded about it. */
  verdicts: Map<string, Judged>;
  written: WrittenFact[];
  /** Facts said to be changed, but not by any line that changed. */
  unfounded: Set<string>;
}

const MOST_FACTS_AT_ONCE = 50;
/** A longer difference isn't shown at all; the files are, in full. */
const MOST_CHANGE_CHARACTERS = 100_000;

export async function compareWithCode(reading: Reading, look: Look): Promise<Compared> {
  const result: Compared = { verdicts: new Map(), written: [], unfounded: new Set() };
  const rounds: string[][] = [];
  for (let start = 0; start < look.ids.length; start += MOST_FACTS_AT_ONCE) {
    rounds.push(look.ids.slice(start, start + MOST_FACTS_AT_ONCE));
  }
  let wantsNew = look.wantNew;
  for (const [index, ids] of rounds.entries()) {
    // New facts are asked for once, at the end, next to the facts that were already judged.
    const isLast = index === rounds.length - 1;
    const isUsable = await judge(reading, { ...look, ids, wantNew: wantsNew && isLast }, look.ids, result);
    if (isLast && isUsable) wantsNew = false;
  }
  const unanswered = look.ids.filter((id) => !result.verdicts.has(id));
  if (unanswered.length > 0 && unanswered.length <= MOST_FACTS_AT_ONCE) {
    await judge(reading, { ...look, ids: unanswered, wantNew: wantsNew }, look.ids, result);
  }
  // Asked twice, and still no line of the change that would have done it: the fact stands as it was.
  for (const id of result.unfounded) {
    if (!result.verdicts.has(id)) result.verdicts.set(id, { verdict: "same", why: "", now: null });
  }
  return result;
}

/** False when the answer was about none of the facts it was asked about. Then its new facts, or their lack, mean nothing. */
async function judge(reading: Reading, look: Look, all: string[], result: Compared): Promise<boolean> {
  const names = shortNames(look.ids);
  const lines = look.ids.map((id) => factLine(names.refOf(id), currentText(reading, id)!));
  const questions = (look.questions ?? []).filter(({ id }) => look.ids.includes(id));
  const answer = await reading.reader.ask<VerdictsAnswer>({
    name: "compare",
    rules: promptFrom("reader"),
    shared: sharedFiles(reading),
    code: unitFiles(reading, look.unit),
    ask: promptFrom("compare", {
      facts: fenced("facts", lines.join("\n")),
      change: changeText(look),
      questions: questionText(questions.map(({ id, question }) => `${names.refOf(id)}: ${question}`)),
      fresh: look.wantNew ? askForNew(reading, all, look.ids) : 'Leave "facts" empty.',
    }),
    answer: VERDICTS,
    effort: "high",
  });
  for (const { ref, verdict, why, changed_line, now } of answer.known) {
    const id = names.idOf(ref);
    const needsText = verdict === "wording" || verdict === "meaning";
    if (!id || result.verdicts.has(id) || (needsText && now.length === 0)) continue;
    if (needsText && !isFounded(reading, look, id, changed_line)) {
      result.unfounded.add(id);
      continue;
    }
    result.verdicts.set(id, { verdict, why, now: needsText ? now[0] : null, changedLine: changed_line });
  }
  const isUsable = look.ids.some((id) => result.verdicts.has(id) || result.unfounded.has(id));
  if (look.wantNew && isUsable) result.written.push(...answer.facts);
  return isUsable;
}

/** What was found in this run may be corrected freely; a known fact needs a line that changed it, if changes are shown. */
function isFounded(reading: Reading, look: Look, id: string, changedLine: string): boolean {
  const changes = shownChanges(look);
  const told = reading.told.get(id)?.change;
  const isNewText = told === "new" || told === "meaning";
  return changes.length === 0 || isNewText || isChangedLine(changedLine, changes);
}

function shownChanges(look: Look): string[] {
  const changes = [...new Set(look.changes)];
  return changes.join("\n").length > MOST_CHANGE_CHARACTERS ? [] : changes;
}

function changeText(look: Look): string {
  const changes = shownChanges(look);
  if (changes.length === 0) return promptFrom("compare-unknown-change");
  return promptFrom("compare-change", { change: fenced("change", changes.join("\n")) });
}

function questionText(questions: string[]): string {
  if (questions.length === 0) return "";
  return `\nAn editor who doesn't have the code asks about some of them. Answer through your verdicts:\n\n${fenced("questions", questions.join("\n"))}\n`;
}

function askForNew(reading: Reading, all: string[], shown: string[]): string {
  const others = all.filter((id) => !shown.includes(id)).map((id) => currentText(reading, id)!.statement);
  const list = others.length === 0 ? "" : `\n\nThese are known too:\n\n${fenced("facts", others.join("\n"))}`;
  return promptFrom("compare-also-new") + list;
}

/** The first look at files no known fact comes from. */
export async function writeFacts(reading: Reading, unit: Look["unit"]): Promise<WrittenAnswer> {
  return reading.reader.ask<WrittenAnswer>({
    name: "write",
    rules: promptFrom("reader"),
    shared: sharedFiles(reading),
    code: unitFiles(reading, unit),
    ask: promptFrom("write"),
    answer: WRITTEN,
    effort: "medium",
  });
}
