/** What changed in a file, as people know it from git. Only made when the code of the earlier commit could be had. */
import { createTwoFilesPatch, FILE_HEADERS_ONLY, structuredPatch, type StructuredPatchHunk } from "diff";
import type { SourceFile } from "../types.ts";

const LINES_AROUND = 3;
/** Comparing two very different versions of a large file can take minutes. */
const LONGEST_COMPARISON_MS = 2000;
const HOW_TO_COMPARE = { context: LINES_AROUND, timeout: LONGEST_COMPARISON_MS };

/** Languages where spaces at the start of a line, or line ends, carry meaning. */
const SPACES_MATTER = new Set([
  "Python",
  "YAML",
  "Haml",
  "Slim",
  "Pug",
  "CoffeeScript",
  "Elm",
  "F#",
  "Haskell",
]);

export function diffOf(path: string, before: string, after: string): string {
  const options = { ...HOW_TO_COMPARE, headerOptions: FILE_HEADERS_ONLY };
  const patch = createTwoFilesPatch(path, path, before, after, "", "", options);
  if (patch !== undefined) return patch;
  const { removed, added } = changedLines(before, after);
  return [`--- ${path}`, `+++ ${path}`, ...removed, ...added].join("\n");
}

/** The same as single pieces with their line numbers; undefined when it would take too long. */
export function hunksOf(before: string, after: string): StructuredPatchHunk[] | undefined {
  return structuredPatch("", "", before, after, "", "", HOW_TO_COMPARE)?.hunks;
}

/** Without order and context, but quick for any size: the lines that only one version has. */
export function changedLines(before: string, after: string): { removed: string[]; added: string[] } {
  const old = new Set(before.split("\n"));
  const now = new Set(after.split("\n"));
  const removed = [...old].filter((line) => !now.has(line)).map((line) => `-${line}`);
  const added = [...now].filter((line) => !old.has(line)).map((line) => `+${line}`);
  return { removed, added };
}

/** True when only spaces and line breaks differ, and they mean nothing in this language. */
export function isOnlyFormatting(before: SourceFile, after: SourceFile): boolean {
  if (before.language === null || SPACES_MATTER.has(before.language)) return false;
  return withoutLayout(before.text) === withoutLayout(after.text);
}

/** Spaces between two words stay, because "Sign in" and "Signin" are different labels; spaces beside a symbol go. */
function withoutLayout(text: string): string {
  return text
    .trim()
    .replace(/\s+/g, " ")
    .replace(/ ?([^\p{L}\p{N}_ ]) ?/gu, "$1");
}

/** The part of a diff that was removed or added, for finding facts that share words with it. */
export function changedText(diff: string): string {
  const lines = diff.split("\n").filter((line) => /^[+-]/.test(line) && !/^(\+\+\+|---) /.test(line));
  return lines.map((line) => line.slice(1)).join("\n");
}

/** Shorter than this, a line is found nearly everywhere: `});`. */
const SHORTEST_QUOTE = 4;

/**
 * Is this one of the lines that were removed or added? A reader who says that a change did something has to name the line;
 * what it found in code that nobody touched is not news.
 */
export function isChangedLine(quote: string, diffs: string[]): boolean {
  const plain = (text: string) => text.replace(/\s+/g, " ").trim();
  // The model may copy the sign at the start of the line too.
  const wanted = plain(quote.replace(/^\s*[+-]/, ""));
  if (wanted.length < SHORTEST_QUOTE) return false;
  const lines = diffs.flatMap((diff) => changedText(diff).split("\n")).map(plain);
  // A quote may run on into the next line, but most of it has to be the changed one.
  return lines.some(
    (line) => line.includes(wanted) || (line.length > wanted.length / 2 && wanted.includes(line)),
  );
}
