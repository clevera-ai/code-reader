/**
 * Works out where a reading starts: the units of this commit, which of them were read before and still hold the same, and
 * where every known fact comes from. It joins three things: the code, the notes of the last finished reading, and the
 * checkpoint of one that didn't finish. Each may be missing.
 */
import { wholeFile } from "../fetch/large-files.ts";
import type { SavedReading } from "../notes/checkpoint.ts";
import { movedFiles } from "../select/moves.ts";
import { mostUsefulFirst } from "../select/order.ts";
import { makeUnits } from "../select/units.ts";
import type {
  Evidence,
  KnownFact,
  Notes,
  NotedUnit,
  OtherRepository,
  ReadingPlan,
  Snapshot,
} from "../types.ts";
import { piecesOf } from "../update/effects.ts";
import { hasSameContent, noteUnits, OldCode } from "../update/what-changed.ts";
import { likelyPlaces } from "./likely-places.ts";
import { findChangesElsewhere } from "./other-code.ts";
import { MOST_TOKENS_AT_ONCE } from "./parts.ts";
import { NO_RULES, planReading } from "./plan.ts";
import { plainFact, type Reading, SHARED_UNIT } from "./reading.ts";

export interface Start extends Pick<Reading, "snapshot" | "limits" | "reader" | "checker" | "onProgress"> {
  known: KnownFact[];
  /** Facts that left the code, as Clevera has them. The notes have them too, but there may be none. */
  gone: KnownFact[];
  notes: Notes | null;
  /** The code of the commit in `notes`, when GitHub still has it. */
  oldCode: Snapshot | null;
  saved: SavedReading | null;
  /** Other repositories that changed since, as they were in `notes`. */
  oldOthers?: OtherRepository[];
}

/** A repository with this many times the files it had is planned again. */
const OUTGROWN = 1.25;
const OUTGROWN_AT_LEAST = 20;

export async function startReading(start: Start): Promise<{ reading: Reading; resumed: boolean }> {
  const { snapshot, limits, reader, checker, onProgress, notes, saved } = start;
  onProgress("choosing", 0, 0);
  const latest = saved ?? notes;
  const moved = latest ? movedFiles(snapshot, asNotes(latest, notes)) : new Map<string, string>();
  const { plan, plannedFiles } = await planFor(start, latest, moved);
  const units = unitsOf(snapshot, plan, latest ? asNotes(latest, notes) : null);

  const reading: Reading = {
    snapshot,
    limits,
    reader,
    checker,
    onProgress,
    plan,
    plannedFiles,
    units: new Map(units.map((unit) => [unit.id, unit])),
    known: new Map(start.known.map((fact) => [fact.id, { id: fact.id, ...plainFact(fact) }])),
    homes: new Map(),
    deleted: new Map(),
    gone: new Map(),
    told: new Map(),
    tasks: new Map(),
    doubts: new Map(),
    lookAgain: new Map(),
    tokensAtOnce: MOST_TOKENS_AT_ONCE,
    shownChanges: new Map(),
    guesses: new Map(),
    unchecked: new Set(notes?.unchecked),
    diffs: new Map(),
    unitChanges: new Map(),
    hasOldCode: start.oldCode !== null,
    otherCommits: commitsOfOthers(start),
  };
  if (notes) takeNotes(reading, notes, start.oldCode);
  findChangesElsewhere(reading, start.oldOthers ?? []);
  for (const fact of start.gone) {
    if (!reading.gone.has(fact.id))
      reading.gone.set(fact.id, { unit: "", files: [], id: fact.id, ...plainFact(fact) });
  }
  const resumed = saved !== null && takeSaved(reading, saved, moved);
  // Known facts without a place are asked for where their words are found.
  const homeless = [...reading.known.keys()].filter((id) => !reading.homes.has(id) && !reading.told.has(id));
  const guesses = await likelyPlaces(reading, homeless);
  for (const [id, places] of guesses.units) reading.guesses.set(id, places);
  return { reading, resumed };
}

/** Without those that the known facts were written without. */
function commitsOfOthers({ snapshot, notes, known }: Start): Record<string, string> {
  const before = notes?.others ?? {};
  const others = (snapshot.others ?? []).filter(({ name }) => known.length === 0 || name in before);
  return { ...before, ...Object.fromEntries(others.map((other) => [other.name, other.snapshot.commit])) };
}

