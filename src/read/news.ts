/**
 * New facts of an update. The reader is asked only what a change brought, and has to name the changed line for each fact: one
 * that rests on code nobody touched is dropped here, whatever the model thinks of it. A second look then drops what was
 * already so before the change.
 */
import { changedText, isChangedLine } from "../update/diffs.ts";
import { ADDED, CORRECTIONS, type AddedAnswer, type CorrectionsAnswer, type WrittenFact } from "./answers.ts";
import { withUses } from "./change-behind.ts";
import { LikenessIndex, wordsOf, wordsOfFact } from "./likeness.ts";
import type { Part } from "./parts.ts";
import { fenced, promptFrom, sharedFiles, shortNames, unitFiles } from "./prompt.ts";
import { currentText, type Reading, SHARED_UNIT } from "./reading.ts";

/** Known facts from other parts of the app that share words with the change. */
const KNOWN_ELSEWHERE = 40;
const LEAST_LIKENESS = 0.3;

export interface News {
  fact: WrittenFact;
  changedLine: string;
}

/** `files`: the changed files as they are now; `near`: known facts of the units they are in. */
export async function newsFrom(
  reading: Reading,
  files: string[],
  diffs: string[],
  near: string[],
): Promise<News[]> {
  // Lines that were only taken away bring nothing; what they did to known facts is asked elsewhere.
  if (!diffs.some(hasAddedLines)) return [];
  const known = [...new Set([...near, ...knownLike(reading, diffs)])];
  const statements = known.map((id) => currentText(reading, id)!.statement);
  // The files the whole app shares come with every question anyway.
  const own = files.filter((path) => !reading.plan.shared.includes(path));
  const view = { id: own.length > 0 ? "changed files" : SHARED_UNIT, files: own };
  const change = withUses(reading, diffs.join("\n"), files);
  const answer = await reading.reader.ask<AddedAnswer>({
    name: "added",
    rules: promptFrom("reader"),
    shared: sharedFiles(reading),
    code: unitFiles(reading, view),
    ask: promptFrom("added", {
      change: fenced("change", change),
      known: fenced("facts", statements.join("\n")),
    }),
    answer: ADDED,
    effort: "high",
  });
  const founded = answer.facts.filter(({ changed_line }) => isChangedLine(changed_line, diffs));
  const news = founded.map(({ fact, changed_line }) => ({ fact, changedLine: changed_line }));
  return news.length === 0 ? [] : reviewed(reading, view, change, news, statements);
}

async function reviewed(
  reading: Reading,
  view: Part,
  change: string,
  news: News[],
  known: string[],
): Promise<News[]> {
  const lines = news.map(({ fact }, index) => `f${index + 1}: ${JSON.stringify(fact)}`);
  const answer = await reading.reader.ask<CorrectionsAnswer>({
    name: "added_review",
    rules: promptFrom("reader"),
    shared: sharedFiles(reading),
    code: unitFiles(reading, view),
    ask: promptFrom("added-review", {
      change: fenced("change", change),
      facts: fenced("facts", lines.join("\n")),
      known: fenced("facts", known.join("\n")),
    }),
    answer: CORRECTIONS,
    effort: "high",
  });
  return corrected(news, answer);
}

/** The facts with the corrections in them. Names the model made up change nothing. */
function corrected(news: News[], { drop, fix }: CorrectionsAnswer): News[] {
  const { refOf } = shortNames(news.map((_, index) => String(index)));
  const dropped = new Set(drop.map(({ ref }) => ref.trim()));
  const fixed = new Map(fix.map(({ ref, fact }) => [ref.trim(), fact]));
  return news.flatMap(({ fact, changedLine }, index) => {
    const ref = refOf(String(index));
    return dropped.has(ref) ? [] : [{ fact: fixed.get(ref) ?? fact, changedLine }];
  });
}

/** `+++` only names the file. */
const hasAddedLines = (diff: string): boolean => /^\+(?!\+\+ )/m.test(diff);

function knownLike(reading: Reading, diffs: string[]): string[] {
  const index = new LikenessIndex([...reading.known.values()], wordsOfFact);
  const words = wordsOf(diffs.map(changedText).join("\n"));
  return index.like(words, KNOWN_ELSEWHERE, LEAST_LIKENESS, "item").map(({ item }) => item.id);
}
