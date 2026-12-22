/**
 * Looks at single facts again without reading their whole unit anew: because something elsewhere changed, or because the
 * code that was read so far doesn't show them any more.
 *
 * Nothing is called absent on one answer. A fact in doubt is asked for once more where it was, and in the places that are
 * most like it; only when none has it, and no unit is left to read, it is absent.
 */
import type { Evidence } from "../types.ts";
import type { WrittenFact } from "./answers.ts";
import { compareWithCode, type Judged } from "./compare.ts";
import { likelyPlaces } from "./likely-places.ts";
import { inPartsThatFit, partsOf, viewOf } from "./parts.ts";
import { placesItWentTo } from "./moved-text.ts";
import { recordNew, recordVerdicts } from "./read-unit.ts";
import { askSafely } from "./read-units.ts";
import { type Reading, waitingUnits } from "./reading.ts";
import { forEachTogether, groupsOf } from "./together.ts";

const TIMES_AT_HOME = 2;
const TIMES_ELSEWHERE = 1;
const GUESSED_PLACES = 2;
/** Of the changes that are shown with the facts they may touch. */
const MOST_CHANGE_CHARACTERS = 80_000;

interface AskAgain {
  /** What the checker wants to know. */
  questions?: { id: string; question: string }[];
  /** Files to show beside those the facts rest on. */
  files?: string[];
}

/**
 * Asks the reader about known facts in one unit. The first time it sees the files they rest on; when it didn't find a fact
 * there, or has questions and no files to look at, the whole unit. False: there was no answer.
 */
export async function askAgain(
  reading: Reading,
  unitId: string,
  ids: string[],
  { questions = [], files = [] }: AskAgain = {},
): Promise<boolean> {
  const unit = reading.units.get(unitId);
  if (!unit || ids.length === 0) return true;
  for (const id of ids) {
    const changes = reading.lookAgain.get(id) ?? [];
    if (changes.length > 0) reading.shownChanges.set(id, changes);
  }
  const changes = [...new Set(ids.flatMap((id) => reading.shownChanges.get(id) ?? []))];
  return askSafely(reading, async () => {
    // An answer to the checker may be a new fact, but not in an update, where it would be about code nobody touched.
    const wantNew = questions.length > 0 && !reading.hasOldCode;
    const isWhole =
      (questions.length > 0 && files.length === 0) ||
      ids.some((id) => reading.doubts.has(id) || !reading.homes.has(id));
    const paths = [...files, ...ids.flatMap((id) => reading.homes.get(id)?.files ?? [])];
    const view = isWhole ? unit : viewOf(reading, unit, paths);
    await inPartsThatFit(reading, async () => {
      const judged = new Map<string, Judged>();
      const fresh: WrittenFact[] = [];
      for (const part of partsOf(reading, view)) {
        const open = ids.filter((id) => (judged.get(id)?.verdict ?? "absent") === "absent");
        if (open.length === 0) break;
        const look = { unit: part, ids: open, wantNew, changes, questions };
        const { verdicts, written } = await compareWithCode(reading, look);
        for (const [id, verdict] of verdicts) judged.set(id, verdict);
        fresh.push(...written);
      }
      recordVerdicts(reading, unit, judged);
      // These answer the checker, so it doesn't check them again.
      recordNew(reading, unit, fresh, true);
    });
  });
}

/** Facts whose own unit didn't change, but something they may depend on did. */
export async function lookAtTouchedFacts(reading: Reading): Promise<void> {
  const byUnit = new Map<string, string[]>();
  for (const id of reading.lookAgain.keys()) {
    const unit = reading.homes.get(id)?.unit ?? reading.guesses.get(id)?.[0];
    if (unit && !reading.told.has(id) && isRead(reading, unit)) add(byUnit, unit, id);
  }
  const sizeOf = (id: string) => (reading.lookAgain.get(id) ?? []).join("").length;
  const jobs = [...byUnit].flatMap(([unit, ids]) =>
    groupsOf(ids, sizeOf, MOST_CHANGE_CHARACTERS).map((group) => ({ unit, ids: group })),
  );
  await forEachTogether(jobs, async ({ unit, ids }) => {
    await askAgain(reading, unit, ids);
  });
}

/** Known facts that were looked for and not found yet, and those nobody knows a place for. */
function openFacts(reading: Reading): string[] {
  const homeless = [...reading.known.keys()].filter((id) => !reading.homes.has(id) && !reading.told.has(id));
  return [...new Set([...reading.doubts.keys(), ...homeless])];
}

