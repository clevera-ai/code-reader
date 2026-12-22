/**
 * Groups files into reading units: a screen with the code it uses, or the files of a folder that belong to no screen.
 *
 * Units last for years. The first run makes them; later runs keep every unit with its id and only find a place for what is
 * new. That way a fact stays tied to the code it came from while files are added, moved, renamed and split.
 */
import { randomBytes } from "node:crypto";
import type { Notes, ReadingPlan, Snapshot, Unit } from "../types.ts";
import { appFinder, appsOf, folderOf } from "./apps.ts";
import { countUsers, importsOf, type Imports } from "./imports.ts";
import { movedFiles } from "./moves.ts";
import { isCommand, isScreen } from "./screens.ts";
import { addTo } from "./lists.ts";

export { mapOf } from "./map.ts";

/** A new unit is filled up to this size. */
const FULL_TOKENS = 40_000;
/** An old unit may grow up to this size; then it is split. */
const TOO_LARGE_TOKENS = 60_000;
/** Smaller units are put together with their neighbours: each one costs a reading of the shared files. */
const SMALL_TOKENS = 14_000;
/** What more files than this use is common to the app, not part of one screen. */
const MOST_USERS = 6;

/** Everything needed to decide where a file goes. */
interface Work {
  snapshot: Snapshot;
  imports: Imports;
  users: Map<string, number>;
  /** Files that go into units: neither shared nor skipped. */
  isWanted: (path: string) => boolean;
  startsUnit: (path: string) => boolean;
  appOf: (path: string) => string;
}

/** Keeps the units and ids of `before`. Every file ends in `plan.shared`, under `plan.skip`, or in at least one unit. */
export function makeUnits(snapshot: Snapshot, plan: ReadingPlan, before: Notes | null): Unit[] {
  const imports = importsOf(snapshot);
  const work: Work = {
    snapshot,
    imports,
    users: countUsers(imports),
    isWanted: wantedBy(plan),
    startsUnit: unitStarts(snapshot),
    appOf: appFinder(appsOf(snapshot.manifests)),
  };

  const kept = before ? keepUnits(before, work) : [];
  const placed = new Set(kept.flatMap((unit) => unit.files));
  const isNew = (path: string) => work.isWanted(path) && !placed.has(path);
  if (before) placeBesideUsers([...snapshot.files.keys()].filter(isNew), kept, placed, work);

  const starts = [...snapshot.files.keys()].filter((path) => isNew(path) && work.startsUnit(path)).sort();
  const screens = starts.map((start) => newUnit(start, withWhatItUses(start, work)));
  for (const unit of screens) for (const path of unit.files) placed.add(path);

  const rest = [...snapshot.files.keys()].filter(isNew).sort();
  return [...kept, ...joinSmall(screens, work), ...groupByFolder(rest, work)].flatMap((unit) =>
    splitIfTooLarge(unit, work),
  );
}

function wantedBy(plan: ReadingPlan): (path: string) => boolean {
  const shared = new Set(plan.shared);
  const skipped = new Set(plan.skip.map((entry) => entry.path.replace(/\/$/, "")));
  return (path) => {
    if (shared.has(path)) return false;
    for (let part = path; part !== ""; part = part.slice(0, Math.max(part.lastIndexOf("/"), 0))) {
      if (skipped.has(part)) return false;
    }
    return true;
  };
}

/** Screens; and in an app without any, such as a command line program, its commands. */
function unitStarts(snapshot: Snapshot): (path: string) => boolean {
  const appOf = appFinder(appsOf(snapshot.manifests));
  const withScreens = new Set([...snapshot.files.keys()].filter(isScreen).map(appOf));
  return (path) => isScreen(path) || (isCommand(path) && !withScreens.has(appOf(path)));
}

function newUnit(name: string, files: string[]): Unit {
  return { id: `unt_${randomBytes(6).toString("hex")}`, name, files };
}

function tokensIn(files: string[], work: Work): number {
  return files.reduce((sum, path) => sum + work.snapshot.files.get(path)!.tokens, 0);
}

/** The units of the last run, with moved files under their new path and without files that are gone. */
function keepUnits(before: Notes, work: Work): Unit[] {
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

function belongsToScreen(path: string, work: Work): boolean {
  return work.isWanted(path) && !work.startsUnit(path) && (work.users.get(path) ?? 0) <= MOST_USERS;
}

/** The file and, step by step, what it uses, as long as there is room. The closest files come first. */
function withWhatItUses(start: string, work: Work): string[] {
  const files = new Set([start]);
  let tokens = work.snapshot.files.get(start)!.tokens;
  // A Set gives back what is added to it while it is gone through, so this follows the links outwards.
  for (const path of files) {
    for (const used of work.imports.get(path)!) {
      const size = work.snapshot.files.get(used)!.tokens;
      if (files.has(used) || !belongsToScreen(used, work) || tokens + size > FULL_TOKENS) continue;
      files.add(used);
      tokens += size;
    }
  }
  return [...files];
}

/** A new file goes to the old units that use it, or else to the one that holds most of its folder, if there is room. */
function placeBesideUsers(newFiles: string[], units: Unit[], placed: Set<string>, work: Work): void {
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

/** Neighbouring small screens become one unit; a task often goes across them anyway. */
function joinSmall(units: Unit[], work: Work): Unit[] {
  const joined: Unit[] = [];
  for (const unit of units) {
    const last = joined.at(-1);
    const together = last ? [...new Set([...last.files, ...unit.files])] : unit.files;
    const isSmall = tokensIn(together, work) <= SMALL_TOKENS;
    if (last && isSmall && areNeighbours(last.name, unit.name, work)) last.files = together;
    else joined.push(unit);
  }
  return joined;
}

function areNeighbours(first: string, second: string, work: Work): boolean {
  if (work.appOf(first) !== work.appOf(second)) return false;
  const above = (path: string) => folderOf(folderOf(path).slice(0, -1));
  return folderOf(first) === folderOf(second) || above(first) === above(second);
}

/** Files that belong to no screen, folder by folder. A unit ends where a folder ends, unless it is still small. */
function groupByFolder(paths: string[], work: Work): Unit[] {
  const units: Unit[] = [];
  let files: string[] = [];
  let tokens = 0;
  const finish = () => {
    if (files.length > 0) units.push(newUnit(folderOf(files[0]!) || files[0]!, files));
    files = [];
    tokens = 0;
  };
  for (const path of paths) {
    const size = work.snapshot.files.get(path)!.tokens;
    const last = files.at(-1);
    const isOtherFolder = last !== undefined && folderOf(last) !== folderOf(path);
    const isOtherApp = last !== undefined && work.appOf(last) !== work.appOf(path);
    if (isOtherApp || tokens + size > FULL_TOKENS || (isOtherFolder && tokens > SMALL_TOKENS)) finish();
    files.push(path);
    tokens += size;
  }
  finish();
  return units;
}

/** The first files keep the unit and its id; the others get a unit of their own. */
function splitIfTooLarge(unit: Unit, work: Work): Unit[] {
  if (tokensIn(unit.files, work) <= TOO_LARGE_TOKENS) return [unit];
  const parts: string[][] = [[]];
  let tokens = 0;
  for (const path of unit.files) {
    const size = work.snapshot.files.get(path)!.tokens;
    if (parts.at(-1)!.length > 0 && tokens + size > FULL_TOKENS) {
      parts.push([]);
      tokens = 0;
    }
    parts.at(-1)!.push(path);
    tokens += size;
  }
  return parts.map((files, index) => (index === 0 ? { ...unit, files } : newUnit(files[0]!, files)));
}
