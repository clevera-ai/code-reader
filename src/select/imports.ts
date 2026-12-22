/**
 * Which file uses which, so that a screen is read together with its rules. Each language says this in its own way:
 *
 * - JavaScript and its relatives name a path or a package (`import-paths.ts`).
 * - Python, Go, Dart, Rust and C name a module (`import-modules.ts`).
 * - Java, Kotlin, C#, Swift, PHP, Ruby and others name a class, wherever its file lies (`import-names.ts`).
 * - A page template is named in a text, by the code that shows it (`import-screens.ts`).
 *
 * This is a best guess. A link that is missed costs a little context; a file is never left unread because of it.
 */
import type { Snapshot } from "../types.ts";
import { modulePathFinder } from "./import-modules.ts";
import { namedTypeFinder } from "./import-names.ts";
import { scriptImportFinder } from "./import-paths.ts";
import { screenFinder } from "./import-screens.ts";

/** Path → the paths of the files it uses. */
export type Imports = Map<string, Set<string>>;

const KNOWN = new WeakMap<Snapshot, Imports>();

export function importsOf(snapshot: Snapshot): Imports {
  let imports = KNOWN.get(snapshot);
  if (!imports) {
    imports = findImports(snapshot);
    KNOWN.set(snapshot, imports);
  }
  return imports;
}

function findImports(snapshot: Snapshot): Imports {
  const finders = [scriptImportFinder(snapshot), modulePathFinder(snapshot), namedTypeFinder(snapshot)];
  const imports: Imports = new Map();
  for (const file of snapshot.files.values()) {
    const used = new Set<string>();
    for (const find of finders) {
      for (const path of find(file)) used.add(path);
    }
    used.delete(file.path);
    imports.set(file.path, used);
  }
  // The other way round for screens: what a person sees comes first, and the code behind it is read along with it.
  const findScreens = screenFinder(snapshot);
  for (const file of snapshot.files.values()) {
    for (const screen of findScreens(file)) {
      if (screen !== file.path) imports.get(screen)!.add(file.path);
    }
  }
  return imports;
}

/** How many files use each file. */
export function countUsers(imports: Imports): Map<string, number> {
  const users = new Map<string, number>();
  for (const used of imports.values()) {
    for (const path of used) users.set(path, (users.get(path) ?? 0) + 1);
  }
  return users;
}

/** Of several files with the same name, the one that lies closest to the file that uses it. */
export function closestTo(path: string, candidates: string[]): string {
  let best = candidates[0]!;
  let bestLength = -1;
  for (const candidate of candidates) {
    const length = sharedBeginning(path, candidate);
    if (length > bestLength) {
      best = candidate;
      bestLength = length;
    }
  }
  return best;
}

/** Length of the folders two paths have in common. */
function sharedBeginning(first: string, second: string): number {
  let shared = 0;
  for (let index = 0; index < first.length && first[index] === second[index]; index++) {
    if (first[index] === "/") shared = index + 1;
  }
  return shared;
}
