/**
 * Groups files into reading units: a screen with the code it uses, or the files of a folder that belong to no screen.
 *
 * Units last for years. The first run makes them; later runs keep every unit with its id and only find a place for what is
 * new. That way a fact stays tied to the code it came from while files are added, moved, renamed and split.
 */
import { randomBytes } from "node:crypto";
import type { Notes, ReadingPlan, Snapshot, Unit } from "../types.ts";
import { appFinder, appsOf, folderOf } from "./apps.ts";
import { countUsers, importsOf } from "./imports.ts";
import { keepUnits, placeBesideUsers } from "./kept-units.ts";
import { isCommand, isScreen } from "./screens.ts";
import { belongsToScreen, FULL_TOKENS, tokensIn, TOO_LARGE_TOKENS, type Work } from "./unit-work.ts";

export { mapOf } from "./map.ts";

/** Smaller units are put together with their neighbours: each one costs a reading of the shared files. */
const SMALL_TOKENS = 14_000;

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
