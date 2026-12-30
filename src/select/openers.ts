/**
 * Where the rest of the app uses the files of a unit. A window or a form is often read without the screen that opens it, and
 * then nobody can say which button a customer presses to get there. A few lines around each use are enough for that.
 *
 * All uses are shown, each with what it stands in: a tab that two windows have and the other five don't would otherwise be
 * taken for a tab of all of them.
 */
import type { Snapshot, Unit } from "../types.ts";
import { excerptOf, LONGEST_LINE } from "./find-lines.ts";
import { importsOf } from "./imports.ts";
import { tokensOf } from "./tokens.ts";

const LINES_AROUND = 7;
/** What more files than this use is a building block, not a window of its own. */
const MOST_USERS = 4;
/** From a part to what shows it, and on to what shows that. */
const MOST_STEPS = 4;
const USES_PER_FILE = 3;
/** What a use stands in, from the inside out: the window, the tab, the condition around it. */
const MOST_LEVELS_UP = 8;
/** Of an element whose attributes stand on lines of their own. */
const LINES_OF_A_TAG = 5;
const MOST_TOKENS = 6_000;
/** A shorter name is found everywhere. */
const SHORTEST_NAME = 7;

const KNOWN = new WeakMap<Snapshot, Map<string, string[]>>();

export interface Use {
  /** The file outside the unit. */
  path: string;
  lines: string;
}

export function usesElsewhere(files: Unit["files"], snapshot: Snapshot): Use[] {
  const users = usersOf(snapshot);
  const uses: Use[] = [];
  const isFollowed = new Set(files);
  let tokens = 0;
  // A row is in a list, the list in a tab, and only the window around the tab says what it is there for.
  let parts = files;
  for (let step = 1; step <= MOST_STEPS && parts.length > 0; step++) {
    const next: string[] = [];
    for (const path of parts) {
      const others = (users.get(path) ?? []).filter((user) => !files.includes(user));
      if (others.length > MOST_USERS) continue;
      for (const user of others) {
        const lines = linesNaming(plainName(path), snapshot.files.get(user)?.text ?? "");
        const size = tokensOf(lines);
        if (lines === "" || tokens + size > MOST_TOKENS) continue;
        tokens += size;
        uses.push({ path: user, lines });
        if (!isFollowed.has(user)) next.push(user);
        isFollowed.add(user);
      }
    }
    parts = next;
  }
  return uses;
}

function usersOf(snapshot: Snapshot): Map<string, string[]> {
  let users = KNOWN.get(snapshot);
  if (!users) {
    users = new Map();
    for (const [user, used] of importsOf(snapshot)) {
      for (const path of used) users.set(path, [...(users.get(path) ?? []), user]);
    }
    KNOWN.set(snapshot, users);
  }
  return users;
}

/** `<AddUser`, `<add-user`, `AddUserDialog(` */
const PUTS = /<([\p{L}][\p{L}\p{N}_-]*)|([\p{L}_][\p{L}\p{N}_]*)\s*\(/gu;
/** Not the `>` that ends an element whose first line is further up. */
const HAS_WORDS = /[\p{L}\p{N}]/u;
/** An element that goes on in the next line. */
const OPENS_TAG = /^\s*<[A-Za-z][^>]*$/;

/** `add_user_dialog.dart` and `AddUserDialog` are the same name. */
const plain = (text: string): string => text.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
/** `conditions/index.js` is brought in as `conditions`. */
function plainName(path: string): string {
  const [folder = "", file = folder] = path.split("/").slice(-2);
  const name = file.replace(/\..*$/, "");
  return plain(name === "index" ? folder : name);
}

function linesNaming(name: string, text: string): string {
  if (name.length < SHORTEST_NAME) return "";
  const lines = text.split("\n");
  const isImport = (line: string) =>
    /^\s*(?:import|use|using|from|export|require|const .*(?:import|require)\()/.test(line);
  const naming = lines.flatMap((line, index) =>
    line.length <= LONGEST_LINE && !isImport(line) && plain(line).includes(name) ? [index] : [],
  );
  // Where it is put on the screen or called says more than a variable named after it.
  const isPut = (index: number) =>
    [...lines[index]!.matchAll(PUTS)].some(([, element, call]) => plain(element ?? call ?? "") === name);
  const put = naming.filter(isPut);
  const uses = (put.length > 0 ? put : naming).slice(0, USES_PER_FILE);
  return excerptOf(
    lines,
    uses.flatMap((at) => [{ from: at - LINES_AROUND, to: at + LINES_AROUND }, ...around(lines, at)]),
  );
}

/** The first lines of everything that a line stands in, as its indentation tells. */
export function around(lines: string[], at: number): { from: number; to: number }[] {
  const found: { from: number; to: number }[] = [];
  let indent = indentOf(lines[at]!);
  for (let above = at - 1; above >= 0 && indent > 0 && found.length < MOST_LEVELS_UP; above--) {
    const line = lines[above]!;
    if (!HAS_WORDS.test(line) || line.length > LONGEST_LINE || indentOf(line) >= indent) continue;
    indent = indentOf(line);
    const rest = lines.slice(above, above + LINES_OF_A_TAG);
    const end = OPENS_TAG.test(line) ? rest.findIndex((each) => /(?<!=)>\s*$/.test(each)) : 0;
    found.push({ from: above, to: above + (end < 0 ? rest.length - 1 : end) });
  }
  return found;
}

const indentOf = (line: string): number => line.length - line.trimStart().length;