export async function settleDoubts(reading: Reading): Promise<void> {
  // Their code may be in a unit that wasn't read yet; the next run settles them.
  if (waitingUnits(reading).length > 0) return;
  const open = openFacts(reading);
  const guesses = await likelyPlaces(reading, open);
  const wentTo = placesItWentTo(reading, open);
  for (const id of open) {
    const likely = (guesses.units.get(id) ?? []).slice(0, GUESSED_PLACES);
    reading.guesses.set(id, [...new Set([...(wentTo.get(id) ?? []), ...likely])]);
  }
  // Every round asks for each fact in one more place, so this ends. A fact that got no answer is left for the next run.
  const unanswered = new Set<string>();
  for (;;) {
    const byUnit = new Map<string, string[]>();
    for (const id of open) {
      const place = reading.told.has(id) || unanswered.has(id) ? undefined : nextPlace(reading, id);
      if (place) add(byUnit, place, id);
    }
    if (byUnit.size === 0) break;
    await forEachTogether([...byUnit], async ([unit, ids]) => {
      const askedBefore = new Map(ids.map((id) => [id, timesAsked(reading, id)]));
      await askAgain(reading, unit, ids);
      for (const id of ids) {
        if (!reading.told.has(id) && timesAsked(reading, id) === askedBefore.get(id)) unanswered.add(id);
      }
    });
  }
  unskipLikelyPlaces(reading, open, guesses.skipped);
}

const timesAsked = (reading: Reading, id: string): number => reading.doubts.get(id)?.asked.length ?? 0;

/** Where to ask next for a fact in doubt; undefined when it was asked for everywhere. */
function nextPlace(reading: Reading, id: string): string | undefined {
  const home: Evidence | undefined = reading.homes.get(id);
  const asked = reading.doubts.get(id)?.asked ?? [];
  const places = [
    { unit: home?.unit, times: TIMES_AT_HOME },
    ...(home?.also ?? []).map((unit) => ({ unit, times: TIMES_ELSEWHERE })),
    ...(reading.guesses.get(id) ?? []).map((unit) => ({ unit, times: TIMES_ELSEWHERE })),
  ];
  const next = places.find(
    ({ unit, times }) =>
      unit !== undefined && reading.units.has(unit) && asked.filter((place) => place === unit).length < times,
  );
  return next?.unit;
}

/** A fact that seems to come from files the plan skips isn't gone: those files are read in the next run. */
function unskipLikelyPlaces(reading: Reading, open: string[], skipped: Map<string, string>): void {
  const needed = new Set(open.filter((id) => !reading.told.has(id)).map((id) => skipped.get(id)));
  const skip = reading.plan.skip.filter(({ path }) => !needed.has(path));
  if (skip.length < reading.plan.skip.length) reading.plan = { ...reading.plan, skip };
  for (const id of open) {
    if (!reading.told.has(id) && skipped.has(id)) reading.lookAgain.set(id, []);
  }
}

export interface Settled {
  /** Fact id → why. */
  absent: Map<string, string>;
  /** Not sure yet: the next run looks at them again. */
  unsettled: string[];
}

/** The last word on every fact in doubt. */
export function settle(reading: Reading): Settled {
  const settled: Settled = { absent: new Map(), unsettled: [] };
  const everythingIsRead = waitingUnits(reading).length === 0;
  const notReadAnyMore = new Set(reading.snapshot.leftOut.map(({ path }) => path));
  for (const id of new Set([...openFacts(reading), ...reading.lookAgain.keys()])) {
    if (reading.told.has(id) || !reading.known.has(id)) continue;
    // Its file is still in the repository, but this version of the reader doesn't read such files: nothing is known.
    const place = reading.homes.get(id) ?? reading.deleted.get(id);
    if (place?.files.some((path) => notReadAnyMore.has(path))) continue;
    // Nobody was asked about it: it has no known place, and no code is like it. That proves nothing, so it stays as it was.
    if (!place && !reading.doubts.has(id)) continue;
    const isLookedForEverywhere = !reading.lookAgain.has(id) && nextPlace(reading, id) === undefined;
    if (everythingIsRead && isLookedForEverywhere) {
      settled.absent.set(id, reading.doubts.get(id)?.why || "This is no longer in the app.");
    } else {
      settled.unsettled.push(id);
    }
  }
  return settled;
}

const isRead = (reading: Reading, unit: string): boolean => reading.units.get(unit)?.state === "read";

function add(groups: Map<string, string[]>, key: string, value: string): void {
  const group = groups.get(key);
  if (group) group.push(value);
  else groups.set(key, [value]);
}
