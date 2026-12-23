/**
 * Brings together all code about one subject that is spread over the whole app, such as who may do what. A screen often shows
 * less than the whole rule, and the rest is in a file it doesn't name, on the server or in a list of routes. So the code is
 * looked for by its words (`subjects.ts`), which are much the same in every language and framework.
 */
import type { Snapshot, SourceFile } from "../types.ts";
import { shortHash } from "./hash.ts";
import type { Subject } from "./subjects.ts";
import { tokensOf } from "./tokens.ts";

/** The function, class or route around a line says what is being done there. */
const STARTS_SOMETHING =
  /\b(?:function|func|fn|def|class|interface|enum|public|private|protected|export|const|async)\b|=>\s*\{?\s*$/;

const LINES_BEFORE = 2;
const LINES_AFTER = 2;
const FARTHEST_START = 25;
/** More than this in one file is a list of something else. */
const MOST_TOKENS_A_FILE = 6_000;

export interface CodeAbout {
  path: string;
  text: string;
  tokens: number;
  /** The whole file is about the subject; else only the lines around each place that names it are here. */
  isWhole: boolean;
  /** Of what is shown, so that a change elsewhere in the file means nothing. */
  hash: string;
}

/** Whole files first. */
export function codeAbout(
  subject: Subject,
  snapshot: Snapshot,
  isRead: (path: string) => boolean,
): CodeAbout[] {
  const files = [...snapshot.files.values()].filter(({ path }) => isRead(path));
  const found = files.flatMap((file) => partAbout(subject, file));
  return found.toSorted((one, two) => Number(two.isWhole) - Number(one.isWhole));
}

function partAbout({ inName, inLine }: Subject, { path, text, tokens }: SourceFile): CodeAbout[] {
  const isWhole = inName.test(path) && tokens <= MOST_TOKENS_A_FILE;
  if (isWhole)
    return inLine.test(text) || inName.test(text)
      ? [{ path, text, tokens, isWhole, hash: shortHash(text) }]
      : [];
  const excerpt = linesNaming(inLine, text.split("\n"));
  const size = tokensOf(excerpt);
  return excerpt === "" || size > MOST_TOKENS_A_FILE
    ? []
    : [{ path, text: excerpt, tokens: size, isWhole, hash: shortHash(excerpt) }];
}

function linesNaming(subject: RegExp, lines: string[]): string {
  const shown = new Set<number>();
  for (const [index, line] of lines.entries()) {
    if (!subject.test(line) || /^\s*(?:import|use|using|from|require|package)\b/.test(line)) continue;
    for (let near = index - LINES_BEFORE; near <= index + LINES_AFTER; near++) {
      if (near >= 0 && near < lines.length) shown.add(near);
    }
    for (let above = index; above >= Math.max(0, index - FARTHEST_START); above--) {
      if (!STARTS_SOMETHING.test(lines[above])) continue;
      shown.add(above);
      break;
    }
  }
  return [...shown]
    .toSorted((one, two) => one - two)
    .map((index) => lines[index])
    .join("\n");
}
