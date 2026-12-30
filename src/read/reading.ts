/**
 * What a run knows while it reads: the code, the facts Clevera has, and what this reading says about each of them so far.
 * Every step in `read/` takes this and fills it in further. `notes/checkpoint.ts` saves it on the way.
 */
import type { Checker } from "../outbound/openai.ts";
import type { OpenAI } from "../outbound/openai.ts";
import type { RunLimits } from "../run-limits.ts";
import type { Evidence, Fact, KnownFact, NotedUnit, ReadingPlan, Snapshot } from "../types.ts";
import type { FileChange } from "../update/what-changed.ts";

/** What this reading says about one fact, known or new. */
export interface ToldFact extends Evidence {
  id: string;
  fact: Fact;
  change: "new" | "same" | "wording" | "meaning";
  why: string;
  also: string[];
  /** This text was compared with all other facts, so no two of them say the same in other words. */
  compared: boolean;
  /** New facts only: its area has a name the other facts use too. */
  placed: boolean;
  /** New texts only: the code shows that it is true as it stands, with everything it depends on (`prove.ts`). */
  proven: boolean;
  /** The second model looked at it, or it says what it said before. */
  checked: boolean;
  /** Ids of the main tasks it tells (`main-tasks.ts`). */
  tasks: string[];
  /** An update brought it, so a changed line has to lead to it. False for what was read as a whole. */
  isNews: boolean;
  /** Held against another repository for the first time: no line of this code changed. */
  isFromOthers?: boolean;
  /** The line of the change it was found by; whoever proves it has to see that part of the change. */
  changedLine?: string;
  /** Why it may not leave the run as it is worded; empty when it may. */
  held: string[];
  /** News that went into this correction. They come back when it doesn't hold. */
  covers: ToldFact[];
  /** The correction as it was proven, while a later one waits for its own proof. */
  provenBefore: Fact | null;
}

/** Something a customer comes to a screen to do. It is remembered from the start, so that no later step can lose it. */
export interface MainTask {
  id: string;
  /** In a few words, such as "Invite a teammate". */
  does: string;
  /** The text of the control that finishes it, such as "Send"; several when any of them does. */
  controls: string[];
  unit: string;
  files: string[];
}

/** A known fact that the code looked at so far doesn't show. Not yet "absent": the code may have moved. */
export interface Doubt {
  why: string;
  /** Units that were read and don't show it. The same unit twice when it was asked twice. */
  asked: string[];
}

export interface Reading {
  readonly snapshot: Snapshot;
  readonly limits: RunLimits;
  readonly reader: OpenAI;
  readonly checker: Checker;
  plan: ReadingPlan;
  plannedFiles: number;
  /** The most code in one question; gets smaller when the AI account can't take that much. */
  tokensAtOnce: number;
  /** In reading order. Those that are "waiting" are what is left to do. */
  readonly units: Map<string, NotedUnit>;
  readonly known: ReadonlyMap<string, KnownFact>;
  /** Where known facts were found, in this commit's units and paths. Facts without an entry have no known place. */
  readonly homes: Map<string, Evidence>;
  /** Known facts whose unit is gone and whose files are not read any more, mostly because they were deleted, with where they were. */
  readonly deleted: Map<string, Evidence>;
  /** Facts that were called absent in an earlier reading. When one is found again, it gets its old id. */
  readonly gone: Map<string, KnownFact & Evidence>;
  readonly told: Map<string, ToldFact>;
  /** The main tasks of what this reading read. */
  readonly tasks: Map<string, MainTask>;
  readonly doubts: Map<string, Doubt>;
  /** Known facts to look at again although their own unit didn't change, with the changes elsewhere that may touch them. */
  readonly lookAgain: Map<string, string[]>;
  /** The changes a fact was already looked at with. Whoever looks at it once more in this run must see them too. */
  readonly shownChanges: Map<string, string[]>;
  /** For known facts without a home: the units whose text is most like them, best first. */
  readonly guesses: Map<string, string[]>;
  /** Known facts the second model didn't check in an earlier run. */
  readonly unchecked: Set<string>;
  /** What changed in each file since the last finished reading, as a diff; only when the earlier code could be had. */
  readonly diffs: Map<string, string>;
  /** What changed in each unit that was read before. Units without an entry are read as a whole. */
  readonly unitChanges: Map<string, FileChange[]>;
  /** With the old code at hand, only what changed can bring new facts, once a unit was read. */
  readonly hasOldCode: boolean;
  /**
   * The commits in which other repositories were searched, now or, for one that can't be had in this run, last time. One that is
   * not in here yet is new (`first-look.ts`).
   */
  readonly otherCommits: Record<string, string>;
  /** Reports how far a stage is; may save a checkpoint. */
  onProgress(stage: "choosing" | "reading" | "checking", done: number, total: number): void;
}

