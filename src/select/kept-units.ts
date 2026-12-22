/**
 * Carries the units of the last run over to the code as it is now: moved files keep their unit, deleted ones leave it, and
 * new ones join the unit that uses them.
 */
import type { Notes, Unit } from "../types.ts";
import { folderOf } from "./apps.ts";
import { addTo } from "./lists.ts";
import { movedFiles } from "./moves.ts";
import {
  belongsToScreen,
  FULL_TOKENS,
  MOST_USERS,
  tokensIn,
  TOO_LARGE_TOKENS,
  type Work,
} from "./unit-work.ts";

/** The units of the last run, with moved files under their new path and without files that are gone. */
export function keepUnits(before: Notes, work: Work): Unit[] {
  const moves = movedFiles(work.snapshot, before);
  const units: Unit[] = [];
  for (const { id, name, files, hashes } of before.units) {
    const now = files
      .map((path) => moves.get(path) ?? path)
      .filter((path) => work.snapshot.files.has(path) && work.isWanted(path));
    if (now.length === 0) continue;
    const changed = now.filter((path) => hashes[path] !== work.snapshot.files.get(path)!.hash);
    const unit = { id, name: moves.get(name) ?? name, files: [...new Set(now)] };
    addNewlyUsed(unit, changed, work);
    units.push(unit);
  }
  return units;
}

/** An edited screen can use a file that was there before. It is read along from now on. */
function addNewlyUsed(unit: Unit, changed: string[], work: Work): void {
  let tokens = tokensIn(unit.files, work);
  for (const path of changed) {
    for (const used of work.imports.get(path)!) {
      const size = work.snapshot.files.get(used)!.tokens;
      if (unit.files.includes(used) || !belongsToScreen(used, work) || tokens + size > FULL_TOKENS) continue;
      unit.files.push(used);
      tokens += size;
    }
  }
}

/** A new file goes to the old units that use it, or else to the one that holds most of its folder, if there is room. */
export function placeBesideUsers(newFiles: string[], units: Unit[], placed: Set<string>, work: Work): void {
  const unitsOf = new Map<string, Unit[]>();
  const unitsInFolder = new Map<string, Map<Unit, number>>();
  const sizes = new Map<Unit, number>();
  for (const unit of units) {
    sizes.set(unit, tokensIn(unit.files, work));
    for (const path of unit.files) {
      addTo(unitsOf, path, unit);
      const inFolder = unitsInFolder.get(folderOf(path)) ?? new Map<Unit, number>();
      inFolder.set(unit, (inFolder.get(unit) ?? 0) + 1);
      unitsInFolder.set(folderOf(path), inFolder);
    }
  }
  const usersOf = new Map<string, string[]>(newFiles.map((path) => [path, []]));
  for (const [path, used] of work.imports) {
    for (const target of used) usersOf.get(target)?.push(path);
  }

  for (const path of newFiles) {
    if (work.startsUnit(path)) continue;
    const size = work.snapshot.files.get(path)!.tokens;
    const hasRoom = (unit: Unit) => sizes.get(unit)! + size <= TOO_LARGE_TOKENS;
    const users = belongsToScreen(path, work)
      ? usersOf.get(path)!.flatMap((user) => unitsOf.get(user) ?? [])
      : [];
    const neighbours = [...(unitsInFolder.get(folderOf(path)) ?? [])].sort((a, b) => b[1] - a[1]);
    let homes = [...new Set(users)].filter(hasRoom).slice(0, MOST_USERS);
    if (homes.length === 0)
      homes = neighbours
        .map(([unit]) => unit)
        .filter(hasRoom)
        .slice(0, 1);
    for (const unit of homes) {
      unit.files.push(path);
      sizes.set(unit, sizes.get(unit)! + size);
      placed.add(path);
    }
  }
}
