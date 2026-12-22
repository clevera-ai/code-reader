/** STUB: real code follows. */
import type { Notes, ReadingPlan, RepositoryMap, Snapshot, Unit } from "../types.ts";

/** Keeps the units and ids of `before`. Every file ends in `plan.shared`, under `plan.skip`, or in at least one unit. */
export function makeUnits(_snapshot: Snapshot, _plan: ReadingPlan, _before: Notes | null): Unit[] {
  throw new Error("not built yet");
}

/** Pass a folder marked `more` to look inside it. */
export function mapOf(_snapshot: Snapshot, _folder = ""): RepositoryMap {
  throw new Error("not built yet");
}
