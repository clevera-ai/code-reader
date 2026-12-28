/**
 * What a form stores, a server reads somewhere else, under the same name: `name="usage_limit"` here, `get('usage_limit')` there.
 * Neither says it all: the form has the words on screen, the server what comes of them. This finds the lines of the other side
 * by the names that few files use, so it needs to know nothing about languages or frameworks.
 */
import type { Snapshot } from "../types.ts";
import { excerptOf, IMPORTS, LONGEST_LINE, type Place } from "./find-lines.ts";
import { tokensOf } from "./tokens.ts";

/** `usage_limit`, `usage-limit`, `usageLimit`; one word alone is found everywhere. */
const NAMES = /[\p{L}_$][\p{L}\p{N}]*(?:[_-][\p{L}\p{N}]+)+|\p{Ll}[\p{Ll}\p{N}]+(?:\p{Lu}[\p{Ll}\p{N}]+)+/gu;
const SHORTEST_NAME = 7;
/** What more files than this use is a building block. */
const MOST_FILES = 6;
const USES_IN_FILE = 3;
/** The words on screen mostly stand above a field. */
/** Of the names in either of two files in one language: with more in common, one was made after the other, for another thing. */
const ALIKE = 0.3;
const AROUND = { before: 9, after: 6 };
const MOST_TOKENS = 9_000;
const MOST_TOKENS_A_FILE = 3_000;

const KNOWN = new WeakMap<Snapshot, Map<string, Set<string>>>();

export function otherSideOf(
  files: string[],
  snapshot: Snapshot,
  isShown: (path: string) => boolean,
): Place[] {
  const filesNaming = namesOf(snapshot);
  /** By file elsewhere, the names it shares with these; the more of them, the more it is their other side. */
  const shared = new Map<string, { names: string[]; weight: number }>();
  for (const path of files) {
    for (const name of namesIn(snapshot.files.get(path)?.text ?? "")) {
      const all = filesNaming.get(name)!;
      if (all.size > MOST_FILES) continue;
      for (const other of all) {
        if (isShown(other)) continue;
        const entry = shared.get(other) ?? { names: [], weight: 0 };
        if (entry.names.includes(name)) continue;
        entry.names.push(name);
        // Two languages have nothing in common but what one hands to the other.
        entry.weight += (kindOf(other) === kindOf(path) ? 1 : 3) / all.size;
        shared.set(other, entry);
      }
    }
  }
  const places: Place[] = [];
  let tokens = 0;
  for (const [path, { names }] of [...shared].sort(([, one], [, two]) => two.weight - one.weight)) {
    const { text } = snapshot.files.get(path)!;
    if (
      files.some(
        (file) => kindOf(file) === kindOf(path) && isAlike(snapshot.files.get(file)?.text ?? "", text),
      )
    )
      continue;
    const lines = linesNaming(names, text);
    const size = tokensOf(lines);
    if (lines === "" || tokens + size > MOST_TOKENS) continue;
    tokens += size;
    places.push({ path, lines });
  }
  return places;
}

function linesNaming(names: string[], text: string): string {
  const lines = text.split("\n");
  const found = names.map((name) =>
    lines.flatMap((line, index) =>
      line.length <= LONGEST_LINE && line.includes(name) && !IMPORTS.test(line) ? [index] : [],
    ),
  );
  const spans: { from: number; to: number }[] = [];
  let excerpt = "";
  // The first use of every name before the second of any.
  for (let nth = 0; nth < USES_IN_FILE; nth++) {
    for (const at of found) {
      if (at[nth] === undefined) continue;
      const wider = excerptOf(lines, [
        ...spans,
        { from: at[nth] - AROUND.before, to: at[nth] + AROUND.after },
      ]);
      if (tokensOf(wider) > MOST_TOKENS_A_FILE) return excerpt;
      spans.push({ from: at[nth] - AROUND.before, to: at[nth] + AROUND.after });
      excerpt = wider;
    }
  }
  return excerpt;
}

function namesOf(snapshot: Snapshot): Map<string, Set<string>> {
  let names = KNOWN.get(snapshot);
  if (!names) {
    names = new Map();
    for (const { path, text } of snapshot.files.values()) {
      for (const name of namesIn(text)) names.set(name, (names.get(name) ?? new Set()).add(path));
    }
    KNOWN.set(snapshot, names);
  }
  return names;
}

function isAlike(one: string, two: string): boolean {
  const [ofOne, ofTwo] = [namesIn(one), namesIn(two)];
  const both = [...ofOne].filter((name) => ofTwo.has(name)).length;
  return both > ALIKE * (ofOne.size + ofTwo.size - both);
}

const namesIn = (text: string): Set<string> =>
  new Set((text.match(NAMES) ?? []).filter((name) => name.length >= SHORTEST_NAME));

const kindOf = (path: string): string => path.slice(path.lastIndexOf(".") + 1);
