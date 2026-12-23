/**
 * How much code goes into one question. A unit normally fits; one that grew too large, or an AI account that takes little at
 * a time, makes several questions of it. Nothing is ever cut off.
 */
import { ModelError } from "../outbound/model-error.ts";
import type { NotedUnit } from "../types.ts";
import { type Reading, SHARED_UNIT } from "./reading.ts";
import { groupsOf } from "./together.ts";

export type Part = Pick<NotedUnit, "id" | "files">;

/** Units are made smaller than this. */
export const MOST_TOKENS_AT_ONCE = 100_000;
/** With less, a screen would be read without the code it uses. */
const LEAST_TOKENS_AT_ONCE = 6_000;

export function partsOf(reading: Reading, unit: Part): Part[] {
  if (unit.id === SHARED_UNIT) return [unit];
  const sizeOf = (path: string) => reading.snapshot.files.get(path)?.tokens ?? 0;
  return groupsOf(unit.files, sizeOf, reading.tokensAtOnce).map((files) => ({ id: unit.id, files }));
}

/** Does the work again with smaller parts when the provider says that a question is too large for this account. */
export async function inPartsThatFit(reading: Reading, work: () => Promise<void>): Promise<void> {
  for (;;) {
    const tried = reading.tokensAtOnce;
    try {
      return await work();
    } catch (error) {
      const isTooLarge = error instanceof ModelError && error.problem === "too large";
      if (!isTooLarge || tried <= LEAST_TOKENS_AT_ONCE) throw error;
      // Others may have found out at the same time; it is made smaller once for all of them.
      reading.tokensAtOnce = Math.min(reading.tokensAtOnce, tried / 2);
    }
  }
}

/** A unit smaller than this is always shown whole: its files explain each other. */
const SMALL_UNIT_TOKENS = 12_000;

/** Of a unit, only the files a question is about, also those from elsewhere; the whole unit when it is small. */
export function viewOf(reading: Reading, unit: Part, paths: string[]): Part {
  const sizeOf = (path: string) => reading.snapshot.files.get(path)?.tokens ?? 0;
  const size = unit.files.reduce((sum, path) => sum + sizeOf(path), 0);
  if (unit.id === SHARED_UNIT) return unit;
  const own = size < SMALL_UNIT_TOKENS ? unit.files : [];
  // The files the whole app shares come with every question anyway.
  const wanted = paths.filter(
    (path) => reading.snapshot.files.has(path) && !reading.plan.shared.includes(path),
  );
  const files = [...new Set([...wanted, ...own])];
  return { id: unit.id, files: files.length > 0 ? files : unit.files };
}

/** The whole unit, and files from elsewhere that a question needs beside it. */
export function withFiles(reading: Reading, unit: Part, paths: string[]): Part {
  const others = paths.filter(
    (path) => reading.snapshot.files.has(path) && !reading.plan.shared.includes(path),
  );
  if (unit.id === SHARED_UNIT || others.length === 0) return unit;
  // First, so that they are in view with the first part of a large unit.
  return { id: unit.id, files: [...new Set([...others, ...unit.files])] };
}
