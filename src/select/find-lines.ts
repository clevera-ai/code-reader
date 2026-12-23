/**
 * Finds the places in all code, and in the texts on screen, that name something: a function, a constant, a key, a sentence. A
 * reader sees the files of one screen; what decides a fact about it is often defined in a file nobody would think to show.
 */
import type { Snapshot } from "../types.ts";
import { tokensOf } from "./tokens.ts";

const SHORTEST_NAME = 3;
const MOST_PLACES = 6;
const MOST_TOKENS_A_NAME = 3_000;
/** Minified code and data: nothing in it can be read. */
const LONGEST_LINE = 400;
/** What follows a definition is what the reader wants to see. */
const AROUND_DEFINITION = { before: 3, after: 20 };
/** Of a file that is asked for itself. */
const LINES_OF_FILE = 120;
const AROUND_USE = { before: 5, after: 5 };
const DEFINES =
  /\b(?:function|func|fun|fn|def|class|module|interface|trait|enum|struct|type|const|let|var|val|final|static|case)\b/;
/** It only says that the file uses the name; where and how is in another line. */
const IMPORTS =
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
  for (const wanted of [name.trim(), ...codeNamesIn(name).toReversed()]) {
    const places = placesOf(wanted, snapshot, isShown);
    if (places.length > 0) return places;
  }
  return [];
}

/** `showLogin`, `max_seats`, `MAX_SEATS`, `LoginView`, and not the words of a sentence. */
function codeNamesIn(text: string): string[] {
  return (text.match(/[\p{L}_$][\p{L}\p{N}_$]*/gu) ?? []).filter((word) =>
    /\p{Ll}\p{Lu}|[^_]_[^_]/u.test(word),
  );
}

/** Definitions first, then files that use the name, then those that only bring it in. */
function placesOf(wanted: string, snapshot: Snapshot, isShown: (path: string) => boolean): Place[] {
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
    const excerpt = lines.slice(Math.max(0, line - before), line + after + 1).join("\n");
    found.push({ path, lines: excerpt, rank: definition !== undefined ? 0 : use !== undefined ? 1 : 2 });
  }
  found.sort((one, two) => one.rank - two.rank);
  return withinLimit([...textsNaming(wanted, snapshot), ...found.slice(0, MOST_PLACES)]);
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
