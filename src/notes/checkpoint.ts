/**
 * How far a reading got, saved while it runs. When the run dies, or the provider or the spending limit stops it, the next
 * run opens this and goes on. It names files, so it leaves the run only locked, like the notes.
 */
import { open, seal } from "./seal.ts";
import { MOST_SEALED_CHARACTERS } from "../outbound/clevera.ts";
import type { Doubt, MainTask, Reading, ToldFact } from "../read/reading.ts";
import type { NotedUnit, ReadingPlan } from "../types.ts";

export interface SavedReading {
  format: "reading 3";
  commit: string;
  plan: ReadingPlan;
  plannedFiles: number;
  units: NotedUnit[];
  told: ToldFact[];
  tasks: MainTask[];
  doubts: [string, Doubt][];
}

/** Null when it is larger than Clevera accepts; the run then goes on without. */
export function lockReading(reading: Reading, treeId: string): string | null {
  const saved: SavedReading = {
    format: "reading 3",
    commit: reading.snapshot.commit,
    plan: reading.plan,
    plannedFiles: reading.plannedFiles,
    units: [...reading.units.values()],
    told: [...reading.told.values()],
    tasks: [...reading.tasks.values()],
    doubts: [...reading.doubts],
  };
  const sealed = seal(saved, treeId);
  return sealed.length <= MOST_SEALED_CHARACTERS ? sealed : null;
}

/** Null when it can't be opened or was saved by a reader that worked differently. */
export function openReading(sealed: string, treeId: string): SavedReading | null {
  const saved = open(sealed, treeId) as SavedReading | null;
  return saved?.format === "reading 3" ? saved : null;
}
