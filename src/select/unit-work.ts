/** What all steps of making units need to know about the files, and how large a unit may be. */
import type { Snapshot } from "../types.ts";
import type { Imports } from "./imports.ts";

/** A new unit is filled up to this size. */
export const FULL_TOKENS = 40_000;
/** An old unit may grow up to this size; then it is split. */
export const TOO_LARGE_TOKENS = 60_000;
/** What more files than this use is common to the app, not part of one screen. */
export const MOST_USERS = 6;

/** Everything needed to decide where a file goes. */
export interface Work {
  snapshot: Snapshot;
  imports: Imports;
  users: Map<string, number>;
  /** Files that go into units: neither shared nor skipped. */
  isWanted: (path: string) => boolean;
  startsUnit: (path: string) => boolean;
  appOf: (path: string) => string;
}

export function tokensIn(files: string[], work: Work): number {
  return files.reduce((sum, path) => sum + work.snapshot.files.get(path)!.tokens, 0);
}

export function belongsToScreen(path: string, work: Work): boolean {
  return work.isWanted(path) && !work.startsUnit(path) && (work.users.get(path) ?? 0) <= MOST_USERS;
}
