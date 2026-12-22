/**
 * Holds known facts against the code as it is now. For each the model says: same, only worded differently, changed in
 * meaning, or not there; and, when asked, what is new. This is how a fact keeps its id over years: the model is always
 * shown what is known, so it judges it instead of writing it again.
 */
import type { NotedUnit } from "../types.ts";
import {
  type FactsAnswer,
  FACTS,
  type Verdict,
  VERDICTS,
  type VerdictsAnswer,
  type WrittenFact,
} from "./answers.ts";
import { factLine, fenced, promptFrom, sharedFiles, shortNames, unitFiles } from "./prompt.ts";
import { currentText, type Reading } from "./reading.ts";

export interface Look {
  unit: Pick<NotedUnit, "id" | "files">;
  /** Facts to compare with this code. */
  ids: string[];
  /** Also write what no fact says yet. */
  wantNew: boolean;
  /** Changes in other files that may touch these facts. */
  changes?: string[];
  /** What the checker wants to know. */
  questions?: { id: string; question: string }[];
}

export interface Judged {
  verdict: Verdict;
  why: string;
  now: WrittenFact | null;
}

export interface Compared {
  /** A fact the model gave no usable verdict for is not in here, and nothing is concluded about it. */
  verdicts: Map<string, Judged>;
  written: WrittenFact[];
}

const MOST_FACTS_AT_ONCE = 50;
/** A longer difference isn't shown at all; the files are, in full. */
const MOST_CHANGE_CHARACTERS = 100_000;

export async function compareWithCode(reading: Reading, look: Look): Promise<Compared> {
  const result: Compared = { verdicts: new Map(), written: [] };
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
      change: changeText(reading, look),
      questions: questionText(questions.map(({ id, question }) => `${names.refOf(id)}: ${question}`)),
      fresh: look.wantNew ? askForNew(reading, all, look.ids) : 'Leave "facts" empty.',
    }),
    answer: VERDICTS,
    effort: "high",
  });
  for (const { ref, verdict, why, now } of answer.known) {
    const id = names.idOf(ref);
    const needsText = verdict === "wording" || verdict === "meaning";
    if (!id || result.verdicts.has(id) || (needsText && now.length === 0)) continue;
    result.verdicts.set(id, { verdict, why, now: needsText ? now[0] : null });
  }
  const isUsable = look.ids.some((id) => result.verdicts.has(id));
  if (look.wantNew && isUsable) result.written.push(...answer.facts);
  return isUsable;
}

function changeText(reading: Reading, look: Look): string {
  const own = look.unit.files.map((path) => reading.diffs.get(path)).filter((diff) => diff !== undefined);
  const texts = [...new Set([...own, ...(look.changes ?? [])])];
  const text = texts.join("\n");
  if (text === "" || text.length > MOST_CHANGE_CHARACTERS) {
    return "What changed since then is not shown, so compare every fact with the files in full.";
  }
  return `This is what changed since then (- was removed, + was added):\n\n${fenced("change", text)}`;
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
export async function writeFacts(reading: Reading, unit: Look["unit"]): Promise<WrittenFact[]> {
  const answer = await reading.reader.ask<FactsAnswer>({
    name: "write",
    rules: promptFrom("reader"),
    shared: sharedFiles(reading),
    code: unitFiles(reading, unit),
    ask: promptFrom("write"),
    answer: FACTS,
    effort: "medium",
  });
  return answer.facts;
}