/** A checkpoint in the form of notes, for the functions that place files and follow moves. */
function asNotes(latest: SavedReading | Notes, notes: Notes | null): Notes {
  if ("version" in latest) return latest;
  const { commit, plan, plannedFiles, units } = latest;
  return {
    version: 2,
    commit,
    product: plan.product,
    plannedFiles,
    units,
    shared: plan.shared,
    appRules: plan.appRules,
    skipped: plan.skip,
    evidence: notes?.evidence ?? {},
    unsettled: [],
    unchecked: [],
    gone: [],
  };
}

async function planFor(
  start: Start,
  latest: SavedReading | Notes | null,
  moved: Map<string, string>,
): Promise<{ plan: ReadingPlan; plannedFiles: number }> {
  const { snapshot, checker } = start;
  const files = snapshot.files.size;
  if (!latest) return { plan: await planReading(checker, snapshot), plannedFiles: files };
  const before: ReadingPlan =
    "version" in latest
      ? {
          product: latest.product,
          shared: latest.shared,
          skip: latest.skipped,
          appRules: { ...NO_RULES, ...latest.appRules },
        }
      : latest.plan;
  // The shared files stay the same over the years, or every unit would have to be read again.
  const shared = before.shared
    .map((path) => moved.get(path) ?? path)
    .filter((path) => snapshot.files.has(path));
  const plan = { ...before, shared };
  if (files < latest.plannedFiles * OUTGROWN + OUTGROWN_AT_LEAST)
    return { plan, plannedFiles: latest.plannedFiles };
  const again = await planReading(checker, snapshot);
  if (again.product === "") return { plan, plannedFiles: latest.plannedFiles };
  // Files that were read must not be skipped now: their facts would look as if they had left the code.
  const wasRead = latest.units.flatMap((unit) => unit.files).map((path) => moved.get(path) ?? path);
  const skip = again.skip.filter(
    ({ path }) => !wasRead.some((file) => file === path || file.startsWith(`${path}/`)),
  );
  return { plan: { ...plan, product: again.product, skip }, plannedFiles: files };
}

function unitsOf(snapshot: Snapshot, plan: ReadingPlan, before: Notes | null): NotedUnit[] {
  const own = before && { ...before, units: before.units.filter(({ id }) => id !== SHARED_UNIT) };
  const units = mostUsefulFirst(makeUnits(snapshot, plan, own), snapshot);
  const shared = { id: SHARED_UNIT, name: "What belongs to the whole app", files: plan.shared };
  return noteUnits(plan.shared.length > 0 ? [shared, ...units] : units, snapshot);
}

function takeNotes(reading: Reading, notes: Notes, oldCode: Snapshot | null): void {
  const moved = movedFiles(reading.snapshot, notes);
  const old = oldCode && new OldCode(oldCode, reading.snapshot, moved);
  if (old) findChanges(reading, notes, old);
  else keepUnchangedUnits(reading, notes);
  // Without the old code, a file that is held in parts may have its text in any of them.
  const whereIs = (path: string): string[] => {
    if (old) return old.whereIs(path);
    const now = moved.get(path) ?? path;
    const parts = wholeFile(now, reading.snapshot.files);
    return parts.length > 0 ? parts.map((part) => part.path) : [now];
  };
  for (const [id, evidence] of Object.entries(notes.evidence)) {
    if (!reading.known.has(id)) continue;
    const home = homeNow(reading, evidence, whereIs);
    if (home) reading.homes.set(id, home);
    else reading.deleted.set(id, evidence);
  }
  for (const fact of notes.gone)
    if (!reading.known.has(fact.id)) reading.gone.set(fact.id, { ...fact, needs: fact.needs ?? [] });
  for (const id of notes.unsettled) if (reading.homes.has(id)) reading.lookAgain.set(id, []);
  // Facts that name a changed file as their source, though it isn't in their own unit.
  for (const [id, home] of reading.homes) {
    const changes = home.files
      .flatMap((path) => reading.diffs.get(path) ?? [])
      .filter((diff) => piecesOf(diff).length === 1);
    if (changes.length > 0) reading.lookAgain.set(id, changes);
  }
}

