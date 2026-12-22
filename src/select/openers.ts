/**
 * Where the rest of the app uses the files of a unit. A window or a form is often read without the screen that opens it, and
 * then nobody can say which button a customer presses to get there. A few lines around each use are enough for that.
 */
import type { Snapshot, Unit } from "../types.ts";
import { importsOf } from "./imports.ts";
import { tokensOf } from "./tokens.ts";

const LINES_AROUND = 7;
/** What more files than this use is a building block, not a window of its own. */
const MOST_USERS = 4;
const USES_PER_FILE = 2;
const MOST_TOKENS = 4_000;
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
  let tokens = 0;
  for (const path of files) {
    const all = users.get(path) ?? [];
    const others = all.filter((user) => !files.includes(user));
    // One that is used here too is explained here.
    if (others.length < all.length || others.length > MOST_USERS) continue;
    for (const user of others.slice(0, USES_PER_FILE)) {
      const lines = linesNaming(plainName(path), snapshot.files.get(user)?.text ?? "");
      tokens += tokensOf(lines);
      if (tokens > MOST_TOKENS) return uses;
      if (lines !== "") uses.push({ path: user, lines });
    }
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

/** `add_user_dialog.dart` and `AddUserDialog` are the same name. */
const plain = (text: string): string => text.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
const plainName = (path: string): string => plain(path.slice(path.lastIndexOf("/") + 1).replace(/\..*$/, ""));

function linesNaming(name: string, text: string): string {
  if (name.length < SHORTEST_NAME) return "";
  const lines = text.split("\n");
  const isImport = (line: string) =>
    /^\s*(?:import|use|using|from|export|require|const .*(?:import|require)\()/.test(line);
  const at = lines.findIndex((line) => !isImport(line) && plain(line).includes(name));
  return at < 0 ? "" : lines.slice(Math.max(0, at - LINES_AROUND), at + LINES_AROUND + 1).join("\n");
}