/** The unit id under which the files every question comes with are read themselves. */
export const SHARED_UNIT = "shared";

export function waitingUnits(reading: Reading): NotedUnit[] {
  return [...reading.units.values()].filter((unit) => unit.state === "waiting");
}

/** The current text of a fact, known or new. */
export function currentText(reading: Reading, id: string): Fact | undefined {
  return reading.told.get(id)?.fact ?? reading.known.get(id);
}

/** Says something about a known fact, and ends any doubt about it. */
export function tell(
  reading: Reading,
  told: Pick<ToldFact, "id" | "fact" | "change" | "why" | "unit" | "files"> & Partial<ToldFact>,
): void {
  const isNew = told.change === "new";
  const needsCheck = isNew || told.change === "meaning" || reading.unchecked.has(told.id);
  reading.told.set(told.id, {
    also: [],
    elsewhere: reading.homes.get(told.id)?.elsewhere,
    compared: told.change === "same",
    placed: !isNew,
    proven: !isNew && told.change !== "meaning",
    checked: !needsCheck,
    tasks: [],
    held: [],
    isNews: false,
    covers: [],
    provenBefore: null,
    ...told,
  });
  reading.doubts.delete(told.id);
  reading.lookAgain.delete(told.id);
}

/** The change to a known fact is taken back. */
export function keepKnownText(reading: Reading, told: ToldFact): void {
  for (const news of told.covers) reading.told.set(news.id, news);
  told.covers = [];
  told.provenBefore = null;
  told.fact = plainFact(reading.known.get(told.id)!);
  told.change = "same";
  told.why = "";
  told.proven = true;
  // Once checked it stays checked: a question of the checker may be what led to the change.
  told.checked ||= !reading.unchecked.has(told.id);
}

/**
 * A correction found no proof: back to the one that was proven before it, else to what a person approved. The old text doesn't
 * tell the news that went into the correction, so nobody may drop them as known. False when there is no older text.
 */
export function takeBack(reading: Reading, told: ToldFact): boolean {
  if (told.provenBefore) {
    told.fact = told.provenBefore;
    told.provenBefore = null;
    told.proven = true;
    return true;
  }
  if (!reading.known.has(told.id)) return false;
  for (const news of told.covers) news.compared = true;
  keepKnownText(reading, told);
  return true;
}

export function doubt(reading: Reading, id: string, unit: string, why: string): void {
  const before = reading.doubts.get(id);
  reading.doubts.set(id, { why: before?.why || why, asked: [...(before?.asked ?? []), unit] });
}

/** Without the unit id fields: only what Clevera gets. Facts from before `needs` existed have none. */
export function plainFact(known: Omit<Fact, "needs"> & { needs?: string[] }): Fact {
  return {
    kind: known.kind,
    area: known.area,
    screen: known.screen,
    route: known.route,
    statement: known.statement,
    steps: known.steps,
    labels: known.labels,
    values: known.values,
    roles: known.roles,
    plans: known.plans,
    needs: known.needs ?? [],
    available: known.available,
    gate: known.gate,
  };
}
