/**
 * Finds the places in all code, and in the texts on screen, that name something: a function, a constant, a key, a sentence. A
 * reader sees the files of one screen; what decides a fact about it is often defined in a file nobody would think to show.
 */
import type { Snapshot, SourceFile } from "../types.ts";
import { endOfBlock, startOfFunction, startOfWork } from "./blocks.ts";
import { tokensOf } from "./tokens.ts";

const SHORTEST_NAME = 3;
const MOST_PLACES = 6;
const MOST_TOKENS_A_NAME = 3_000;
/** Minified code and data: nothing in it can be read. */
export const LONGEST_LINE = 400;
/** What follows a definition is what the reader wants to see. */
const AROUND_DEFINITION = { before: 3, after: 20 };
/** Of a file that is asked for itself. */
const LINES_OF_FILE = 120;
/** An ending that more files have, such as `_id`, says nothing. */
const MOST_FILES_WITH_PIECES = 3;
const AROUND_USE = { before: 5, after: 5 };
/** Of the other places in the same file: often one reads a setting and a later one acts on it. */
const MORE_IN_FILE = 4;
const MOST_LINES_ABOVE = 40;
const AROUND_MORE = { before: 1, after: 1 };
/** `$limit = `, `const limit = `, `limit := `, `let limit: number = `: what holds the value from here on. */
const HOLDS = /^\s*(?:[a-z]+\s+){0,2}([$@]?[\p{L}_][\p{L}\p{N}_]*)\s*(?::\s*[^=]{1,40})?(?::=|=(?![=>]))/u;
const DEFINES =
  /\b(?:function|func|fun|fn|def|class|module|interface|trait|enum|struct|type|const|let|var|val|final|static|case)\b/;
