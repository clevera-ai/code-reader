/**
 * Recognises files that were moved or renamed since the last run, so that what is known about them stays with them.
 * Only paths and hashes are remembered between runs, so this works without the old code.
 */
import type { Notes, Snapshot } from "../types.ts";
import { folderOf } from "./apps.ts";
import { closestTo } from "./imports.ts";
import { addTo } from "./lists.ts";

/** Many files have these names; two of them have nothing to do with each other. */
const COMMON_NAME =
  /^(?:index|main|app|page|layout|route|mod|lib|utils?|helpers?|types?|constants?|__init__|\+\w+|show|edit|new|create|update|list|_form)$/;

/** Old path → new path, for every file that lies somewhere else now. */
export function movedFiles(snapshot: Snapshot, before: Notes): Map<string, string> {
  const hashes = new Map<string, string>(before.shared.map((path) => [path, ""]));
  for (const unit of before.units) {
    for (const [path, hash] of Object.entries(unit.hashes)) hashes.set(path, hash);
  }
  const missing = new Set([...hashes.keys()].filter((path) => !snapshot.files.has(path)));
  const added = new Set([...snapshot.files.keys()].filter((path) => !hashes.has(path)));
  const moves = new Map<string, string>();
  if (missing.size === 0 || added.size === 0) return moves;
  const record = (from: string, to: string) => {
    moves.set(from, to);
    missing.delete(from);
    added.delete(to);
  };

  pairSameContent(snapshot, hashes, missing, added, record);
  pairSameFolderMove(moves, missing, added, record);
  pairSameName(missing, added, record);
  return moves;
}

type RecordMove = (from: string, to: string) => void;

/** The surest sign: the content did not change at all. */
function pairSameContent(
  snapshot: Snapshot,
  hashes: Map<string, string>,
  missing: Set<string>,
  added: Set<string>,
  record: RecordMove,
): void {
  const byHash = new Map<string, string[]>();
  for (const path of added) addTo(byHash, snapshot.files.get(path)!.hash, path);
  for (const path of [...missing]) {
    const candidates = byHash.get(hashes.get(path)!)?.filter((candidate) => added.has(candidate)) ?? [];
    if (candidates.length === 0) continue;
    const sameName = candidates.filter((candidate) => nameOf(candidate) === nameOf(path));
    record(path, closestTo(path, sameName.length > 0 ? sameName : candidates));
  }
}

/** When most files of a folder moved together, a file that was also edited on the way went the same way. */
function pairSameFolderMove(
  moves: Map<string, string>,
  missing: Set<string>,
  added: Set<string>,
  record: RecordMove,
): void {
  const folderMoves = new Map<string, Map<string, number>>();
  for (const [from, to] of moves) {
    const [oldFolder, newFolder] = withoutSameEnding(folderOf(from), folderOf(to));
    if (oldFolder === newFolder) continue;
    const targets = folderMoves.get(oldFolder) ?? new Map<string, number>();
    targets.set(newFolder, (targets.get(newFolder) ?? 0) + 1);
    folderMoves.set(oldFolder, targets);
  }
  if (folderMoves.size === 0) return;
  for (const path of [...missing]) {
    for (let folder = folderOf(path); ; folder = folderOf(folder.slice(0, -1))) {
      const targets = [...(folderMoves.get(folder) ?? [])].sort((a, b) => b[1] - a[1]);
      const target = targets
        .map(([newFolder]) => newFolder + path.slice(folder.length))
        .find((to) => added.has(to));
      if (target) record(path, target);
      if (target || folder === "") break;
    }
  }
}

/** `a/b/team/` and `c/team/` differ in `a/b/` and `c/`. */
function withoutSameEnding(first: string, second: string): [string, string] {
  const a = first.split("/");
  const b = second.split("/");
  while (a.length > 1 && b.length > 1 && a.at(-2) === b.at(-2)) {
    a.splice(-2, 1);
    b.splice(-2, 1);
  }
  return [a.join("/"), b.join("/")];
}

/** The same telling name, gone in one place and new in one other; also `Invite.js` that became `Invite.tsx`. */
function pairSameName(missing: Set<string>, added: Set<string>, record: RecordMove): void {
  const byName = new Map<string, string[]>();
  for (const path of added) addTo(byName, stemOf(path), path);
  const missingNames = new Map<string, number>();
  for (const path of missing) missingNames.set(stemOf(path), (missingNames.get(stemOf(path)) ?? 0) + 1);

  for (const path of [...missing]) {
    const candidates = byName.get(stemOf(path)) ?? [];
    const inSameFolder = candidates.filter((candidate) => folderOf(candidate) === folderOf(path));
    if (inSameFolder.length === 1 && added.has(inSameFolder[0]!)) record(path, inSameFolder[0]!);
    else if (
      candidates.length === 1 &&
      missingNames.get(stemOf(path)) === 1 &&
      !COMMON_NAME.test(stemOf(path))
    ) {
      if (added.has(candidates[0]!)) record(path, candidates[0]!);
    }
  }
}

function nameOf(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

function stemOf(path: string): string {
  const name = nameOf(path);
  return name.slice(0, Math.max(name.indexOf(".", 1), 0) || undefined).toLowerCase();
}