/** Without the old code, a unit in which anything changed is read again as a whole. */
function keepUnchangedUnits(reading: Reading, notes: Notes): void {
  for (const before of notes.units) {
    const unit = reading.units.get(before.id);
    if (unit && before.state === "read" && hasSameContent(unit, before)) unit.state = "read";
  }
}

/** With the old code, only what changed is read; a unit without a change in it is done. */
function findChanges(reading: Reading, notes: Notes, old: OldCode): void {
  for (const [path, diff] of old.diffs) reading.diffs.set(path, diff);
  const read = notes.units.filter(({ state }) => state === "read");
  const wasRead = new Set(read.flatMap(({ files }) => files));
  const filesBefore = new Map(read.map(({ id, files }) => [id, files]));
  for (const unit of reading.units.values()) {
    const changes = old.changesIn(unit.files, filesBefore.get(unit.id) ?? [], wasRead);
    if (!changes) continue;
    reading.unitChanges.set(unit.id, changes);
    if (changes.length === 0) unit.state = "read";
  }
}

/** Where a fact's files are now. Null when all of them, and the unit, are gone. */
function homeNow(
  reading: Reading,
  evidence: Evidence,
  whereIs: (oldPath: string) => string[],
): Evidence | null {
  const files = [...new Set(evidence.files.flatMap(whereIs))];
  const present = files.filter((path) => reading.snapshot.files.has(path));
  const holds = (unit: NotedUnit | undefined) => unit?.files.some((path) => present.includes(path)) ?? false;
  const own = reading.units.get(evidence.unit);
  // Its unit may have been split, or its file may have found another place.
  const unit = present.length === 0 || holds(own) ? own : ([...reading.units.values()].find(holds) ?? own);
  const also = (evidence.also ?? []).filter((id) => id !== unit?.id && reading.units.has(id));
  if (!unit) return null;
  return { unit: unit.id, files, also, elsewhere: evidence.elsewhere };
}

/** Takes over what an unfinished reading found, where the code is still the same. False when nothing of it can be used. */
function takeSaved(reading: Reading, saved: SavedReading, moved: Map<string, string>): boolean {
  let isUsed = false;
  const current = new Set<string>();
  const readThere = new Set<string>();
  for (const before of saved.units) {
    const unit = reading.units.get(before.id);
    if (!unit || !hasSameContent(unit, before)) continue;
    current.add(unit.id);
    if (before.state !== "read" || unit.state === "read") continue;
    unit.state = "read";
    readThere.add(unit.id);
    isUsed = true;
  }
  for (const told of saved.told) {
    const places = [told.unit, ...told.also];
    const isOurs = told.change === "new" || reading.known.has(told.id) || reading.gone.has(told.id);
    if (isOurs && places.every((unit) => current.has(unit))) {
      reading.told.set(told.id, { ...told, files: told.files.map((path) => moved.get(path) ?? path) });
      continue;
    }
    // One of the places changed since: all of them are read again, or what only the others show would be lost.
    for (const id of places) {
      const unit = reading.units.get(id);
      if (unit) unit.state = "waiting";
    }
  }
  for (const task of saved.tasks) if (current.has(task.unit)) reading.tasks.set(task.id, task);
  for (const [id, doubt] of saved.doubts) {
    const asked = doubt.asked.filter((unit) => current.has(unit));
    if (reading.known.has(id) && asked.length > 0) reading.doubts.set(id, { ...doubt, asked });
  }
  // The unit was read, but the model left these facts out of its answer, and the run ended before it could ask again.
  for (const [id, { unit }] of reading.homes) {
    if (
      readThere.has(unit) &&
      reading.units.get(unit)?.state === "read" &&
      !reading.told.has(id) &&
      !reading.doubts.has(id) &&
      !reading.lookAgain.has(id) &&
      // When only a change was read, the facts it doesn't touch were not asked about.
      !reading.unitChanges.has(unit)
    ) {
      reading.lookAgain.set(id, []);
    }
  }
  return isUsed || reading.told.size > 0;
}