/** It only says that the file uses the name; where and how is in another line. */
export const IMPORTS =
  /^\s*(?:import|using|use|include|#include|@import|from|require\w*|export\s*[{*])\b|\bfrom\s+["']|\brequire\(|^\s*[\w$]+,?$/;

export interface Place {
  path: string;
  lines: string;
}

/**
 * `isShown`: files the reader has in view already. When nothing is called what was asked for, as in `Accounts.showLogin(_:)`
 * or "what opens showLogin", the names of code in it are looked for, the last one first.
 */
export function placesNaming(name: string, snapshot: Snapshot, isShown: (path: string) => boolean): Place[] {
  return [...placesHere(name, snapshot, isShown), ...placesElsewhere(name, snapshot)];
}

/** Those of the other repositories too. */
export const allFiles = ({ files, others = [] }: Snapshot): SourceFile[] => [
  ...files.values(),
  ...others.flatMap((other) => [...other.snapshot.files.values()]),
];

/** The same in the other repositories of the product, with their name before the path. */
export function placesElsewhere(name: string, { others = [] }: Snapshot): Place[] {
  return others.flatMap((other) =>
    placesHere(name, other.snapshot, () => false, conditionsAbove).map(({ path, lines }) => ({
      path: `${path} (in the repository ${other.name})`,
      lines,
    })),
  );
}

/** More lines to show for one that names something. */
type Beside = (lines: string[], at: number) => { from: number; to: number }[];

/**
 * Nobody sees the rest of a file from another repository. What a value is made of is decided above the line: from where its
 * function begins, and where the class or module begins its work.
 */
const conditionsAbove: Beside = (lines, at) => {
  const starts = new Set([startOfFunction(lines, at), startOfWork(lines)]);
  return [...starts].flatMap((from) => {
    if (from === null) return [];
    const end = endOfBlock(lines, from);
    return [{ from, to: Math.min(from < at && at < end ? at : end, from + MOST_LINES_ABOVE) }];
  });
};

export function placesHere(
  name: string,
  snapshot: Snapshot,
  isShown: (path: string) => boolean,
  beside: Beside = () => [],
): Place[] {
  for (const wanted of [name.trim(), ...codeNamesIn(name).toReversed()]) {
    const places = placesOf(wanted, snapshot, isShown, beside);
    if (places.length > 0) return [...places, ...placesPuttingTogether(wanted, snapshot, isShown)];
  }
  return [];
}

/**
 * `sorting_layout` may be read as `type() + "_layout"`: nobody writes the whole name but the one who defines it. So the lines
 * that have its beginning or its end in quotes are shown too, as long as there are only a few.
 */
function placesPuttingTogether(
  name: string,
  snapshot: Snapshot,
  isShown: (path: string) => boolean,
): Place[] {
  if (!/^[a-z0-9]+(?:[_-][a-z0-9]+)+$/i.test(name)) return [];
  const cuts = [...name.matchAll(/[_-]/g)].map(({ index }) => index);
  const pieces = cuts.flatMap((at) => [
    `${name.slice(0, at + 1)}'`,
    `${name.slice(0, at + 1)}"`,
    `'${name.slice(at)}`,
    `"${name.slice(at)}`,
  ]);
  const isWhole = (piece: string, line: string) =>
    /["']$/.test(piece)
      ? line.includes(`'${piece}`) || line.includes(`"${piece}`)
      : line.includes(`${piece}'`) || line.includes(`${piece}"`);
  const found: Place[] = [];
  for (const { path, text } of snapshot.files.values()) {
    if (isShown(path) || !pieces.some((piece) => text.includes(piece))) continue;
    const lines = text.split("\n");
    const at = lines.flatMap((line, index) =>
      line.length <= LONGEST_LINE && pieces.some((piece) => isWhole(piece, line)) ? [index] : [],
    );
    if (at.length === 0) continue;
    const spans = at
      .slice(0, MORE_IN_FILE)
      .map((index) => ({ from: index - AROUND_USE.before, to: index + AROUND_USE.after }));
    found.push({ path, lines: excerptOf(lines, spans) });
    if (found.length > MOST_FILES_WITH_PIECES) return [];
  }
  return withinLimit(found);
}

/** `showLogin`, `max_seats`, `MAX_SEATS`, `LoginView`, and not the words of a sentence. */
function codeNamesIn(text: string): string[] {
  return (text.match(/[\p{L}_$][\p{L}\p{N}_$]*/gu) ?? []).filter((word) =>
    /\p{Ll}\p{Lu}|[^_]_[^_]/u.test(word),
  );
}

/** Definitions first, then files that use the name, then those that only bring it in. */
function placesOf(
  wanted: string,
  snapshot: Snapshot,
  isShown: (path: string) => boolean,
  beside: Beside,
): Place[] {
  if (wanted.length < SHORTEST_NAME) return [];
  const found: (Place & { rank: number })[] = [];
  for (const { path, text } of snapshot.files.values()) {
    if (isShown(path)) continue;
    if (isCalled(path, wanted)) {
      const beginning = text.split("\n").slice(0, LINES_OF_FILE).join("\n");
      found.push({ path, lines: beginning, rank: 0 });
      continue;
    }
    if (!text.includes(wanted)) continue;
    const lines = text.split("\n");
    const at = lines.flatMap((line, index) =>
      line.includes(wanted) && line.length <= LONGEST_LINE ? [index] : [],
    );
    if (at.length === 0) continue;
    const definition = at.find((index) => isDefinition(lines[index], wanted));
    const { before, after } = definition === undefined ? AROUND_USE : AROUND_DEFINITION;
    const use = at.find((index) => !IMPORTS.test(lines[index]));
    const line = definition ?? use ?? at[0];
    const more = [...new Set([...usesOfWhatHolds(lines, at, wanted), ...at])]
      .filter((index) => index < line - before || index > line + after)
      .filter((index) => !IMPORTS.test(lines[index]))
      .slice(0, MORE_IN_FILE);
    const spans = [
      { from: line - before, to: line + after },
      ...beside(lines, line),
      ...more.map((index) => ({ from: index - AROUND_MORE.before, to: index + AROUND_MORE.after })),
    ];
    found.push({
      path,
      lines: excerptOf(lines, spans),
      rank: definition !== undefined ? 0 : use !== undefined ? 1 : 2,
    });
  }
  found.sort((one, two) => one.rank - two.rank);
  return withinLimit([...textsNaming(wanted, snapshot), ...found.slice(0, MOST_PLACES)]);
}

/** A value is read into a variable and used further on, under that name: what is done with it is there. */
function usesOfWhatHolds(lines: string[], at: number[], wanted: string): number[] {
  return at.flatMap((index) => {
    const holder = HOLDS.exec(lines[index])?.[1];
    if (
      !holder ||
      holder.length < SHORTEST_NAME ||
      holder === wanted ||
      !isAfter(lines[index], holder, wanted)
    )
      return [];
    const isNamed = new RegExp(`(?<![\\p{L}\\p{N}_$@])${holder.replace("$", "\\$")}(?![\\p{L}\\p{N}_])`, "u");
    const next = lines.findIndex(
      (line, later) => later > index && line.length <= LONGEST_LINE && isNamed.test(line),
    );
    return next === -1 ? [] : [next];
  });
}

const isAfter = (line: string, holder: string, wanted: string) =>
  line.indexOf(wanted) > line.indexOf(holder) + holder.length;

/** The lines of these places in the file's order, with a mark where some are left out. */
export function excerptOf(lines: string[], spans: { from: number; to: number }[]): string {
  const shown = new Set(
    spans.flatMap(({ from, to }) => Array.from({ length: to - from + 1 }, (_, step) => from + step)),
  );
  const inOrder = [...shown].filter((index) => index >= 0 && index < lines.length).sort((a, b) => a - b);
  return inOrder
    .flatMap((index, nth) => (nth > 0 && index > inOrder[nth - 1] + 1 ? ["…", lines[index]] : [lines[index]]))
    .join("\n");
}

/** `teams/invite.html.erb` is the file that `teams/invite` or `invite` names. */
function isCalled(path: string, name: string): boolean {
  const file = `/${path}`;
  return file.endsWith(`/${name}`) || file.replace(/\.[^/]*$/, "").endsWith(`/${name}`);
}

/** `function maxSeats(`, `MAX_SEATS = 5`, `max_seats: 5` */
function isDefinition(line: string, name: string): boolean {
  const after = line.slice(line.indexOf(name) + name.length);
  return DEFINES.test(line.slice(0, line.indexOf(name))) || /^["']?\s*(?::(?!:)|=(?!=))/.test(after);
}

function textsNaming(name: string, snapshot: Snapshot): Place[] {
  const lines: string[] = [];
  for (const { texts } of snapshot.wording) {
    for (const [key, text] of texts)
      if (key.includes(name) || text.includes(name)) lines.push(`${key}: ${text}`);
  }
  return lines.length === 0 ? [] : [{ path: "texts on screen", lines: lines.slice(0, 20).join("\n") }];
}

function withinLimit(places: Place[]): Place[] {
  let tokens = 0;
  return places.filter(({ lines }) => (tokens += tokensOf(lines)) <= MOST_TOKENS_A_NAME);
}
